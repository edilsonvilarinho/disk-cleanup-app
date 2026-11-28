<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSettingsStore } from '../../../application/stores/settings'
import { useSystemStore } from '../../../application/stores/system'
import AppIcon from '../../components/AppIcon.vue'
import { useI18n } from '../../i18n'

const settings = useSettingsStore()
const system = useSystemStore()
const { t, txt } = useI18n()

const profiles = computed(() => system.info?.projectProfiles ?? [])
const active = computed(() => profiles.value.filter((p) => !settings.disabledProfiles.includes(p.id)).length)

const newRoot = ref('')
function addRoot() {
  if (settings.addProjectRoot(newRoot.value)) newRoot.value = ''
}
</script>

<template>
  <div class="st-panel cols">
    <section v-if="profiles.length" class="card" data-test="profiles-settings">
      <div class="card-head">
        <h2>{{ t('settings.profiles') }}</h2>
        <span class="small muted" data-test="profiles-active">{{ t('settings.profilesActive', { n: active, total: profiles.length }) }}</span>
      </div>
      <p class="card-sub">{{ t('settings.profilesHint') }}</p>
      <div class="profiles">
        <label v-for="p in profiles" :key="p.id" class="profile" :data-test="`profile-${p.id}`">
          <span class="gi-name"><strong>{{ txt(p.label) }}</strong></span>
          <span class="switch">
            <input type="checkbox" :checked="!settings.disabledProfiles.includes(p.id)" @change="settings.toggleProfile(p.id)" />
            <i />
          </span>
        </label>
      </div>
    </section>

    <section class="card" data-test="project-roots-settings">
      <h2>{{ t('settings.projectRoots') }}</h2>
      <p class="card-sub">{{ t('settings.projectRootsHint') }}</p>
      <form class="add-row" data-test="project-roots-form" @submit.prevent="addRoot">
        <label class="sr-only" for="new-project-root">{{ t('settings.projectRootPlaceholder') }}</label>
        <input
          id="new-project-root"
          v-model="newRoot"
          class="select mono path"
          :placeholder="t('settings.projectRootPlaceholder')"
          data-test="new-project-root"
        />
        <button type="submit" class="btn" data-test="add-project-root">{{ t('settings.add') }}</button>
      </form>
      <TransitionGroup v-if="settings.projectRoots.length" tag="ul" name="list" class="entries" style="position: relative">
        <li v-for="path in settings.projectRoots" :key="path" data-test="project-root">
          <AppIcon name="folder" :size="15" />
          <span class="gi-name"><span class="mono">{{ path }}</span></span>
          <button type="button" class="icon-btn" :aria-label="t('settings.remove', { path })" @click="settings.removeProjectRoot(path)">
            <AppIcon name="trash" :size="15" />
          </button>
        </li>
      </TransitionGroup>
      <p v-else class="empty" data-test="no-project-roots">{{ t('settings.noProjectRoots') }}</p>
    </section>
  </div>
</template>
