<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({ binding: { type: Object, required: true }, operations: Object });
const emit = defineEmits(['change']);
const current = ref(null);
const code = ref('');
const error = ref('');
let timer;
let dialog;
function stop() {
  clearInterval(timer);
  props.operations?.cancel?.();
  current.value = null;
  emit('change', null);
}

function refresh() {
  try { current.value = props.operations?.status(props.binding) || null; }
  catch { current.value = null; }
  emit('change', current.value);
}
function request() {
  error.value = '';
  code.value = '';
  try { props.operations.request(props.binding); }
  catch (failure) { error.value = failure.message; }
  refresh();
}
function verify() {
  error.value = '';
  try { props.operations.verify(props.binding, code.value); }
  catch (failure) { error.value = failure.message; }
  refresh();
}
watch(() => JSON.stringify(props.binding), () => { code.value = ''; error.value = ''; refresh(); }, { immediate: true });
onMounted(() => {
  timer = setInterval(refresh, 1000);
  dialog = globalThis.document?.querySelector?.('#modal');
  dialog?.addEventListener('close', stop);
});
onBeforeUnmount(() => { clearInterval(timer); dialog?.removeEventListener('close', stop); });
</script>

<template>
  <section class="owner-box full" aria-label="Verificación de correo simulada">
    <p class="hint">Demostración simulada: no se envía ningún correo real. El usuario comunica el código al administrador.</p>
    <p role="status">
      <b v-if="current?.status === 'verified'">Correo verificado (simulado).</b>
      <b v-else-if="current?.status === 'expired'">Código vencido. Solicitá uno nuevo.</b>
      <b v-else-if="current?.status === 'incorrect'">Código incorrecto. El correo sigue pendiente.</b>
      <b v-else>Correo pendiente de verificación.</b>
    </p>
    <button type="button" class="small" :disabled="!operations" @click.stop="request">{{ current ? 'Reenviar código simulado' : 'Solicitar código simulado' }}</button>
    <template v-if="current">
      <p class="muted">Buzón simulado de {{ current.email }}: <b data-demo-code>{{ current.code }}</b>. El código vence a los 10 minutos.</p>
      <div v-if="current.status !== 'verified'" class="row">
        <label class="field">Código comunicado por el usuario
          <input v-model="code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" aria-label="Código comunicado por el usuario">
        </label>
        <button type="button" class="small" :disabled="current.status === 'expired'" @click.stop="verify">Verificar código</button>
      </div>
    </template>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
