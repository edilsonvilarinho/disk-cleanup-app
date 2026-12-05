<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useClassificationStore, type ClassificationTab } from '../../application/stores/classification'
import { MIN_IDLE_OPTIONS, TRASH_AGE_OPTIONS, type MinIdleDays, type TrashMinAgeDays } from '../../application/settings'
import { useSettingsStore } from '../../application/stores/settings'
import type { CandidateDto, SkippedDto } from '../../domain/models'
import { inUseGroups } from '../../domain/inUse'
import { BUILT_IN_PRESETS, matchingPreset, presetSelection, savablePreset, type BuiltInPreset } from '../../domain/presets'
import { sortRows, type SortState } from '../../domain/sort'
import { TIERS } from '../../domain/selection'
import AppIcon from '../components/AppIcon.vue'
import SortHeader from '../components/SortHeader.vue'
import TierBadge from '../components/TierBadge.vue'
import { useI18n } from '../i18n'

const store = useClassificationStore()
const settings = useSettingsStore()
const { t, txt, err, gb, num, locale } = useI18n()

// Ordenação da tabela de candidatos: vale para todas as abas de tier e não toca a seleção (ORD-RN07).
const sort = ref<SortState<string> | null>(null)
const sortedVisible = computed(() =>
  sortRows(store.visible, sort.value, (c: CandidateDto, key) => (key === 'size' ? c.sizeBytes : txt(c.label)), locale.value),
)
function onSort(next: SortState<string> | null) {
  sort.value = next
}

onMounted(() => store.ensureLoaded(settings.classifyRequest, settings.minIdleDays))
const reload = () => store.load(settings.classifyRequest, settings.minIdleDays)
const hasProjects = computed(() => store.visible.some((c) => c.project !== null))
const hasFiles = computed(() => store.visible.some((c) => c.origin === 'file' || c.origin === 'duplicate' || c.origin === 'orphan' || c.origin === 'tidy'))
const inUse = computed(() => inUseGroups(store.visible))

/** Perfil que bate com a seleção atual; mexer à mão vira "personalizada". */
const preset = computed(() => matchingPreset(store.selected, store.candidates, settings.minIdleDays, settings.selectionPresets))
const presetName = ref('')
function onPreset(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  const saved = value.startsWith('saved:') ? settings.selectionPresets[Number(value.slice(6))] : undefined
  const ref = saved ? { kind: 'saved' as const, ids: saved.ids } : { kind: value as BuiltInPreset }
  store.applySelection(presetSelection(ref, store.candidates, settings.minIdleDays))
}
function savePreset() {
  if (settings.savePreset(presetName.value, savablePreset(store.selected, store.candidates))) presetName.value = ''
}
const activeSaved = computed(() => (preset.value.startsWith('saved:') ? settings.selectionPresets[Number(preset.value.slice(6))] : undefined))
const findTidy = () => store.findTidy(settings.classifyRequest, settings.minIdleDays)
const findDuplicates = () => store.findDuplicates(settings.classifyRequest, settings.minIdleDays)

function onMinIdle(event: Event) {
  const days = Number((event.target as HTMLSelectElement).value) as MinIdleDays
  settings.setMinIdleDays(days)
  store.applyMinIdle(days)
}

/** Idade mínima dos itens da Lixeira: guarda e reclassifica (o tamanho muda). */
function onTrashAge(event: Event) {
  settings.setTrashMinAgeDays(Number((event.target as HTMLSelectElement).value) as TrashMinAgeDays)
  void reload()
}

function idleText(c: CandidateDto): string {
  if (c.idleDays === null) return t('classify.idleUnknown')
  if (c.origin === 'file') return t('classify.modified', { n: c.idleDays })
  return c.idleDays === 0 ? t('classify.idleToday') : t('classify.idle', { n: c.idleDays })
}

const tabs = computed<{ id: ClassificationTab; label: string }[]>(() => [
  ...TIERS.map((tier) => ({ id: tier as ClassificationTab, label: `${tier} · ${t(`tier.${tier}`)}` })),
  { id: 'X', label: t('classify.exclusions') },
])

function skipText(s: SkippedDto): string {
  return t(`skip.${s.code}`, { detail: s.detail ?? '', reason: s.reason ? txt(s.reason) : '' })
}
</script>

<template>
  <header class="page-head">
    <div class="titles">
      <span class="label-caps">{{ t('classify.eyebrow') }}</span>
      <h1>{{ t('classify.title') }}</h1>
    </div>
    <div class="actions">
      <button type="button" class="btn" data-test="reclassify" :disabled="store.status === 'running'" @click="reload">{{ t('classify.reclassify') }}</button>
      <RouterLink v-if="store.total.count > 0" class="btn btn-primary" to="/plano" data-test="to-plan">{{ t('classify.toPlan') }}</RouterLink>
      <button v-else type="button" class="btn btn-primary" disabled data-test="to-plan">{{ t('classify.toPlan') }}</button>
    </div>
  </header>

  <div class="note" role="note"><span>{{ t('classify.note') }}</span></div>

  <!-- Sem progresso informado pelo núcleo: esqueleto por tier (os tiers são fixos; os itens não). -->
  <section v-if="store.status === 'running'" class="card" role="status" data-test="classify-loading">
    <div class="card-head">
      <h2>{{ t('classify.loading') }}</h2>
      <span class="pill info live"><span class="dot" />{{ t('survey.live') }}</span>
    </div>
    <div class="indet" aria-hidden="true" />
    <div class="skel-grid" aria-hidden="true">
      <div v-for="(tier, g) in TIERS" :key="tier" class="skel-group">
        <TierBadge :tier="tier" />
        <div v-for="r in 3" :key="r" class="skel-row" :style="{ animationDelay: `${g * 0.08 + r * 0.04}s` }">
          <span class="skel" :style="{ width: `${38 + ((r * 17 + g * 11) % 30)}%` }" />
          <span class="skel" style="width: 56px" />
        </div>
      </div>
    </div>
  </section>
  <div v-if="store.error" class="note warn-note" role="alert" data-test="classify-error">
    <span>{{ t('classify.failed', { error: err(store.error) }) }}</span>
    <button type="button" class="btn" data-test="retry" @click="reload">{{ t('common.retry') }}</button>
  </div>

  <div v-if="store.report" class="grid-aside">
    <section class="card" :aria-label="t('classify.tiers')">
      <div class="tabs" role="tablist" :aria-label="t('classify.tiers')">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="tab"
          role="tab"
          :aria-selected="store.activeTab === tab.id"
          :data-test="`tab-${tab.id}`"
          @click="store.setTab(tab.id)"
        >
          {{ tab.label }}
          <span class="count">{{ tab.id === 'X' ? store.report.exclusions.length : store.counts[tab.id] }}</span>
        </button>
      </div>

      <template v-if="store.activeTab === 'X'">
        <div class="table-wrap" data-test="exclusions">
          <table>
            <thead><tr><th scope="col">{{ t('classify.path') }}</th><th scope="col">{{ t('classify.reason') }}</th></tr></thead>
            <tbody>
              <tr v-for="ex in store.report.exclusions" :key="ex.pattern">
                <td class="mono small">{{ ex.pattern }}</td>
                <td class="small">{{ txt(ex.reason) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <template v-else>
        <div class="card-head">
          <p class="small muted">{{ hasFiles ? t('classify.filesHint') : hasProjects ? t('classify.projectsHint') : t('classify.blockedHint') }}</p>
          <div class="actions">
            <template v-if="hasProjects">
              <label class="small muted" for="min-idle">{{ t('classify.minIdleLabel') }}</label>
              <select id="min-idle" class="select" data-test="min-idle" :value="settings.minIdleDays" @change="onMinIdle">
                <option v-for="d in MIN_IDLE_OPTIONS" :key="d" :value="d">{{ t('classify.minIdle', { n: d }) }}</option>
              </select>
            </template>
            <button
              v-if="store.activeTab === 'D'"
              type="button"
              class="btn"
              data-test="find-duplicates"
              :disabled="store.duplicatesStatus === 'running'"
              :title="t('classify.duplicatesHint')"
              @click="findDuplicates"
            >
              <span v-if="store.duplicatesStatus === 'running'" class="spin-ring" aria-hidden="true" />
              {{ store.duplicatesStatus === 'running' ? t('classify.findingDuplicates') : t('classify.findDuplicates') }}
            </button>
            <button
              v-if="store.activeTab === 'D'"
              type="button"
              class="btn"
              data-test="find-tidy"
              :disabled="store.tidyStatus === 'running'"
              :title="t('classify.tidyHint')"
              @click="findTidy"
            >
              <span v-if="store.tidyStatus === 'running'" class="spin-ring" aria-hidden="true" />
              {{ store.tidyStatus === 'running' ? t('classify.findingTidy') : t('classify.findTidy') }}
            </button>
            <button type="button" class="btn" data-test="toggle-tier" @click="store.toggleTier(store.activeTab)">{{ t('classify.toggleTier') }}</button>
          </div>
        </div>
        <p v-if="store.activeTab === 'D' && store.tidy" class="small muted" data-test="tidy-summary">
          {{ store.tidy.emptyFolders + store.tidy.brokenShortcuts === 0 ? t('classify.tidyNone') : t('classify.tidySummary', { empty: store.tidy.emptyFolders, links: store.tidy.brokenShortcuts }) }}
        </p>
        <p v-if="store.activeTab === 'D' && store.duplicates" class="small muted" data-test="duplicates-summary">
          {{
            t('classify.duplicatesSummary', {
              files: store.duplicates.stats.files,
              size: store.duplicates.stats.sameSize,
              partial: store.duplicates.stats.samePartial,
              full: store.duplicates.stats.sameFull,
              confirmed: store.duplicates.stats.confirmed,
              groups: store.duplicates.groups.length,
            })
          }}
        </p>
        <!-- Requisito colado no que ele libera: fechar o programa devolve os itens à tabela. -->
        <div v-for="g in inUse" :key="g.process" class="note warn-note" role="status" data-test="in-use">
          <AppIcon name="warn" :size="15" />
          <span style="flex: 1">{{ t('classify.inUse', { app: g.process, items: t(g.count === 1 ? 'common.item' : 'common.items', { n: g.count }), size: gb(g.bytes) }) }}</span>
          <button type="button" class="btn" data-test="recheck-in-use" :disabled="store.status === 'running'" @click="reload">{{ t('classify.recheck') }}</button>
        </div>
        <p v-if="store.visible.length === 0" class="muted" data-test="tier-empty">{{ t('classify.emptyTier') }}</p>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">{{ t('classify.select') }}</span></th>
                <SortHeader :label="t('classify.item')" sort-key="label" :state="sort" first="asc" data-test="sort-label" @sort="onSort" />
                <SortHeader :label="t('classify.size')" sort-key="size" :state="sort" first="desc" numeric data-test="sort-size" @sort="onSort" />
                <th scope="col">{{ t('classify.risk') }}</th>
                <th scope="col">{{ t('classify.note2') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in sortedVisible" :key="c.id" :class="{ blocked: c.blocked }" data-test="row">
                <td>
                  <input
                    :id="`c-${c.id}`"
                    type="checkbox"
                    :checked="!c.blocked && store.selected.includes(c.id)"
                    :disabled="!!c.blocked"
                    @change="store.toggle(c.id)"
                  />
                </td>
                <td>
                  <label :for="`c-${c.id}`">{{ txt(c.label) }}</label>
                  <span v-if="c.origin === 'trash'" class="field" style="margin-top: 6px">
                    <select class="select" data-test="trash-age" :aria-label="t('classify.trashAge')" :value="settings.trashMinAgeDays" @change="onTrashAge">
                      <option v-for="d in TRASH_AGE_OPTIONS.filter((x) => x > 0)" :key="d" :value="d">{{ t('classify.trashOlder', { n: d }) }}</option>
                    </select>
                  </span>
                  <span v-else class="path">{{ c.target }}</span>
                </td>
                <td class="num">{{ num(c.sizeBytes) }}</td>
                <td class="small">{{ t(`risk.${c.risk}`) }}</td>
                <td>
                  <span v-if="c.origin === 'trash'" class="pill warn" style="margin-right: 6px">{{ t('classify.permanent') }}</span>
                  <span v-if="c.blocked" class="pill warn"><span class="dot" />{{ t('classify.blocked', { reason: t(`block.${c.blocked.code}`, { value: c.blocked.value }) }) }}</span>
                  <span v-else class="small muted">{{ txt(c.note) }}</span>
                  <span v-if="c.origin !== 'rule' && c.origin !== 'trash'" class="small muted" style="display: block" data-test="idle">{{ idleText(c) }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <details v-if="store.report.skipped.length" data-test="skipped">
        <summary>{{ t('classify.skipped', { n: store.report.skipped.length }) }}</summary>
        <ul class="checklist small">
          <li v-for="s in store.report.skipped" :key="s.id"><span class="mono">{{ s.id }}</span><span class="muted">{{ skipText(s) }}</span></li>
        </ul>
      </details>
    </section>

    <aside style="display: flex; flex-direction: column; gap: 16px">
      <section class="card" :aria-label="t('classify.selection')">
        <div class="card-head" style="align-items: center">
          <h2>{{ t('classify.selection') }}</h2>
          <select class="select" data-test="preset" :aria-label="t('classify.preset')" :value="preset" @change="onPreset">
            <option v-for="p in BUILT_IN_PRESETS" :key="p" :value="p">{{ t(`classify.presets.${p}`) }}</option>
            <option v-for="(p, i) in settings.selectionPresets" :key="p.name" :value="`saved:${i}`">{{ p.name }}</option>
            <option value="custom" disabled>{{ t('classify.presets.custom') }}</option>
          </select>
        </div>
        <p class="small muted" style="margin: 0" data-test="preset-hint">{{ t(`classify.presetHint.${preset.startsWith('saved:') ? 'saved' : preset}`) }}</p>
        <div v-for="total in store.totals" :key="total.tier" class="kv">
          <TierBadge :tier="total.tier" />
          <span class="small"><span class="muted">{{ t(total.count === 1 ? 'common.item' : 'common.items', { n: total.count }) }}</span> · <span class="num">{{ gb(total.bytes) }}</span></span>
        </div>
        <div class="divider" />
        <div class="kv" style="font-weight: 600" data-test="total">
          <span>{{ t('classify.total') }}</span><span class="num" style="font-size: 18px">{{ gb(store.total.bytes) }}</span>
        </div>
        <span class="small muted">{{ t('classify.selected', { n: store.total.count }) }}</span>
        <div class="divider" />
        <!-- Salvar fica colado na seleção que ele guarda. -->
        <form class="field" style="flex-wrap: wrap" data-test="preset-save" @submit.prevent="savePreset">
          <input v-model="presetName" class="select" style="flex: 1 1 120px; min-width: 0" maxlength="40" :placeholder="t('classify.presetName')" :aria-label="t('classify.presetName')" />
          <button type="submit" class="btn" :disabled="!presetName.trim()">{{ t('classify.presetSave') }}</button>
        </form>
        <button v-if="activeSaved" type="button" class="btn" data-test="preset-remove" @click="settings.removePreset(activeSaved.name)">{{ t('classify.presetRemove', { name: activeSaved.name }) }}</button>
      </section>
    </aside>
  </div>
</template>
