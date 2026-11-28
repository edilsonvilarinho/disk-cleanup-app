<script setup lang="ts">
import { computed, ref } from 'vue'
import { useReleaseNotesStore } from '../../../application/stores/releaseNotes'
import { NOTE_KINDS, type NoteKind } from '../../../domain/releaseNotes'
import { versionKinds, versionSeries, type VersionEntry, type VersionFilter, type VersionSeries } from '../../../domain/versionHistory'
import AppIcon from '../../components/AppIcon.vue'
import { useI18n } from '../../i18n'

// Histórico de versões agrupado por série: a da instalada abre, as outras recolhem;
// numa série com estável, as betas ficam atrás de "N betas desta série".
const notes = useReleaseNotesStore()
const { t, txt, day } = useI18n()

/** Séries visíveis antes de "Mostrar séries anteriores". */
const LIMIT = 3
const FILTERS: VersionFilter[] = ['all', 'stable', 'beta']

const filter = ref<VersionFilter>('all')
const open = ref<Record<string, boolean>>({})
const unfold = ref<Record<string, boolean>>({})
const showAll = ref(false)

const kinds = computed(() => versionKinds(notes.catalog))
const all = computed(() => versionSeries(notes.catalog, notes.installed, 'all'))
/** O estado da série vem do catálogo, não do filtro: 0.4.0 continua "estável" filtrando betas. */
const stableBases = computed(() => new Set(all.value.filter((s) => s.stable).map((s) => s.base)))
const series = computed(() => versionSeries(notes.catalog, notes.installed, filter.value))
const visible = computed(() => (showAll.value ? series.value : series.value.slice(0, LIMIT)))
const anyInstalled = computed(() => series.value.some((s) => s.installed))
const oldest = computed(() => all.value.at(-1)?.betas.at(-1) ?? all.value.at(-1)?.stable)
const showBefore = computed(() => oldest.value && visible.value.length === series.value.length)

const isOpen = (s: VersionSeries, i: number): boolean => open.value[s.base] ?? (s.installed || (!anyInstalled.value && i === 0))
const folded = (s: VersionSeries): boolean =>
  s.stable !== null && s.betas.length > 0 && !unfold.value[s.base] && !s.betas.some((b) => b.installed)
const rows = (s: VersionSeries): VersionEntry[] => [...(s.stable ? [s.stable] : []), ...(folded(s) ? [] : s.betas)]

function toggle(s: VersionSeries, i: number) {
  open.value = { ...open.value, [s.base]: !isOpen(s, i) }
}
function toggleBetas(s: VersionSeries) {
  unfold.value = { ...unfold.value, [s.base]: !unfold.value[s.base] }
}

const plural = (n: number, one: string, many: string) => (n === 1 ? t(one) : t(many, { n }))
const versionsLabel = (n: number) => plural(n, 'releaseNotes.version1', 'releaseNotes.versions')
const range = (s: VersionSeries) => (s.from === s.to ? day(s.to, false) : `${day(s.from, false)} – ${day(s.to, false)}`)
const kindsOf = (e: VersionEntry): { kind: NoteKind; label: string }[] =>
  NOTE_KINDS.filter((k) => e.counts[k] > 0).map((k) => ({
    kind: k,
    label: plural(e.counts[k], `releaseNotes.count.${k}1`, `releaseNotes.count.${k}`),
  }))
const filterCount = (f: VersionFilter) => (f === 'all' ? notes.catalog.length : kinds.value[f])
</script>

<template>
  <section class="card rn-versions" data-test="rn-versions">
    <div class="vh-tools">
      <h2>{{ t('releaseNotes.history') }}</h2>
      <span class="small muted">{{ versionsLabel(notes.catalog.length) }}</span>
      <span class="spacer" />
      <fieldset v-if="kinds.stable && kinds.beta" class="seg-ctl" data-test="vh-filter">
        <legend class="sr-only">{{ t('releaseNotes.filter.label') }}</legend>
        <label v-for="f in FILTERS" :key="f">
          <input v-model="filter" type="radio" class="sr-only" name="vh-filter" :value="f" :data-test="`vh-filter-${f}`" />
          {{ t(`releaseNotes.filter.${f}`) }} <span class="n">{{ filterCount(f) }}</span>
        </label>
      </fieldset>
    </div>

    <div class="series">
      <div
        v-for="(s, i) in visible"
        :key="s.base"
        class="grp"
        :data-open="String(isOpen(s, i))"
        :data-installed="String(s.installed)"
        :data-test="`series-${s.base}`"
      >
        <button type="button" class="grp-head" :aria-expanded="isOpen(s, i)" @click="toggle(s, i)">
          <span class="s-name">{{ s.base }}</span>
          <span v-if="stableBases.has(s.base)" class="pill strong">{{ t('releaseNotes.stable') }}</span>
          <span v-else class="pill beta">{{ t('releaseNotes.inBeta') }}</span>
          <span v-if="s.installed" class="pill ok"><span class="dot" />{{ t('releaseNotes.installed') }}</span>
          <span class="s-meta">{{ versionsLabel(s.count) }} · {{ range(s) }}</span>
          <AppIcon name="chevdown" class="chev" />
        </button>
        <div class="grp-body" :inert="isOpen(s, i) ? undefined : true">
          <div>
            <ul class="vlist">
              <li v-for="e in rows(s)" :key="e.notes.version">
                <button
                  type="button"
                  class="vrow"
                  :class="{ stable: e.stable, installed: e.installed }"
                  :title="t('releaseNotes.seeNotesOf', { version: `v${e.notes.version}` })"
                  :data-test="`rn-see-${e.notes.version}`"
                  @click="notes.open(e.notes.version)"
                >
                  <span class="v-rail" aria-hidden="true"><i /></span>
                  <span class="gi-name">
                    <span class="v-top">
                      <span class="ver-chip mono">v{{ e.notes.version }}</span>
                      <span v-if="e.installed" class="pill ok"><span class="dot" />{{ t('releaseNotes.installed') }}</span>
                      <span class="v-head">{{ txt(e.notes.headline) }}</span>
                    </span>
                    <span class="v-sub">
                      <span>{{ day(e.notes.date) }}</span>
                      <span v-for="k in kindsOf(e)" :key="k.kind" class="kc" :class="`kc-${k.kind}`"><span class="dot" />{{ k.label }}</span>
                    </span>
                  </span>
                  <span class="v-go">{{ t('releaseNotes.notes') }}<AppIcon name="chevron" :size="14" /></span>
                </button>
              </li>
            </ul>
            <button v-if="s.stable && s.betas.length" type="button" class="fold-btn" :data-test="`unfold-${s.base}`" @click="toggleBetas(s)">
              <AppIcon :name="folded(s) ? 'chevdown' : 'chevron'" :size="13" />
              {{ folded(s) ? plural(s.betas.length, 'releaseNotes.betas1', 'releaseNotes.betas') : t('releaseNotes.collapseBetas') }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <p v-if="showBefore" class="vh-before" data-test="vh-before">
      {{ t('releaseNotes.beforeCatalog', { version: `v${oldest!.notes.version}` }) }}
    </p>
    <div v-if="series.length > LIMIT" class="vh-foot">
      <button type="button" class="btn" data-test="vh-more" @click="showAll = !showAll">
        <template v-if="showAll">{{ t('releaseNotes.recentOnly') }}</template>
        <template v-else>{{ t('releaseNotes.earlier') }} <span class="mono muted">+{{ series.length - LIMIT }}</span></template>
      </button>
    </div>
  </section>
</template>
