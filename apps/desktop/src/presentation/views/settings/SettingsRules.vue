<script setup lang="ts">
import { ref } from 'vue'
import { useSettingsStore } from '../../../application/stores/settings'
import type { RuleCheckDto, UserRule } from '../../../domain/models'
import AppIcon from '../../components/AppIcon.vue'
import { useI18n } from '../../i18n'

const settings = useSettingsStore()
const { t, txt } = useI18n()

const ruleLabel = ref('')
const rulePath = ref('')
const ruleTier = ref<UserRule['tier']>('A')
const ruleCheck = ref<RuleCheckDto | null>(null)
const ruleBusy = ref(false)

/** O núcleo valida a pasta (exclusões, pastas protegidas, alvo amplo) antes de salvar. */
async function addRule() {
  ruleBusy.value = true
  try {
    const check = await settings.gateway.checkRule([...settings.extraExclusions], rulePath.value)
    ruleCheck.value = check.code === 'ok' ? null : check
    if (check.code === 'ok' && settings.addUserRule({ label: ruleLabel.value, path: rulePath.value, tier: ruleTier.value })) {
      ruleLabel.value = ''
      rulePath.value = ''
    }
  } finally {
    ruleBusy.value = false
  }
}

function ruleCheckText(check: RuleCheckDto): string {
  return t(`settings.ruleCheck.${check.code}`, { detail: check.detail ?? '', reason: check.reason ? txt(check.reason) : '' })
}

const newPath = ref('')
function addExclusion() {
  if (settings.addExclusion(newPath.value)) newPath.value = ''
}
</script>

<template>
  <div class="st-panel cols">
    <section class="card" data-test="user-rules-settings">
      <div class="card-head">
        <h2>{{ t('settings.userRules') }}</h2>
        <span class="small muted mono">{{ settings.userRules.length }}</span>
      </div>
      <p class="card-sub">{{ t('settings.userRulesHint') }}</p>
      <form class="stack-sm" data-test="user-rule-form" @submit.prevent="addRule">
        <div class="add-row">
          <label class="sr-only" for="rule-label">{{ t('settings.ruleLabel') }}</label>
          <input id="rule-label" v-model="ruleLabel" class="select" :placeholder="t('settings.ruleLabel')" data-test="rule-label" />
          <label class="sr-only" for="rule-tier">Tier</label>
          <select id="rule-tier" v-model="ruleTier" class="select fit" data-test="rule-tier">
            <option value="A">A · {{ t('tier.A') }}</option>
            <option value="C">C · {{ t('tier.C') }}</option>
          </select>
        </div>
        <div class="add-row">
          <label class="sr-only" for="rule-path">{{ t('settings.rulePath') }}</label>
          <input id="rule-path" v-model="rulePath" class="select mono path" :placeholder="t('settings.rulePath')" data-test="rule-path" />
          <button type="submit" class="btn" :disabled="ruleBusy" data-test="add-rule">{{ t('settings.add') }}</button>
        </div>
        <p v-if="ruleCheck" class="small err" role="alert" data-test="rule-error">{{ ruleCheckText(ruleCheck) }}</p>
      </form>
      <TransitionGroup v-if="settings.userRules.length" tag="ul" name="list" class="entries" style="position: relative">
        <li v-for="r in settings.userRules" :key="r.path" data-test="user-rule">
          <span class="tier"><span class="sq" :style="{ background: `var(--t${r.tier})` }" />{{ r.tier }}</span>
          <span class="gi-name">
            <span>{{ r.label || r.path }}</span>
            <span class="mono muted">{{ r.path }}</span>
          </span>
          <button type="button" class="icon-btn" :aria-label="t('settings.remove', { path: r.path })" @click="settings.removeUserRule(r.path)">
            <AppIcon name="trash" :size="15" />
          </button>
        </li>
      </TransitionGroup>
      <p v-else class="empty" data-test="no-user-rules">{{ t('settings.noUserRules') }}</p>
    </section>

    <section class="card" data-test="exclusions-settings">
      <div class="card-head">
        <h2>{{ t('settings.exclusions') }}</h2>
        <span class="small muted mono">{{ settings.extraExclusions.length }}</span>
      </div>
      <p class="card-sub">{{ t('settings.exclusionsHint') }}</p>
      <form class="add-row" data-test="exclusions-form" @submit.prevent="addExclusion">
        <label class="sr-only" for="new-exclusion">{{ t('settings.exclusionPlaceholder') }}</label>
        <input id="new-exclusion" v-model="newPath" class="select mono path" :placeholder="t('settings.exclusionPlaceholder')" data-test="new-exclusion" />
        <button type="submit" class="btn" data-test="add-exclusion">{{ t('settings.add') }}</button>
      </form>
      <TransitionGroup v-if="settings.extraExclusions.length" tag="ul" name="list" class="entries" style="position: relative">
        <li v-for="path in settings.extraExclusions" :key="path" data-test="exclusion">
          <AppIcon name="folder" :size="15" />
          <span class="gi-name"><span class="mono">{{ path }}</span></span>
          <button type="button" class="icon-btn" :aria-label="t('settings.remove', { path })" @click="settings.removeExclusion(path)">
            <AppIcon name="trash" :size="15" />
          </button>
        </li>
      </TransitionGroup>
      <p v-else class="empty" data-test="no-exclusions">{{ t('settings.noExclusions') }}</p>
    </section>

    <section class="card wide">
      <label class="set-row" data-test="find-orphans">
        <span class="gi-name">
          <span>{{ t('settings.orphans') }}</span>
          <span class="small muted">{{ t('settings.orphansHint') }}</span>
        </span>
        <span class="switch">
          <input type="checkbox" :checked="settings.findOrphans" @change="settings.setFindOrphans(($event.target as HTMLInputElement).checked)" />
          <i />
        </span>
      </label>
    </section>
  </div>
</template>
