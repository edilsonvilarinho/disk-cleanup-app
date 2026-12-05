<script setup lang="ts">
import { computed } from 'vue'
import type { ThemeMode } from '../../../application/settings'
import { useBackupStore } from '../../../application/stores/backup'
import { useSettingsStore } from '../../../application/stores/settings'
import { useSystemStore } from '../../../application/stores/system'
import type { LanguagePreference } from '../../../i18n/i18n'
import AppIcon, { type IconName } from '../../components/AppIcon.vue'
import { useI18n } from '../../i18n'

const settings = useSettingsStore()
const system = useSystemStore()
const backup = useBackupStore()
const { t, err, date, systemLocale } = useI18n()
const SIGN = { add: '+', change: '~' } as const
/** Ajuda do padrão de profundidade: a raiz do sistema, ou a forma genérica quando ela não é conhecida. */
const depthHint = computed(() => {
  const root = system.info?.volumeRoot
  const where = root ? t('survey.depthWhere', { root }) : t('survey.depthRootFallback')
  const line = t(settings.defaultDepth === 1 ? 'survey.depthHint1' : 'survey.depthHint2', { where })
  return `${line} ${t('survey.depthHintProfile')}`
})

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
          <div class="gi-name">
            <label for="default-depth"><span>{{ t('settings.depth') }}</span></label>
            <p id="default-depth-hint" class="depth-hint small muted" data-test="default-depth-hint">{{ depthHint }}</p>
          </div>
          <select id="default-depth" class="select" data-test="default-depth" aria-describedby="default-depth-hint" :value="settings.defaultDepth" @change="onDepth">
            <option :value="2">{{ t('survey.depth2Option') }}</option>
            <option :value="1">{{ t('survey.depth1Option') }}</option>
          </select>
        </div>
      </div>
    </section>

    <section class="card" data-test="backup">
      <h2>{{ t('settings.backup.title') }}</h2>
      <div class="set-rows">
        <div class="set-row">
          <span class="gi-name"><span>{{ t('settings.backup.what') }}</span><span class="small muted">{{ t('settings.backup.whatHint') }}</span></span>
          <div class="field">
            <button type="button" class="btn" data-test="backup-export" @click="backup.exportFile()">{{ t('settings.backup.export') }}</button>
            <button type="button" class="btn" data-test="backup-import" :disabled="backup.status === 'busy'" @click="backup.importFile()">{{ t('settings.backup.import') }}</button>
          </div>
        </div>
      </div>
      <p v-if="backup.savedPath" class="small ok" role="status" data-test="backup-saved">{{ t('settings.backup.saved', { path: backup.savedPath }) }}</p>
      <p v-if="backup.error" class="small err" role="alert" data-test="backup-error">{{ err(backup.error) }}</p>
      <p v-if="backup.status === 'applied'" class="small ok" role="status" data-test="backup-applied">{{ t('settings.backup.applied') }}</p>
      <!-- Importar nunca aplica direto: o que muda, o que foi recusado e a confirmação colada no botão. -->
      <div v-if="backup.status === 'preview'" class="stack-sm" data-test="backup-preview">
        <div class="divider" />
        <span class="small muted">{{ t('settings.backup.from', { version: backup.appVersion || '?', date: backup.exportedAt ? date(backup.exportedAt, false) : '?' }) }}</span>
        <p v-if="!backup.changes.length && !backup.refused.length" class="small muted" data-test="backup-nothing">{{ t('settings.backup.nothing') }}</p>
        <ul class="checklist small">
          <li v-for="c in backup.changes" :key="c.area + c.value" data-test="backup-change">
            <span class="mono">{{ SIGN[c.kind] }}</span>
            <span>{{ t(`settings.backup.area.${c.area}`) }} · <span class="mono">{{ c.area === 'pref' ? t(`settings.backup.pref.${c.value}`) : c.value }}</span></span>
          </li>
          <li v-for="r in backup.refused" :key="r.path" class="muted" data-test="backup-refused">
            <span class="mono">×</span>
            <span>{{ t('settings.backup.area.rule') }} · <span class="mono">{{ r.path }}</span> · {{ t(`settings.backup.refused.${r.code}`) }}</span>
          </li>
        </ul>
        <label class="ack" :class="{ on: backup.acknowledged }">
          <input v-model="backup.acknowledged" type="checkbox" data-test="backup-ack" />
          <span>{{ t('settings.backup.ack') }}</span>
        </label>
        <div class="field">
          <button type="button" class="btn" data-test="backup-cancel" @click="backup.cancel()">{{ t('settings.backup.cancel') }}</button>
          <button type="button" class="btn btn-primary" data-test="backup-apply" :disabled="!backup.acknowledged || !backup.changes.length" @click="backup.apply()">
            {{ t('settings.backup.apply', { n: backup.changes.length }) }}
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
