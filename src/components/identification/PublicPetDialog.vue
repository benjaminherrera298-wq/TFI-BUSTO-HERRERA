<script setup>
import PetImage from '../pets/PetImage.vue';

defineProps({ pet: { type: Object, required: true }, image: { type: Object, required: true }, canOpen: Boolean });
const emit = defineEmits(['action']);
</script>

<template>
  <div class="center">
    <PetImage :image="image" large />
    <h2>{{ pet.name }}</h2>
    <p>{{ pet.breed }}</p>
    <p>Esta mascota pertenece a una cuenta registrada.</p>
    <button v-if="canOpen" type="button" class="primary" data-action="pet" :data-id="pet.id"
            @click.stop="emit('action', 'pet', pet.id)">Ver perfil</button>
    <button v-else type="button" class="primary" data-action="public-login" :data-id="pet.qr"
            @click.stop="emit('action', 'public-login', pet.qr)">Iniciar sesión</button>
  </div>
</template>
