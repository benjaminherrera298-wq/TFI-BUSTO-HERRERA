import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { emailAddress } from '../../src/services/validation.js';

export const EMAIL_CODE_LIMITS = Object.freeze({
  duration: 10 * 60_000,
  resendDelay: 60_000,
  attempts: 5,
  recipientSends: 3,
  administratorSends: 10,
  window: 60 * 60_000
});

export class EmailCodeError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'EmailCodeError';
    this.code = code;
    this.status = status;
  }
}
const error = (code, message, status) => new EmailCodeError(code, message, status);
const managedRoles = ['owner', 'vet'];
const allRoles = ['owner', 'vet', 'admin', 'superadmin'];

// El repositorio debe ser persistente y compartir transacciones con sesiones y cuentas.
// No hay adaptador de localStorage ni una alternativa en memoria para producción.
export function createEmailCodeService({ repository, sendCode, secret = process.env.EMAIL_CODE_SECRET, now = Date.now } = {}) {
  if (typeof repository?.transaction !== 'function' || typeof sendCode !== 'function' || !/^[a-f\d]{64}$/i.test(secret || '')) {
    throw error('NOT_CONFIGURED', 'Faltan la sesión, el repositorio transaccional o la configuración de correo del servidor.', 503);
  }
  const key = Buffer.from(secret, 'hex');
  const digest = value => createHmac('sha256', key).update(JSON.stringify(value)).digest('hex');
  const sameDigest = (left, right) => typeof left === 'string' && /^[a-f\d]{64}$/i.test(left) && timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));

  async function run(callback) {
    try { return await callback(); }
    catch (failure) {
      if (failure instanceof EmailCodeError) throw failure;
      throw error('UNAVAILABLE', 'No se pudo completar la verificación en el servidor.', 503);
    }
  }

  async function context(tx, sessionId, operationId, timestamp) {
    const session = typeof sessionId === 'string' && sessionId ? await tx.getSession(sessionId) : null;
    if (!session || !Number.isFinite(session.expiresAt) || session.expiresAt <= timestamp) throw error('UNAUTHENTICATED', 'Iniciá sesión en el servidor.', 401);
    const actor = await tx.getAccount(session.userId);
    if (!actor?.active || !['admin', 'superadmin'].includes(actor.role)) throw error('FORBIDDEN', 'No tenés permiso para gestionar cuentas.', 403);
    const operation = typeof operationId === 'string' && operationId ? await tx.getOperation(operationId) : null;
    if (!operation || operation.actorId !== actor.id || operation.status !== 'pending' || !Number.isFinite(operation.expiresAt) || operation.expiresAt <= timestamp) {
      throw error('OPERATION_UNAVAILABLE', 'La operación no está disponible.', 403);
    }
    if (!['account', 'reset'].includes(operation.purpose)) throw error('OPERATION_UNAVAILABLE', 'La operación no está disponible.', 403);
    const account = operation.accountId ? await tx.getAccount(operation.accountId) : null;
    if ((operation.accountId && !account) || (operation.purpose === 'reset' && !account)) throw error('OPERATION_UNAVAILABLE', 'La operación no está disponible.', 403);
    const role = operation.purpose === 'reset' ? account.role : operation.role;
    if (!allRoles.includes(role) || (actor.role === 'admin' && (!managedRoles.includes(role) || (account && !managedRoles.includes(account.role))))) {
      throw error('FORBIDDEN', 'No tenés permiso para gestionar esa cuenta.', 403);
    }
    const email = emailAddress(operation.purpose === 'reset' ? account.email : operation.email);
    const binding = [operation.id, actor.id, operation.purpose, operation.accountId || '', role, email];
    return { operation, actor, email, binding };
  }

  async function reserveLimit(tx, type, value, max, timestamp) {
    const id = digest([type, value]);
    let rate = await tx.getRate(id);
    if (!rate || timestamp >= rate.start + EMAIL_CODE_LIMITS.window) rate = { start: timestamp, count: 0, lastSentAt: null };
    if (rate.count >= max || (type === 'recipient' && rate.lastSentAt !== null && timestamp < rate.lastSentAt + EMAIL_CODE_LIMITS.resendDelay)) {
      throw error('RATE_LIMITED', 'Alcanzaste el límite de envíos o debés esperar antes de reenviar.', 429);
    }
    await tx.putRate(id, { ...rate, count: rate.count + 1, lastSentAt: timestamp });
  }

  async function request({ sessionId, operationId } = {}) {
    return run(async () => {
      const dispatch = await repository.transaction(async tx => {
        const timestamp = now();
        const target = await context(tx, sessionId, operationId, timestamp);
        const previous = await tx.getCode(operationId);
        if (previous?.state === 'verified') throw error('USED', 'El código ya fue verificado. Continuá con la operación.');
        if (previous && timestamp < previous.lastSentAt + EMAIL_CODE_LIMITS.resendDelay) throw error('RATE_LIMITED', 'Esperá un minuto antes de reenviar.', 429);
        await reserveLimit(tx, 'recipient', target.email, EMAIL_CODE_LIMITS.recipientSends, timestamp);
        await reserveLimit(tx, 'administrator', target.actor.id, EMAIL_CODE_LIMITS.administratorSends, timestamp);
        let code, codeDigest;
        do {
          code = String(randomInt(0, 1_000_000)).padStart(6, '0');
          codeDigest = digest([target.binding, code]);
        } while (sameDigest(previous?.digest, codeDigest));
        const record = {
          id: randomUUID(), binding: target.binding, digest: codeDigest, state: 'sending', attempts: 0,
          lastSentAt: timestamp, expiresAt: Math.min(timestamp + EMAIL_CODE_LIMITS.duration, target.operation.expiresAt)
        };
        await tx.putCode(operationId, record);
        return { record, email: target.email, code };
      });

      // La reserva ya está guardada: también cuentan los envíos fallidos o de resultado incierto.
      let sent = false;
      try { await sendCode({ email: dispatch.email, code: dispatch.code }); sent = true; }
      catch { /* El error externo no se devuelve ni se registra. */ }
      await repository.transaction(async tx => {
        const current = await tx.getCode(operationId);
        if (current?.id !== dispatch.record.id) return;
        await tx.putCode(operationId, { ...current, state: sent ? 'pending' : 'failed', digest: sent ? current.digest : null });
      });
      if (!sent) throw error('DELIVERY_FAILED', 'No se pudo enviar el código por correo. Reintentá más tarde.', 503);
      return { status: 'pending', expiresAt: dispatch.record.expiresAt, resendAt: dispatch.record.lastSentAt + EMAIL_CODE_LIMITS.resendDelay };
    });
  }

  async function verify({ sessionId, operationId, code } = {}) {
    return run(async () => {
      const result = await repository.transaction(async tx => {
        const timestamp = now();
        const target = await context(tx, sessionId, operationId, timestamp);
        const record = await tx.getCode(operationId);
        if (!record || JSON.stringify(record.binding) !== JSON.stringify(target.binding)) return { failure: error('CODE_UNAVAILABLE', 'Solicitá un código para esta operación.') };
        if (record.state === 'verified') return { failure: error('USED', 'El código ya fue utilizado.') };
        if (timestamp >= record.expiresAt) return { failure: error('EXPIRED', 'El código venció. Solicitá uno nuevo.') };
        if (record.attempts >= EMAIL_CODE_LIMITS.attempts) return { failure: error('LOCKED', 'Alcanzaste el límite de intentos. Solicitá un código nuevo.', 429) };
        if (record.state !== 'pending') return { failure: error('CODE_UNAVAILABLE', 'No hay un envío confirmado para esta operación.') };
        const valid = typeof code === 'string' && /^\d{6}$/.test(code) && sameDigest(record.digest, digest([target.binding, code]));
        if (!valid) {
          const attempts = record.attempts + 1;
          await tx.putCode(operationId, { ...record, attempts });
          // Devolver el error después de confirmar la transacción conserva el contador.
          return { failure: attempts >= EMAIL_CODE_LIMITS.attempts
            ? error('LOCKED', 'Alcanzaste el límite de intentos. Solicitá un código nuevo.', 429)
            : error('INCORRECT', 'El código es incorrecto.') };
        }
        await tx.putCode(operationId, { ...record, digest: null, state: 'verified', verifiedAt: timestamp });
        return { status: 'verified', expiresAt: record.expiresAt };
      });
      if (result.failure) throw result.failure;
      return result;
    });
  }

  return { request, verify };
}
