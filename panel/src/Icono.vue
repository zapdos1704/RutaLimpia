<script setup>
/* Ícono de Lucide dentro de Vue (createIcons reemplaza nodos y Vue perdería el rastro). */
import { computed } from 'vue';
import { icons } from 'virtual:panel-icons';
const props = defineProps({ name: { type: String, required: true } });
const paths = computed(() => (icons[props.name.split('-').map(p => p[0].toUpperCase() + p.slice(1)).join('')] || [])[2] || []);
</script>
<template><svg class="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><component :is="tag" v-for="([tag, attrs], i) in paths" :key="name + i" v-bind="attrs" /></svg></template>
