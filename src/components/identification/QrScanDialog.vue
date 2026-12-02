<script setup>
import { ref, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { createQrScanner } from '../../services/qrScanner.js';

defineProps({ rows: { type: Array, default: () => [] }, forEntry: { type: Boolean, default: true } });
const emit = defineEmits(['action', 'identify']);
const code = ref('');
const video = ref(null);
const cameraActive = ref(false);
const busy = ref(false);
const error = ref('');
const scanner = createQrScanner();
let dialog;
let disposed = false;

function stop() {
  scanner.stop();
  cameraActive.value = false;
  busy.value = false;
}

async function startCamera() {
  error.value = '';
  cameraActive.value = true;
  busy.value = true;
  await nextTick();
  try {
    await scanner.startCamera(video.value, value => {
      cameraActive.value = false;
      busy.value = false;
      emit('identify', value);
    });
  } catch (failure) {
    if (!disposed) error.value = failure.message;
    cameraActive.value = false;
  } finally {
    busy.value = false;
  }
}

async function readImage(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  stop();
  busy.value = true;
  error.value = '';
  try {
    const value = await scanner.readImage(file);
    if (value && !disposed) emit('identify', value);
  } catch (failure) {
    if (!disposed) error.value = failure.message;
  } finally {
    busy.value = false;
    event.target.value = '';
  }
}

onMounted(() => {
  dialog = video.value?.closest?.('dialog');
  dialog?.addEventListener('close', stop);
  dialog?.addEventListener('cancel', stop);
});
onBeforeUnmount(() => {
  disposed = true;
  stop();
  dialog?.removeEventListener('close', stop);
  dialog?.removeEventListener('cancel', stop);
});
</script>

<template>
  <form data-form="admin-code">
    <div class="form-grid">
      <label class="field">Código de 5 dígitos, identificador o enlace QR
        <input v-model="code" name="code" type="text" autocomplete="off" placeholder="Ej. 48210 o #qr=..." maxlength="2048" required>
      </label>
    </div>
    <div data-form-error class="error" role="alert"></div>
    <div class="form-actions qr-scan-actions">
      <button class="primary" type="submit">Identificar por código</button>
      <button class="primary" type="button" :disabled="busy || cameraActive" @click.stop="startCamera">Abrir cámara</button>
    </div>
    <p class="muted" style="margin:0.4rem 0 0;">Podés escribir el código o pegar el identificador. La mascota debe existir en los datos de este navegador.</p>
  </form>
  <hr>
  <div class="row">
    <button v-if="cameraActive" type="button" @click.stop="stop">Detener cámara</button>
  </div>
  <video ref="video" v-show="cameraActive" autoplay muted playsinline style="width:100%;max-height:260px;object-fit:contain;"></video>
  <p v-if="cameraActive" class="muted" role="status">Apuntá la cámara al código QR.</p>
  <label class="field">Leer QR desde una imagen
    <input type="file" accept="image/*" :disabled="busy" @change.stop="readImage">
  </label>
  <div v-if="error" class="error" role="alert">{{ error }}</div>
  <p v-if="forEntry" class="muted">También podés seleccionar una mascota para identificarla en recepción.</p>
  <div v-if="forEntry" class="scan-list">
    <template v-for="row in rows" :key="row.pet.id">
      <button v-if="row.busy" type="button" class="scan-pick" disabled>
        <b>{{ row.pet.name }}</b> · Código {{ row.pet.code || '—' }}<br>
        <small>{{ row.pet.species }} · {{ row.pet.breed }} · {{ row.ownerName }} · QR {{ String(row.pet.qr || row.pet.id).slice(0, 8) }}</small><br>
        <span class="badge waiting">Ya ingresado · {{ row.busy.status }}</span>
      </button>
      <button v-else type="button" class="scan-pick" data-action="admin-scan-pick" :data-id="row.pet.id"
              @click.stop="emit('action', 'admin-scan-pick', row.pet.id)">
        <b>{{ row.pet.name }}</b> · Código {{ row.pet.code || '—' }}<br>
        <small>{{ row.pet.species }} · {{ row.pet.breed }} · {{ row.ownerName }} · QR {{ String(row.pet.qr || row.pet.id).slice(0, 8) }}</small>
      </button>
    </template>
    <p v-if="!rows.length" class="muted">No hay mascotas activas para escanear.</p>
  </div>
</template>

<style scoped>
.qr-scan-actions {
  display: inline-grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  max-width: 100%;
}
</style>
