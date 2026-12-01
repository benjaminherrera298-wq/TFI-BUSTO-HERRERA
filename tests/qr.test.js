import test from 'node:test';
import assert from 'node:assert/strict';
import ZXing from '@zxing/library';
import { createPetQr, createPetQrSvg, findPetByIdentification, ensurePetQrIdentifiers, newPetQrIdentifier } from '../src/services/qrService.js';
import { createQrScanner, cameraErrorMessage } from '../src/services/qrScanner.js';

const pet = { id: 'p1', qr: 'qr-anterior', code: '41001', active: true, name: 'Luna', ownerId: 'privado', observations: 'Historia privada' };
const { QRCodeReader, BinaryBitmap, HybridBinarizer, RGBLuminanceSource } = ZXing;

test('ZXing decodifica la matriz real y obtiene solo el enlace con el identificador', () => {
  for (const identifier of ['qr-anterior', 'id con espacios/ñ?&=1', '123e4567-e89b-12d3-a456-426614174000']) {
    const qr = createPetQr({ ...pet, qr: identifier });
    const width = qr.size * 4;
    const pixels = new Uint8ClampedArray(width * width).fill(255);
    for (const { x, y } of qr.cells) {
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) pixels[(y * 4 + dy) * width + x * 4 + dx] = 0;
    }
    const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, width, width)));
    assert.equal(new QRCodeReader().decode(bitmap).getText(), '#qr=' + encodeURIComponent(identifier));
    assert.ok(qr.cells.every(({ x, y }) => x >= 4 && y >= 4 && x < qr.size - 4 && y < qr.size - 4));
    assert.doesNotMatch(qr.value, /privado|Luna|Historia/);
  }
});

test('SVG descargable coincide con el símbolo visible y no contiene datos privados', () => {
  const qr = createPetQr(pet), svg = createPetQrSvg(pet);
  assert.ok(svg.includes(`viewBox="0 0 ${qr.size} ${qr.size}"`));
  assert.equal((svg.match(/<rect /g) || []).length, qr.cells.length + 1);
  assert.doesNotMatch(svg, /Luna|privado|Historia|<script/);
  assert.equal(svg, createPetQrSvg({ ...pet, name: 'Nombre nuevo' }));
});

test('identificación acepta códigos anteriores, QR, fragmentos y URL sin consultar dominios', () => {
  for (const value of ['41001', 'qr-anterior', '#qr=qr-anterior', 'https://otro.example/app#qr=qr-anterior']) {
    assert.equal(findPetByIdentification([pet], value), pet);
  }
  const encoded = { ...pet, qr: 'á/=&' };
  assert.equal(findPetByIdentification([encoded], createPetQr(encoded).value), encoded);
  for (const value of ['', 'https://otro.example/app', '#qr=', '#qr=a&qr=b', 'no-existe', 'javascript:alert(1)']) {
    assert.throws(() => findPetByIdentification([pet], value));
  }
  assert.throws(() => findPetByIdentification([{ ...pet, active: false }], '41001'), /activa/);
  assert.throws(() => findPetByIdentification([pet, { ...pet, id: 'p2' }], '#qr=qr-anterior'), /duplicado/);
});

test('los identificadores existentes no cambian y los nuevos evitan colisiones', () => {
  const pets = [{ ...pet }, { id: 'p2' }];
  const candidates = ['qr-anterior', 'qr-nuevo'];
  assert.equal(ensurePetQrIdentifiers(pets, () => candidates.shift()), true);
  assert.equal(pets[0].qr, 'qr-anterior');assert.equal(pets[1].qr, 'qr-nuevo');
  assert.equal(ensurePetQrIdentifiers(pets, () => assert.fail('No debe generar otro identificador')), false);
  assert.throws(() => newPetQrIdentifier(pets, () => 'qr-anterior'), /único/);
});

function cameraFixture(extra = {}) {
  const track = { stopped: false, stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track] };
  const video = { srcObject: null, async play() {}, pause() {} };
  const controls = { stopped: false, stop() { this.stopped = true; } };
  let callback;
  const scanner = createQrScanner({
    secureContext: () => true, mediaDevices: () => ({ getUserMedia: async () => stream }),
    readerFactory: async () => ({ scan: (preview, onRead) => { callback = onRead; return controls; } }), ...extra
  });
  return { scanner, track, stream, video, controls, read: value => callback({ getText: () => value }) };
}

test('la cámara entrega una sola lectura y detiene únicamente su stream', async () => {
  const app = cameraFixture(), values = [];
  await app.scanner.startCamera(app.video, value => values.push(value));
  app.read('#qr=qr-anterior');app.read('#qr=qr-anterior');
  assert.deepEqual(values, ['#qr=qr-anterior']);
  assert.equal(app.track.stopped, true);assert.equal(app.controls.stopped, true);assert.equal(app.video.srcObject, null);
  app.scanner.stop();
});

test('cerrar mientras se espera permiso libera el stream que llegue tarde', async () => {
  let grant;
  const app = cameraFixture({ mediaDevices: () => ({ getUserMedia: () => new Promise(resolve => { grant = resolve; }) }) });
  const pending = app.scanner.startCamera(app.video, () => assert.fail('Diálogo cerrado'));
  app.scanner.stop();grant(app.stream);await pending;
  assert.equal(app.track.stopped, true);assert.equal(app.video.srcObject, null);
});

test('cerrar durante el arranque del video cancela la reproducción sin iniciar el decodificador', async () => {
  const app = cameraFixture();
  let rejectPlay;
  app.video.play = () => new Promise((resolve, reject) => { rejectPlay = reject; });
  const pending = app.scanner.startCamera(app.video, () => assert.fail('Diálogo cerrado'));
  await Promise.resolve();await Promise.resolve();
  assert.equal(typeof rejectPlay, 'function');
  app.scanner.stop();rejectPlay(new Error('Reproducción cancelada'));
  await pending;
  assert.equal(app.track.stopped, true);assert.equal(app.video.srcObject, null);
});

test('el escáner informa permisos, falta de dispositivo y contexto no seguro', async () => {
  for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError']) {
    const app = cameraFixture({ mediaDevices: () => ({ getUserMedia: async () => { throw { name }; } }) });
    await assert.rejects(app.scanner.startCamera(app.video, () => {}), new RegExp(cameraErrorMessage({ name }).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  const app = cameraFixture({ secureContext: () => false });
  await assert.rejects(app.scanner.startCamera(app.video, () => {}), /HTTPS o localhost/);
});

test('la lectura de imagen revoca su URL temporal y cancela resultados de un diálogo cerrado', async t => {
  const previous = URL.revokeObjectURL, revoked = [];
  URL.revokeObjectURL = value => { revoked.push(value); previous(value); };
  t.after(() => { URL.revokeObjectURL = previous; });
  const scanner = createQrScanner({ readerFactory: async () => ({ decodeFromImageUrl: async () => ({ getText: () => '#qr=qr-anterior' }) }) });
  const file = new Blob(['imagen ficticia'], { type: 'image/png' });
  assert.equal(await scanner.readImage(file), '#qr=qr-anterior');assert.equal(revoked.length, 1);
  await assert.rejects(scanner.readImage(new Blob(['texto'], { type: 'text/plain' })), /imagen/);
  let complete;
  const pendingScanner = createQrScanner({ readerFactory: async () => ({ decodeFromImageUrl: () => new Promise(resolve => { complete = resolve; }) }) });
  const pending = pendingScanner.readImage(file);
  await Promise.resolve();pendingScanner.stop();complete({ getText: () => 'no entregar' });
  assert.equal(await pending, null);assert.equal(revoked.length, 2);
});
