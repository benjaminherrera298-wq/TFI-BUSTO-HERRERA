<script setup>
import { ref } from 'vue';
import { PASSWORD_MIN_LENGTH } from '../../services/validation.js';

defineProps({ label: { type: String, default: 'Contraseña elegida por el usuario' } });
const visible = ref(false);
</script>

<template>
  <label class="field">{{ label }}
    <input name="password" :type="visible ? 'text' : 'password'" required :minlength="PASSWORD_MIN_LENGTH" maxlength="128" autocomplete="new-password">
  </label>
  <label class="field">Confirmar contraseña
    <input name="confirm" :type="visible ? 'text' : 'password'" required :minlength="PASSWORD_MIN_LENGTH" maxlength="128" autocomplete="new-password">
  </label>
  <div class="full">
    <p class="muted">Al menos 8 caracteres. No uses contraseñas comunes ni un solo carácter repetido.</p>
    <button type="button" class="ghost small" :aria-pressed="visible" @click.stop="visible = !visible">{{ visible ? 'Ocultar contraseñas' : 'Mostrar contraseñas' }}</button>
  </div>
</template>
