<script setup lang="ts">
// Cabeçalho ordenável: `<th>` com aria-sort e botão interno. Emite o próximo estado (ORD-RN01/RN08).
import { computed } from 'vue'
import { nextSort, type SortDir, type SortState } from '../../domain/sort'
import { useI18n } from '../i18n'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ label: string; sortKey: string; state: SortState<string> | null; first: SortDir; numeric?: boolean }>()
const emit = defineEmits<{ sort: [next: SortState<string> | null] }>()
const { t } = useI18n()

const active = computed<SortDir | null>(() => (props.state?.key === props.sortKey ? props.state.dir : null))
const ariaSort = computed(() => (active.value === 'asc' ? 'ascending' : active.value === 'desc' ? 'descending' : 'none'))
const icon = computed(() => (active.value === 'asc' ? 'sortasc' : active.value === 'desc' ? 'sortdesc' : 'sortnone'))
const next = computed(() => nextSort(props.state, props.sortKey, props.first))
// O rótulo anuncia a ação do próximo clique, não o estado atual.
const nextLabel = computed(() => t(`sort.${next.value ? next.value.dir : 'none'}`, { col: props.label }))
</script>

<template>
  <th scope="col" :class="{ num: numeric }" :aria-sort="ariaSort">
    <button type="button" class="sort-btn" :class="{ 'is-active': active !== null }" :aria-label="nextLabel" @click="emit('sort', next)">
      <span class="sort-label">{{ label }}</span>
      <AppIcon :name="icon" :size="12" />
    </button>
  </th>
</template>
