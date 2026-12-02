<script setup>
import PasswordFields from './PasswordFields.vue';
defineProps({ accountId: String });
const emit = defineEmits(['action']);
</script>
<template>
  <form data-form="reset-password" :data-id="accountId">
    <div class="form-grid">
      <p class="hint full">El usuario elige la contraseña nueva y se la comunica al administrador para registrarla y confirmarla. No se muestra la anterior.</p>
      <PasswordFields label="Nueva contraseña elegida por el usuario" />
    </div>
    <div data-form-error class="error" role="alert"></div>
    <div class="form-actions">
      <button type="button" class="" data-action="close" data-id="" @click.stop="emit('action', 'close', '')">Cancelar</button>
      <button class="primary" type="submit">Guardar</button>
    </div>
  </form>
</template>
