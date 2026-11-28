<script setup lang="ts">
import { computed, nextTick, ref, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSettingsStore } from '../../application/stores/settings'
import { SETTINGS_TABS, settingsTab, type SettingsTab } from '../../domain/settingsTabs'
import { useActiveIndicator } from '../activeIndicator'
import AppIcon, { type IconName } from '../components/AppIcon.vue'
import { useI18n } from '../i18n'
import SettingsGeneral from './settings/SettingsGeneral.vue'
import SettingsMonitor from './settings/SettingsMonitor.vue'
import SettingsProjects from './settings/SettingsProjects.vue'
import SettingsRules from './settings/SettingsRules.vue'
import SettingsUpdates from './settings/SettingsUpdates.vue'

// Configurações em abas: uma por vez, cada uma cabendo na janela. A aba vai na rota
// (/configuracoes/<aba>), então a versão na barra de status abre direto em Atualizações.
const settings = useSettingsStore()
const route = useRoute()
const router = useRouter()
const { t } = useI18n()

const tab = computed(() => settingsTab(route.params.tab))
const TABS: Record<SettingsTab, { icon: IconName; panel: Component }> = {
  geral: { icon: 'gear', panel: SettingsGeneral },
  projetos: { icon: 'box', panel: SettingsProjects },
  regras: { icon: 'rule', panel: SettingsRules },
  monitoramento: { icon: 'bell', panel: SettingsMonitor },
  atualizacoes: { icon: 'download', panel: SettingsUpdates },
}
/** Só o que a pessoa personalizou ganha contador: dá para ver de fora o que mudou. */
const counts = computed<Partial<Record<SettingsTab, number>>>(() => ({
  projetos: settings.projectRoots.length,
  regras: settings.userRules.length + settings.extraExclusions.length,
}))

const tabsEl = ref<HTMLElement | null>(null)
const indicator = useActiveIndicator(tabsEl, () => tab.value, '[aria-selected="true"]')

function select(next: SettingsTab) {
  return router.push({ name: 'settings', params: { tab: next } })
}

/** Setas, Home e End trocam a aba (padrão WAI-ARIA de abas) e levam o foco junto. */
async function onKey(event: KeyboardEvent) {
  const i = SETTINGS_TABS.indexOf(tab.value)
  const last = SETTINGS_TABS.length - 1
  const moves: Record<string, number> = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }
  const target = moves[event.key]
  if (target === undefined) return
  event.preventDefault()
  const next = SETTINGS_TABS[target]!
  await router.replace({ name: 'settings', params: { tab: next } })
  await nextTick()
  tabsEl.value?.querySelector<HTMLElement>(`#tab-${next}`)?.focus()
}

/** "Salvo automaticamente" acende a cada preferência alterada (a chave reinicia a animação).
 *  Gravações do próprio app (versão vista, leitura) não contam. */
const NOT_USER = new Set(['load', 'persist', 'classifyRequest', 'setSeenVersion'])
const savedTick = ref(0)
settings.$onAction(({ name, after }) => {
  if (!NOT_USER.has(name)) after(() => savedTick.value++)
})
</script>

<template>
  <div class="st-head">
    <header class="page-head">
      <div class="titles">
        <span class="label-caps">{{ t('settings.eyebrow') }}</span>
        <h1>{{ t('settings.title') }}</h1>
      </div>
      <span :key="savedTick" class="small muted saved" :class="{ flash: savedTick > 0 }" data-test="saved">
        <AppIcon name="check" :size="13" />{{ t('settings.saved') }}
      </span>
    </header>
    <div ref="tabsEl" class="st-tabs has-ind" role="tablist" :aria-label="t('settings.tabs.label')">
      <span class="active-ind" :style="indicator" aria-hidden="true" />
      <button
        v-for="id in SETTINGS_TABS"
        :id="`tab-${id}`"
        :key="id"
        type="button"
        role="tab"
        class="st-tab"
        aria-controls="settings-panel"
        :aria-selected="id === tab"
        :tabindex="id === tab ? 0 : -1"
        :data-test="`tab-${id}`"
        @click="select(id)"
        @keydown="onKey"
      >
        <AppIcon :name="TABS[id].icon" :size="15" />{{ t(`settings.tabs.${id}`) }}
        <span v-if="counts[id]" class="count">{{ counts[id] }}</span>
      </button>
    </div>
  </div>

  <div id="settings-panel" role="tabpanel" :aria-labelledby="`tab-${tab}`">
    <component :is="TABS[tab].panel" :key="tab" />
  </div>
</template>
