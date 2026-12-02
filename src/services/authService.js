import { personName, emailAddress, confirmedPassword } from './validation.js';
import { roleNames } from './permissions.js';
import { STORAGE_KEY as KEY, browserStorage } from './storageService.js';
export const VERIFICATION_CODE = '123456';
export const EMAIL_CODE_DURATION = 10 * 60 * 1000;
const CODE = VERIFICATION_CODE;
export function verifyCode(value) {
  if (value !== CODE) throw new Error('El código de verificación es incorrecto.');
}
export function prepareAdministrator(data) {
  personName(data.first);
  personName(data.last);
  data.email = emailAddress(data.email);
  data.password = confirmedPassword(data);

  return {
    name: data.first.trim() + ' ' + data.last.trim(),
    email: data.email.trim(),
    password: data.password
  };
}
export function createAuthService({ state, find, isAdmin, canManageAccount, commit, lockedRole = null, storage = browserStorage }) {
  const LOCKED_ROLE = lockedRole;
  let verification = null;

  function verificationContext(input) {
    if (!isAdmin()) throw new Error('No tenés permiso para gestionar cuentas.');
    const { purpose = 'account', collection = 'users', id = '' } = input;
    let email, role;
    if (purpose === 'reset') {
      const account = find('users', id);
      if (!account || !canManageAccount(account)) throw new Error('No tenés permiso para restablecer esta cuenta.');
      email = emailAddress(account.email); role = account.role;
    } else {
      if (purpose !== 'account' || !['users', 'vets'].includes(collection) || (collection === 'vets' && id)) throw new Error('Operación de cuenta no disponible.');
      const account = id ? find('users', id) : null;
      role = collection === 'vets' ? 'vet' : (account?.principal ? account.role : input.role);
      if (!Object.hasOwn(roleNames, role) || !canManageAccount({ role }) || (id && (!account || !canManageAccount(account)))) throw new Error('No tenés permiso para gestionar esa cuenta.');
      email = emailAddress(input.email);
      if (state.db.users.some(user => user.id !== id && user.email.toLowerCase() === email)) throw new Error('Ese correo ya tiene una cuenta.');
    }
    return { purpose, collection, id, email, role, actor: state.user.id };
  }

  const contextKey = context => JSON.stringify(verificationContext(context));
  function verificationStatus(context) {
    if (!verification) return null;
    const key = contextKey(context);
    if (verification.key !== key) return null;
    if (Date.now() >= verification.expiresAt) verification.status = 'expired';
    return { status: verification.status, email: verification.email, code: verification.code, expiresAt: verification.expiresAt };
  }
  function requestEmailCode(context) {
    const target = verificationContext(context);
    const random = globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
    let code = String(100000 + random % 900000);
    if (code === verification?.code) code = String(100000 + (Number(code) - 100000 + 1) % 900000);
    verification = { ...target, key: JSON.stringify(target), code, status: 'pending', expiresAt: Date.now() + EMAIL_CODE_DURATION };
    return verificationStatus(context);
  }
  function verifyEmailCode(context, code) {
    const current = verificationStatus(context);
    if (!current) throw new Error('Solicitá primero el código para este correo.');
    if (current.status === 'expired') throw new Error('El código venció. Solicitá uno nuevo.');
    if (String(code || '').trim() !== current.code) {
      verification.status = 'incorrect';
      throw new Error('El código es incorrecto. Revisalo con el usuario.');
    }
    verification.status = 'verified';
    return verificationStatus(context);
  }
  function assertAccountVerification(context) {
    if (verificationStatus(context)?.status !== 'verified') throw new Error('Verificá el correo con un código vigente antes de habilitar la cuenta.');
  }
  function clearVerification() { verification = null; }
  const emailVerification = { request: requestEmailCode, verify: verifyEmailCode, status: verificationStatus, cancel: clearVerification };

  function isAccountEnabled(account) {
    return Boolean(account?.active && account.password && account.emailVerified !== false && account.credentialsReady !== false && Object.hasOwn(roleNames, account.role) &&
      (account.role !== 'vet' || find('vets', account.vetId)?.active) &&
      (account.role !== 'owner' || find('owners', account.ownerId)?.active));
  }

  function signIn(data) {
    const account = state.db.users.find(item =>
      item.active &&
      item.email.toLowerCase() === data.email.trim().toLowerCase() &&
      item.password === data.password
    );

    if (!isAccountEnabled(account)) {
      throw new Error('Las credenciales son incorrectas o la cuenta está inactiva.');
    }

    if (LOCKED_ROLE && account.role !== LOCKED_ROLE) {
      throw new Error('Esta página es de uso exclusivo del rol ' +
        (roleNames[LOCKED_ROLE] || LOCKED_ROLE) + '.');
    }

    state.user = account;

    commit(() => {
      account.lastAccess = new Date().toISOString();
    });

    try {
      if (data.remember) {
        storage.setItem(KEY + '-email', account.email);
      } else {
        storage.removeItem(KEY + '-email');
      }
    } catch {
      // El inicio de sesión puede continuar sin recordar el usuario.
    }

    return account;
  }
  function resetPassword(accountId, data) {
    const account = find('users', accountId);
    if (!canManageAccount(account)) throw new Error('No tenés permiso para restablecer esta cuenta.');
    const context = { purpose: 'reset', id: accountId };
    if (state.user.role !== 'superadmin') assertAccountVerification(context);
    const password = confirmedPassword(data);
    const verified = verificationStatus(context)?.status === 'verified';
    const saved = commit(() => {
      account.password = password;
      account.credentialsReady = true;
      if (verified) { account.emailVerified = true; account.emailVerifiedAt = new Date().toISOString(); }
    });
    state.user = find('users', state.user.id);
    if (saved) {
      clearVerification();
      return true;
    }
  }
  return { signIn, resetPassword, isAccountEnabled, emailVerification, assertAccountVerification, clearVerification };
}
