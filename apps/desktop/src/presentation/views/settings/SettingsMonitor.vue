<script setup lang="ts">
import { LOW_SPACE_OPTIONS, SCHEDULE_OPTIONS, type LowSpaceGb } from '../../../application/settings'
import { useSettingsStore } from '../../../application/stores/settings'
import type { ScanSchedule } from '../../../domain/monitor'
import AppIcon from '../../components/AppIcon.vue'
import { useI18n } from '../../i18n'

const settings = useSettingsStore()
const { t } = useI18n()
const value = (event: Event) => (event.target as HTMLSelectElement).value
</script>

<template>
  <div class="st-panel narrow">
    <section class="card" data-test="monitor-settings">
      <h2>{{ t('settings.monitor') }}</h2>
      <p class="card-sub">{{ t('settings.monitorHint') }}</p>
      <div class="set-rows">
        <label class="set-row" data-test="bg-tray">
          <span class="gi-name">
            <span>{{ t('settings.tray') }}</span>
            <span class="small muted">{{ t('settings.trayHint') }}</span>
          </span>
          <span class="switch">
            <input type="checkbox" :checked="settings.backgroundEnabled" @change="settings.setBackgroundEnabled(($event.target as HTMLInputElement).checked)" />
            <i />
          </span>
        </label>
        <div class="set-row">
          <label class="gi-name" for="low-space">
            <span>{{ t('settings.lowSpace') }}</span>
            <span class="small muted">{{ t('settings.lowSpaceHint') }}</span>
          </label>
          <select id="low-space" class="select" data-test="low-space" :value="settings.lowSpaceGb" @change="settings.setLowSpaceGb(Number(value($event)) as LowSpaceGb)">
            <option v-for="g in LOW_SPACE_OPTIONS" :key="g" :value="g">{{ g === 0 ? t('settings.lowSpaceOff') : `${g} GB` }}</option>
          </select>
        </div>
        <div class="set-row">
          <label class="gi-name" for="schedule"><span>{{ t('settings.schedule') }}</span></label>
          <select id="schedule" class="select" data-test="schedule" :value="settings.schedule" @change="settings.setSchedule(value($event) as ScanSchedule)">
            <option v-for="s in SCHEDULE_OPTIONS" :key="s" :value="s">{{ t(`settings.schedule_${s}`) }}</option>
          </select>
        </div>
      </div>
      <div class="note" data-test="never-auto">
        <AppIcon name="shield" />
        <span>{{ t('settings.neverAuto') }}</span>
      </div>
    </section>
  </div>
</template>
