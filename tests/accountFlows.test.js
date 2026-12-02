import test from 'node:test';
import assert from 'node:assert/strict';
import { createSSRApp, nextTick } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createServices } from '../src/services/createServices.js';
import { EMAIL_CODE_DURATION } from '../src/services/authService.js';
import { loadVueComponent } from './helpers/loadVueComponent.js';
import { mountVueComponent } from './helpers/mountVueComponent.js';

const password = 'ClaveNueva!8';
function app(role = 'admin') {
  const db = {
    configured: true, samplePracticeVersion: 1,
    config: { name: 'Clínica ficticia', days: [1], start: '08:00', end: '18:00' },
    users: [
      { id: 'admin', role: 'admin', principal: true }, { id: 'other-admin', role: 'admin' },
      { id: 'super', role: 'superadmin' }, { id: 'other-super', role: 'superadmin' },
      { id: 'owner', role: 'owner', ownerId: 'o1' }, { id: 'vet', role: 'vet', vetId: 'v1' }
    ].map(account => ({ ...account, name: 'Persona Ficticia', email: account.id + '@example.com', password: '123456', active: true })),
    owners: [{ id: 'o1', name: 'Persona Ficticia', dni: '30111111', phone: '3815550001', email: 'owner@example.com', address: 'Calle ficticia 1', active: true }],
    vets: [{ id: 'v1', name: 'Profesional Ficticio', serviceIds: [], active: true }, { id: 'v2', name: 'Profesional Nuevo', serviceIds: [], active: true }],
    pets: [], clinical: [], tickets: [], waitingRoom: [], agendaNotes: [], reminders: [], services: [], schedules: [], products: [], notices: [], notifications: []
  };
  const state = { db, user: db.users.find(account => account.id === role), recovery: null };
  let saved = JSON.stringify(db), writes = 0, reject = false, nextId = 0;
  const services = createServices({ state, uid: () => 'new-' + ++nextId, onError() {}, storage: {
    getItem: () => saved, removeItem() {}, setItem(key, value) { if (reject) throw Error('Sin espacio'); saved = value; writes++; }
  } });
  return { ...services, state, writes: () => writes, reject: value => { reject = value; } };
}
const data = (role = 'owner') => ({ name: 'Persona Nueva', email: 'nueva@example.com', phone: '3815550022', role, ownerDni: '30222222', ownerAddress: 'Calle ficticia 2', vetId: role === 'vet' ? 'v2' : '', password, confirm: password });
const context = fields => ({ collection: 'users', id: '', email: fields.email, role: fields.role });
function verify(application, binding) {
  const sent = application.auth.emailVerification.request(binding);
  application.auth.emailVerification.verify(binding, sent.code);
  return sent;
}

test('crear una cuenta requiere correo verificado, contraseña confirmada y un solo guardado', async () => {
  const application = app(), fields = data();
  await assert.rejects(application.entities.saveEntity({ collection: 'users', data: { ...fields } }), /Verificá/);
  assert.equal(application.state.db.users.length, 6);assert.equal(application.writes(), 0);
  verify(application, context(fields));
  await assert.rejects(application.entities.saveEntity({ collection: 'users', data: { ...fields, confirm: 'Diferente!8' } }), /no coinciden/);
  assert.equal(application.writes(), 0);
  assert.equal(await application.entities.saveEntity({ collection: 'users', data: { ...fields } }), true);
  const created = application.state.db.users.find(account => account.email === fields.email);
  assert.equal(created.emailVerified, true);assert.equal(created.credentialsReady, true);assert.ok(created.ownerId);
  assert.equal(Object.hasOwn(created, 'confirm'), false);assert.equal(application.writes(), 1);
  assert.equal(application.auth.emailVerification.status(context(fields)), null);
  assert.equal(application.auth.signIn({ email: fields.email, password }).id, created.id);
});

test('el alta de veterinario verifica su cuenta y conserva el vínculo con el profesional', async () => {
  const application = app();
  const fields = { name: 'Profesional Nuevo', license: 'MP 777', specialty: 'Clínica general', email: 'nuevo-vet@example.com', password, confirm: password };
  const binding = { collection: 'vets', email: fields.email };
  await assert.rejects(application.entities.saveEntity({ collection: 'vets', data: { ...fields } }), /Verificá/);
  verify(application, binding);
  assert.equal(await application.entities.saveEntity({ collection: 'vets', data: { ...fields } }), true);
  const account = application.state.db.users.find(account => account.email === fields.email);
  const vet = application.people.find('vets', account.vetId);
  assert.equal(account.emailVerified, true);assert.equal(account.credentialsReady, true);
  assert.equal(Object.hasOwn(vet, 'password'), false);assert.equal(Object.hasOwn(vet, 'confirm'), false);
  assert.equal(application.writes(), 1);
});

test('un código incorrecto mantiene la cuenta pendiente y no modifica datos', () => {
  const application = app(), binding = context(data());
  const sent = application.auth.emailVerification.request(binding);
  assert.throws(() => application.auth.emailVerification.verify(binding, '000000'), /incorrecto/);
  assert.equal(application.auth.emailVerification.status(binding).status, 'incorrect');
  assert.throws(() => application.auth.assertAccountVerification(binding), /Verificá/);
  assert.equal(application.writes(), 0);
  application.auth.emailVerification.verify(binding, sent.code);
  assert.equal(application.auth.emailVerification.status(binding).status, 'verified');
});

test('los códigos vencen incluso después de verificarse y el reenvío invalida el anterior', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const application = app(), binding = context(data());
  const first = verify(application, binding);
  t.mock.timers.setTime(first.expiresAt + 1);
  assert.equal(application.auth.emailVerification.status(binding).status, 'expired');
  assert.throws(() => application.auth.assertAccountVerification(binding), /Verificá/);
  assert.throws(() => application.auth.emailVerification.verify(binding, first.code), /venció/);
  const second = application.auth.emailVerification.request(binding);
  assert.notEqual(second.code, first.code);assert.equal(second.expiresAt - Date.now(), EMAIL_CODE_DURATION);
  assert.throws(() => application.auth.emailVerification.verify(binding, first.code), /incorrecto/);
  application.auth.emailVerification.verify(binding, second.code);
});

test('la verificación queda ligada al correo, rol, operación y administrador que la solicita', () => {
  const application = app(), binding = context(data());
  verify(application, binding);
  for (const change of [{ email: 'otro@example.com' }, { role: 'vet' }, { collection: 'vets' }, { purpose: 'reset', id: 'owner' }]) {
    assert.throws(() => application.auth.assertAccountVerification({ ...binding, ...change }), /Verificá/);
  }
  application.state.user = application.people.find('users', 'other-admin');
  assert.throws(() => application.auth.assertAccountVerification(binding), /Verificá/);
  assert.equal(application.writes(), 0);
});

test('el administrador solo gestiona propietario y veterinario y el superadministrador todos los roles', () => {
  for (const actor of ['admin', 'super', 'owner', 'vet']) {
    for (const role of ['owner', 'vet', 'admin', 'superadmin']) {
      const application = app(actor), binding = context(data(role));
      if (actor === 'super' || (actor === 'admin' && ['owner', 'vet'].includes(role))) assert.doesNotThrow(() => application.auth.emailVerification.request(binding));
      else assert.throws(() => application.auth.emailVerification.request(binding), /permiso/);
    }
  }
});

test('el administrador no puede restablecer ni cambiar de estado cuentas administrativas', () => {
  const application = app();
  for (const id of ['admin', 'other-admin', 'super']) {
    assert.throws(() => application.auth.emailVerification.request({ purpose: 'reset', id }), /permiso/);
    assert.throws(() => application.auth.resetPassword(id, { password, confirm: password }), /permiso/);
    assert.equal(application.entities.toggleActive('users:' + id), undefined);
  }
  assert.equal(application.writes(), 0);
});

test('recuperar como administrador exige código del correo registrado y no autoriza otra cuenta', () => {
  const application = app(), binding = { purpose: 'reset', id: 'owner' };
  assert.throws(() => application.auth.resetPassword('owner', { password, confirm: password }), /Verificá/);
  const sent = verify(application, binding);assert.equal(sent.email, 'owner@example.com');
  assert.throws(() => application.auth.resetPassword('vet', { password, confirm: password }), /Verificá/);
  assert.throws(() => application.auth.resetPassword('owner', { password: 'password', confirm: 'password' }), /menos común/);
  assert.equal(application.auth.resetPassword('owner', { password, confirm: password }), true);
  assert.throws(() => application.auth.resetPassword('owner', { password, confirm: password }), /Verificá/);
  assert.equal(application.writes(), 1);
  assert.throws(() => application.auth.signIn({ email: 'owner@example.com', password: '123456' }), /credenciales/);
  assert.equal(application.auth.signIn({ email: 'owner@example.com', password }).id, 'owner');
});

test('el superadministrador restablece cualquier cuenta sin contraseña ni autorización de otro rol', () => {
  const application = app('super');
  for (const id of ['admin', 'other-admin', 'owner', 'vet', 'other-super', 'super']) {
    assert.equal(application.auth.resetPassword(id, { password, confirm: password }), true);
    assert.equal(application.people.find('users', id).password, password);
  }
  assert.equal(application.state.user.password, password);
});

test('propietario y veterinario no pueden iniciar una recuperación pública ni restablecer contraseñas', () => {
  for (const role of ['owner', 'vet']) {
    const application = app(role);
    assert.equal(application.auth.recover, undefined);
    assert.throws(() => application.auth.emailVerification.request({ purpose: 'reset', id: role }), /permiso/);
    assert.throws(() => application.auth.resetPassword(role, { password, confirm: password }), /permiso/);
    assert.equal(application.writes(), 0);
  }
});

test('un error de persistencia revierte la contraseña y permite reintentar con el código vigente', () => {
  const application = app(), binding = { purpose: 'reset', id: 'owner' };
  verify(application, binding);application.reject(true);
  assert.equal(application.auth.resetPassword('owner', { password, confirm: password }), undefined);
  assert.equal(application.people.find('users', 'owner').password, '123456');
  assert.equal(application.auth.emailVerification.status(binding).status, 'verified');
  application.reject(false);assert.equal(application.auth.resetPassword('owner', { password, confirm: password }), true);
});

test('no se cambia la contraseña desde la edición y cambiar correo exige una verificación nueva', async () => {
  const application = app(), account = application.people.find('users', 'owner');
  const fields = { ...account, password: '', email: 'nuevo-owner@example.com' };
  await assert.rejects(application.entities.saveEntity({ collection: 'users', id: account.id, data: { ...fields, password, confirm: password } }), /Recuperar contraseña/);
  await assert.rejects(application.entities.saveEntity({ collection: 'users', id: account.id, data: { ...fields } }), /Verificá/);
  verify(application, { collection: 'users', id: account.id, role: 'owner', email: fields.email });
  assert.equal(await application.entities.saveEntity({ collection: 'users', id: account.id, data: { ...fields } }), true);
  assert.equal(account.password, '123456');assert.equal(account.emailVerified, true);
});

test('las cuentas pendientes no ingresan y las cuentas anteriores conservan sus credenciales', () => {
  const application = app();
  const account = application.people.find('users', 'owner');
  account.emailVerified = false;
  assert.throws(() => application.auth.signIn({ email: account.email, password: '123456' }), /inactiva/);
  delete account.emailVerified;account.credentialsReady = false;
  assert.throws(() => application.auth.signIn({ email: account.email, password: '123456' }), /inactiva/);
  delete account.credentialsReady;
  assert.equal(application.auth.signIn({ email: account.email, password: '123456' }).id, 'owner');
});

const PasswordFields = await loadVueComponent(new URL('../src/components/forms/PasswordFields.vue', import.meta.url));
const EntityForm = await loadVueComponent(new URL('../src/components/forms/EntityForm.vue', import.meta.url));
test('los campos nuevos permiten mostrar y ocultar las dos contraseñas sin recibir la anterior', async () => {
  const view = mountVueComponent(PasswordFields, {});
  assert.equal(view.find(node => node.props.name === 'password').props.type, 'password');
  view.find(node => node.tag === 'button').props.onClick({ stopPropagation() {} });await nextTick();
  assert.equal(view.find(node => node.props.name === 'password').props.type, 'text');
  assert.equal(view.find(node => node.props.name === 'confirm').props.type, 'text');
  view.unmount();
});

test('el formulario de cuenta muestra las contraseñas solo después de verificar y nunca expone una anterior', async () => {
  const application = app();
  const props = { collection: 'users', item: { email: 'nueva@example.com', role: 'owner', password: 'ANTERIOR PRIVADA' }, today: '2026-12-02', verification: application.auth.emailVerification };
  const pending = await renderToString(createSSRApp(EntityForm, props));
  assert.doesNotMatch(pending, /ANTERIOR PRIVADA|name="password"/);
  assert.match(pending, /Correo pendiente/);assert.match(pending, /type="submit" disabled/);
});
