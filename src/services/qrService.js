import QRCode from 'qrcode';

export function petQrValue(pet) {
  if (!pet?.qr || typeof pet.qr !== 'string') throw new Error('La mascota no tiene un identificador QR válido.');
  return '#qr=' + encodeURIComponent(pet.qr);
}

export function createPetQr(pet) {
  const value = petQrValue(pet);
  const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
  const margin = 4;
  const cells = [];
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (modules.get(y, x)) cells.push({ x: x + margin, y: y + margin });
    }
  }
  return { value, size: modules.size + margin * 2, cells };
}

export function createPetQrSvg(pet) {
  const { cells, size } = createPetQr(pet);
  const rectangles = cells.map(({ x, y }) => `<rect x="${x}" y="${y}" width="1" height="1"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="white"/><g fill="#1F2E5A">${rectangles}</g></svg>`;
}

export function findPetByIdentification(pets, value) {
  const text = String(value || '').trim();
  if (!text || text.length > 2048) throw new Error('Ingresá un código o identificador QR válido.');
  let identifier = text;
  const isLink = text.startsWith('#') || /^https?:\/\//i.test(text);
  if (isLink) {
    try {
      const fragment = text.startsWith('#') ? text.slice(1) : new URL(text).hash.slice(1);
      const values = new URLSearchParams(fragment).getAll('qr');
      if (values.length !== 1 || !values[0]) throw new Error();
      identifier = values[0];
    } catch {
      throw new Error('El enlace no contiene un identificador QR válido.');
    }
  }
  // Un QR enlazado se resuelve por qr; el código manual nunca cambia esa asociación.
  const matches = pets.filter(pet => pet.qr === identifier || (!isLink && /^\d{5}$/.test(text) && String(pet.code) === text));
  if (matches.length > 1) throw new Error('El identificador está duplicado. Revisá las mascotas antes de continuar.');
  if (!matches.length || !matches[0].active) throw new Error('No se encontró una mascota activa con ese identificador en este navegador.');
  return matches[0];
}

export function newPetQrIdentifier(pets, uid) {
  const used = new Set(pets.map(pet => pet.qr));
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = uid();
    if (typeof value === 'string' && value && !used.has(value)) return value;
  }
  throw new Error('No se pudo generar un identificador QR único.');
}

export function ensurePetQrIdentifiers(pets, uid) {
  let changed = false;
  for (const pet of pets) {
    if (!pet.qr) {
      pet.qr = newPetQrIdentifier(pets, uid);
      changed = true;
    }
  }
  return changed;
}
