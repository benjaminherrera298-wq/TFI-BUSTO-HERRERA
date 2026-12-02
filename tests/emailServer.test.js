import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createBrevoMailer } from '../server/email/brevoMailer.js';
import { createEmailCodeService, EMAIL_CODE_LIMITS } from '../server/email/emailCodeService.js';

// Repositorio ficticio, exclusivo de pruebas. Confirma o revierte y serializa transacciones.
function fixture() {
  let timestamp = Date.UTC(2026, 11, 2, 12), fail = false, tail = Promise.resolve();
  const expiry = timestamp + 24 * 60 * 60_000;
  let db = {
    accounts: Object.fromEntries(['admin', 'other-admin', 'superadmin', 'owner', 'vet'].map(role => [role, { id: role, role: role === 'other-admin' ? 'admin' : role, email: `${role}@example.com`, active: true }])),
    sessions: Object.fromEntries(['admin', 'other-admin', 'superadmin', 'owner', 'vet'].map(role => [`session-${role}`, { userId: role, expiresAt: expiry }])),
    operations: {
      create: { id: 'create', actorId: 'admin', purpose: 'account', role: 'owner', email: 'nueva@example.com', status: 'pending', expiresAt: expiry },
      reset: { id: 'reset', actorId: 'admin', purpose: 'reset', accountId: 'owner', status: 'pending', expiresAt: expiry },
      admin: { id: 'admin', actorId: 'admin', purpose: 'reset', accountId: 'other-admin', status: 'pending', expiresAt: expiry },
      super: { id: 'super', actorId: 'superadmin', purpose: 'reset', accountId: 'admin', status: 'pending', expiresAt: expiry }
    }, codes: {}, rates: {}
  };
  const repository = {
    transaction(callback) {
      const result = tail.then(async () => {
        if (fail) throw Error('Fallo privado del repositorio');
        const draft = structuredClone(db), tx = {};
        for (const [name, collection] of Object.entries({ Session: 'sessions', Account: 'accounts', Operation: 'operations', Code: 'codes', Rate: 'rates' })) {
          tx[`get${name}`] = async id => structuredClone(draft[collection][id]);
          tx[`put${name}`] = async (id, value) => { draft[collection][id] = structuredClone(value); };
        }
        const value = await callback(tx);db = draft;return value;
      });
      tail = result.catch(() => {});return result;
    }
  };
  const messages = [], secret = randomBytes(32).toString('hex');
  const sendCode = async message => { messages.push(message); };
  const options = { repository, sendCode, secret, now: () => timestamp };
  return {
    service: createEmailCodeService(options), repository, messages, options,
    data: () => structuredClone(db), advance: milliseconds => { timestamp += milliseconds; },
    update: change => change(db), fail: value => { fail = value; }
  };
}
const admin = { sessionId: 'session-admin', operationId: 'create' };
const fails = code => failure => failure.code === code && !failure.cause;

test('el módulo de correo no inicia sin un repositorio transaccional y configuración privada', () => {
  assert.throws(() => createEmailCodeService(), fails('NOT_CONFIGURED'));
  const f = fixture();
  assert.throws(() => createEmailCodeService({ ...f.options, secret: 'corto' }), fails('NOT_CONFIGURED'));
  assert.throws(() => createEmailCodeService({ ...f.options, repository: {} }), fails('NOT_CONFIGURED'));
  assert.throws(() => createBrevoMailer({ apiKey: '', senderEmail: 'correo@example.com' }), /configurar/);
});

test('Brevo recibe un POST con remitente, clave privada y código; la respuesta no devuelve secretos', async () => {
  let sent;
  const send = createBrevoMailer({ apiKey: 'clave-ficticia', senderEmail: 'clinica@example.com', fetchImpl: async (url, options) => { sent = { url, options };return { status: 201 }; } });
  assert.equal(await send({ email: 'USUARIO@example.com', code: '065432', password: 'no-se-envia' }), undefined);
  assert.equal(sent.url, 'https://api.brevo.com/v3/smtp/email');assert.equal(sent.options.method, 'POST');
  assert.equal(sent.options.headers['api-key'], 'clave-ficticia');assert.equal(sent.options.redirect, 'error');
  assert.ok(sent.options.signal instanceof AbortSignal);
  const body = JSON.parse(sent.options.body);
  assert.deepEqual(body.to, [{ email: 'usuario@example.com' }]);assert.equal(body.sender.email, 'clinica@example.com');
  assert.match(body.textContent, /065432/);assert.doesNotMatch(sent.options.body, /clave-ficticia|no-se-envia|password/);
});

test('errores de Brevo, red, redirección y timeout se sanitizan sin exponer cuerpos ni credenciales', async () => {
  for (const result of [400, 401, 429, 500, 'network', 'timeout']) {
    let bodyRead = false;
    const send = createBrevoMailer({ apiKey: 'clave-ficticia', senderEmail: 'clinica@example.com', fetchImpl: async () => {
      if (typeof result === 'string') throw Error('clave-ficticia usuario@example.com 065432');
      return { status: result, json() { bodyRead = true;throw Error('Privado'); } };
    } });
    await assert.rejects(send({ email: 'usuario@example.com', code: '065432' }), failure => {
      assert.doesNotMatch(JSON.stringify(failure) + failure.message, /clave-ficticia|usuario@example.com|065432/);return true;
    });
    assert.equal(bodyRead, false);
  }
});

test('el envío valida correo y formato del código antes de contactar a Brevo', async () => {
  let calls = 0;
  const send = createBrevoMailer({ apiKey: 'clave-ficticia', senderEmail: 'clinica@example.com', fetchImpl: async () => { calls++;return { status: 201 }; } });
  await assert.rejects(send({ email: 'sin-correo', code: '065432' }));
  await assert.rejects(send({ email: 'usuario@example.com', code: 'abc' }));assert.equal(calls, 0);
});

test('solicitar genera seis dígitos, guarda solo HMAC y devuelve estados sin el código', async () => {
  const f = fixture(), result = await f.service.request(admin);
  const message = f.messages[0], saved = f.data().codes.create;
  assert.match(message.code, /^\d{6}$/);assert.equal(message.email, 'nueva@example.com');
  assert.equal(result.expiresAt - saved.lastSentAt, 10 * 60_000);assert.equal(saved.state, 'pending');
  assert.match(saved.digest, /^[a-f\d]{64}$/);
  assert.equal(Object.hasOwn(result, 'code'), false);assert.equal(Object.hasOwn(saved, 'code'), false);
  const values = object => Object.values(object).flatMap(value => value && typeof value === 'object' ? values(value) : [value]);
  assert.ok(!values(result).includes(message.code));assert.ok(!values(f.data()).includes(message.code));
});

test('la verificación correcta se confirma en servidor y el código sirve una única vez', async () => {
  const f = fixture();await f.service.request(admin);
  const result = await f.service.verify({ ...admin, code: f.messages[0].code });
  assert.equal(result.status, 'verified');assert.equal(f.data().codes.create.digest, null);
  await assert.rejects(f.service.verify({ ...admin, code: f.messages[0].code }), fails('USED'));
  await assert.rejects(f.service.request(admin), fails('USED'));
});

test('cinco intentos incorrectos bloquean el código y el contador sobrevive a los errores', async () => {
  const f = fixture();await f.service.request(admin);
  for (let attempt = 1; attempt <= EMAIL_CODE_LIMITS.attempts; attempt++) {
    await assert.rejects(f.service.verify({ ...admin, code: 'mal-formado' }), fails(attempt === 5 ? 'LOCKED' : 'INCORRECT'));
    assert.equal(f.data().codes.create.attempts, attempt);
  }
  await assert.rejects(f.service.verify({ ...admin, code: f.messages[0].code }), fails('LOCKED'));
});

test('el vencimiento a los diez minutos se comprueba con el reloj del servidor', async () => {
  const f = fixture();await f.service.request(admin);f.advance(EMAIL_CODE_LIMITS.duration);
  await assert.rejects(f.service.verify({ ...admin, code: f.messages[0].code }), fails('EXPIRED'));
  assert.equal(f.data().codes.create.state, 'pending');
});

test('el reenvío exige un minuto, invalida el anterior y limita tres envíos por destinatario', async () => {
  const f = fixture();await f.service.request(admin);
  await assert.rejects(f.service.request(admin), fails('RATE_LIMITED'));
  f.advance(60_000);await f.service.request(admin);
  assert.notEqual(f.messages[0].code, f.messages[1].code);
  await assert.rejects(f.service.verify({ ...admin, code: f.messages[0].code }), fails('INCORRECT'));
  f.advance(60_000);await f.service.request(admin);f.advance(60_000);
  await assert.rejects(f.service.request(admin), fails('RATE_LIMITED'));assert.equal(f.messages.length, 3);
  f.advance(EMAIL_CODE_LIMITS.window);await f.service.request(admin);assert.equal(f.messages.length, 4);
});

test('otra operación o administrador no permiten evadir el límite por destinatario', async () => {
  const f = fixture();await f.service.request(admin);
  f.update(db => { db.operations.other = { ...db.operations.create, id: 'other', actorId: 'superadmin' }; });
  await assert.rejects(f.service.request({ sessionId: 'session-superadmin', operationId: 'other' }), fails('RATE_LIMITED'));
  assert.equal(f.messages.length, 1);
});

test('el límite del administrador persiste entre operaciones y no consume destinatarios si se revierte', async () => {
  const f = fixture();
  for (let i = 0; i < 11; i++) {
    f.update(db => { db.operations[`op-${i}`] = { ...db.operations.create, id: `op-${i}`, email: `persona-${i}@example.com` }; });
    const call = f.service.request({ ...admin, operationId: `op-${i}` });
    if (i < 10) await call;else await assert.rejects(call, fails('RATE_LIMITED'));
  }
  assert.equal(f.messages.length, 10);assert.equal(Object.keys(f.data().rates).length, 11);
});

test('ni roles, correos o indicadores verificado del navegador autorizan una solicitud', async () => {
  const f = fixture();
  await assert.rejects(f.service.request({ ...admin, sessionId: '', role: 'superadmin', verified: true }), fails('UNAUTHENTICATED'));
  for (const role of ['owner', 'vet']) {
    await assert.rejects(f.service.request({ ...admin, sessionId: `session-${role}`, role: 'superadmin' }), fails('FORBIDDEN'));
  }
  await f.service.request({ ...admin, email: 'atacante@example.com', role: 'superadmin' });
  assert.equal(f.messages[0].email, 'nueva@example.com');assert.equal(f.messages.length, 1);
});

test('sesiones vencidas, usuarios inactivos y operaciones ajenas o cerradas se rechazan', async () => {
  for (const change of [
    db => { db.sessions['session-admin'].expiresAt = 0; },
    db => { db.accounts.admin.active = false; },
    db => { db.operations.create.actorId = 'other-admin'; },
    db => { db.operations.create.status = 'completed'; },
    db => { db.operations.create.expiresAt = 0; }
  ]) {
    const f = fixture();f.update(change);await assert.rejects(f.service.request(admin));assert.equal(f.messages.length, 0);
  }
});

test('el administrador gestiona propietario y veterinario y no cuentas administrativas', async () => {
  const f = fixture();await f.service.request({ ...admin, operationId: 'reset' });
  assert.equal(f.messages[0].email, 'owner@example.com');
  await assert.rejects(f.service.request({ ...admin, operationId: 'admin' }), fails('FORBIDDEN'));
  f.update(db => { db.operations.vet = { ...db.operations.reset, id: 'vet', accountId: 'vet' }; });
  await f.service.request({ ...admin, operationId: 'vet' });assert.equal(f.messages[1].email, 'vet@example.com');
});

test('el superadministrador gestiona los cuatro roles desde la identidad guardada en servidor', async () => {
  for (const role of ['owner', 'vet', 'admin', 'superadmin']) {
    const f = fixture();f.update(db => { db.operations.super.accountId = role; });
    await f.service.request({ sessionId: 'session-superadmin', operationId: 'super' });
    assert.equal(f.messages[0].email, `${role}@example.com`);
  }
});

test('cambiar correo, rol, operación o administrador invalida la asociación del código', async () => {
  const f = fixture();await f.service.request(admin);
  const code = f.messages[0].code;
  await assert.rejects(f.service.verify({ sessionId: 'session-other-admin', operationId: 'create', code }), fails('OPERATION_UNAVAILABLE'));
  await assert.rejects(f.service.verify({ ...admin, operationId: 'reset', code }), fails('CODE_UNAVAILABLE'));
  f.update(db => { db.operations.create.email = 'otro@example.com'; });
  await assert.rejects(f.service.verify({ ...admin, code }), fails('CODE_UNAVAILABLE'));
  f.update(db => { db.operations.create.email = 'nueva@example.com';db.operations.create.role = 'vet'; });
  await assert.rejects(f.service.verify({ ...admin, code }), fails('CODE_UNAVAILABLE'));
});

test('cada verificación vuelve a comprobar permisos y lee el correo registrado para recuperación', async () => {
  const f = fixture();const target = { ...admin, operationId: 'reset' };
  await f.service.request({ ...target, email: 'falso@example.com' });assert.equal(f.messages[0].email, 'owner@example.com');
  f.update(db => { db.accounts.admin.role = 'owner'; });
  await assert.rejects(f.service.verify({ ...target, role: 'superadmin', code: f.messages[0].code }), fails('FORBIDDEN'));
});

test('dos verificaciones concurrentes no utilizan dos veces el mismo código', async () => {
  const f = fixture();await f.service.request(admin);
  const results = await Promise.allSettled([1, 2].map(() => f.service.verify({ ...admin, code: f.messages[0].code })));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'USED');
});

test('dos solicitudes concurrentes solo reservan y envían un correo', async () => {
  const f = fixture();
  const results = await Promise.allSettled([f.service.request(admin), f.service.request(admin)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);assert.equal(f.messages.length, 1);
});

test('una segunda instancia comparte los contadores y la verificación mediante el repositorio', async () => {
  const f = fixture();await f.service.request(admin);
  const other = createEmailCodeService(f.options);
  await assert.rejects(other.request(admin), fails('RATE_LIMITED'));
  assert.equal((await other.verify({ ...admin, code: f.messages[0].code })).status, 'verified');
});

test('un fallo de entrega conserva el límite e invalida cualquier código posiblemente enviado', async () => {
  const f = fixture(), service = createEmailCodeService({ ...f.options, sendCode: async () => { throw Error('Privado nueva@example.com'); } });
  await assert.rejects(service.request(admin), fails('DELIVERY_FAILED'));assert.equal(f.data().codes.create.digest, null);
  await assert.rejects(service.verify({ ...admin, code: '123456' }), fails('CODE_UNAVAILABLE'));
  await assert.rejects(service.request(admin), fails('RATE_LIMITED'));
});

test('si no se puede reservar en almacenamiento, no se envía; los errores internos no se filtran', async () => {
  const f = fixture();f.fail(true);
  await assert.rejects(f.service.request(admin), failure => { assert.equal(failure.code, 'UNAVAILABLE');assert.doesNotMatch(failure.message, /privado/);return true; });
  assert.equal(f.messages.length, 0);
});

test('el frontend no importa los módulos del servidor ni publica las variables privadas', async () => {
  const source = await readFile(new URL('../src/services/createServices.js', import.meta.url), 'utf8');
  const env = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /server\/|BREVO_|EMAIL_CODE_SECRET/);
  assert.match(env, /^BREVO_API_KEY=$/m);assert.match(env, /^EMAIL_CODE_SECRET=$/m);
  assert.doesNotMatch(env, /^VITE_/m);
});
