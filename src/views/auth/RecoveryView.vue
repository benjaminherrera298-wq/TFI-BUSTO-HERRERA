<script setup>
import { ref, computed } from 'vue';
import EmailVerification from '../../components/forms/EmailVerification.vue';
import ResetPasswordForm from '../../components/forms/ResetPasswordForm.vue';
const props = defineProps({ account: Object, verification: Object, direct: Boolean });
const emit = defineEmits(['action']);
const checked = ref(props.account && props.verification ? props.verification.status({ purpose: 'reset', id: props.account.id }) : null);
const binding = computed(() => ({ purpose: 'reset', id: props.account?.id || '' }));
</script>
<template>
  <p v-if="!account" class="muted">Seleccioná una cuenta desde Usuarios. La recuperación se realiza con asistencia de administración.</p>
  <template v-else>
    <p><b>{{ account.name }}</b><br>{{ account.email }}</p>
    <p v-if="direct" class="hint">Superadministrador: podés restablecer cualquier cuenta sin autorización de otro rol. La verificación de correo es opcional en este restablecimiento simulado.</p>
    <EmailVerification :binding="binding" :operations="verification" @change="checked = $event" />
    <ResetPasswordForm v-if="direct || checked?.status === 'verified'" :account-id="account.id" @action="(...args) => emit('action', ...args)" />
  </template>
</template>
