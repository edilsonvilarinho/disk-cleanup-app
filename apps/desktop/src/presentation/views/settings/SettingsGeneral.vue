<script setup lang="ts">
import { computed } from 'vue'
import type { ThemeMode } from '../../../application/settings'
import { useSettingsStore } from '../../../application/stores/settings'
import type { LanguagePreference } from '../../../i18n/i18n'
import AppIcon, { type IconName } from '../../components/AppIcon.vue'
import { useI18n } from '../../i18n'

const settings = useSettingsStore()
const { t, systemLocale } = useI18n()

const systemName = computed(() => (systemLocale.value === 'pt' ? t('settings.langPt') : t('settings.langEn')))
const THEMES: { mode: ThemeMode; icon: IconName; key: string }[] = [
  { mode: 'system', icon: 'monitor', key: 'settings.themeSystem' },
  { mode: 'light', icon: 'sun', key: 'settings.themeLight' },
  { mode: 'dark', icon: 'moon', key: 'settings.themeDark' },
]

function onLanguage(event: Event) {
  settings.setLanguage((event.target as HTMLSelectElement).value as LanguagePreference)
}

function onDepth(event: Event) {
  settings.setDefaultDepth(Number((event.target as HTMLSelectElement).value) as 1 | 2)
}
</script>

<template>
  <div class="st-panel narrow">
    <section class="card">
      <h2>{{ t('settings.appearance') }}</h2>
      <div class="set-rows">
        <div class="set-row">
          <label class="gi-name" for="language"><span>{{ t('settings.language') }}</span></label>
          <select id="language" class="select" data-test="language" :value="settings.language" @change="onLanguage">
            <option value="auto">{{ t('settings.languageAuto', { name: systemName }) }}</option>
            <option value="pt">{{ t('settings.langPt') }}</option>
            <option value="en">{{ t('settings.langEn') }}</option>
          </select>
        </div>
        <div class="set-row">
          <span id="theme-label" class="gi-name"><span>{{ t('settings.theme') }}</span></span>
          <div class="seg-ctl" role="radiogroup" aria-labelledby="theme-label">
            <label v-for="th in THEMES" :key="th.mode">
              <input
                type="radio"
                class="sr-only"
                name="theme"
                :value="th.mode"
                :checked="settings.theme === th.mode"
                :data-test="`theme-${th.mode}`"
                @change="settings.setTheme(th.mode)"
              />
              <AppIcon :name="th.icon" :size="14" />{{ t(th.key) }}
            </label>
          </div>
        </div>
      </div>
    </section>

    <section class="card">
      <h2>{{ t('settings.scanGroup') }}</h2>
      <div class="set-rows">
        <div class="set-row">
          <label class="gi-name" for="default-depth"><span>{{ t('settings.depth') }}</span></label>
          <select id="default-depth" class="select" data-test="default-depth" :value="settings.defaultDepth" @change="onDepth">
            <option :value="2">{{ t('survey.depth2') }}</option>
            <option :value="1">{{ t('survey.depth1') }}</option>
          </select>
        </div>
      </div>
    </section>
  </div>
</template>
