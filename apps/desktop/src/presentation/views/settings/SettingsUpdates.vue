<script setup lang="ts">
import { computed } from 'vue'
import { useSettingsStore } from '../../../application/stores/settings'
import { useUpdateStore } from '../../../application/stores/update'
import AppIcon from '../../components/AppIcon.vue'
import { useI18n } from '../../i18n'
import VersionHistory from './VersionHistory.vue'

const settings = useSettingsStore()
const update = useUpdateStore()
const { t, err } = useI18n()
const checked = (event: Event) => (event.target as HTMLInputElement).checked

// Disponível/baixando/pronta aparecem no aviso da barra lateral, com a ação.
const status = computed(() => {
  if (update.status === 'checking') return { icon: 'refresh', cls: 'busy', text: t('update.checking') } as const
  if (update.status === 'upToDate') return { icon: 'check', cls: '', text: t('update.upToDate') } as const
  if (update.status === 'error') return { icon: 'warn', cls: 'err', text: t('update.failed', { error: err(update.error!) }) } as const
  return null
})
</script>

<template>
  <div class="st-panel upd">
    <section class="card" data-test="update-settings">
      <h2>{{ t('update.title') }}</h2>
      <div class="upd-status">
        <span v-if="status" class="upd-ico" :class="status.cls"><AppIcon :name="status.icon" :class="{ spin: status.cls === 'busy' }" /></span>
        <span class="gi-name">
          <span class="mono small">{{ t('update.installed', { version: update.version ?? '—' }) }}</span>
          <Transition name="fade" mode="out-in">
            <span v-if="status" :key="update.status" class="small muted" role="status" data-test="update-status">{{ status.text }}</span>
          </Transition>
        </span>
        <button type="button" class="btn" data-test="update-check" :disabled="update.busy" @click="update.check(settings.betaUpdates)">
          {{ t('update.check') }}
        </button>
      </div>
      <div class="set-rows">
        <label class="set-row">
          <span class="gi-name">
            <span>{{ t('update.auto') }}</span>
            <span class="small muted">{{ t('update.autoHint') }}</span>
          </span>
          <span class="switch">
            <input type="checkbox" data-test="auto-update" :checked="settings.autoUpdate" @change="settings.setAutoUpdate(checked($event))" />
            <i />
          </span>
        </label>
        <label class="set-row">
          <span class="gi-name">
            <span>{{ t('update.beta') }}</span>
            <span class="small muted">{{ t('update.betaHint') }}</span>
          </span>
          <span class="switch">
            <input type="checkbox" data-test="beta-updates" :checked="settings.betaUpdates" @change="settings.setBetaUpdates(checked($event))" />
            <i />
          </span>
        </label>
        <label class="set-row">
          <span class="gi-name">
            <span>{{ t('releaseNotes.showAfterUpdate') }}</span>
            <span class="small muted">{{ t('releaseNotes.showAfterUpdateHint') }}</span>
          </span>
          <span class="switch">
            <input type="checkbox" data-test="release-notes" :checked="settings.releaseNotes" @change="settings.setReleaseNotes(checked($event))" />
            <i />
          </span>
        </label>
      </div>
    </section>
    <VersionHistory />
  </div>
</template>
