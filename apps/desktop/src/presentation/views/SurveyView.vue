<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useHistoryStore } from '../../application/stores/history'
import { useSettingsStore } from '../../application/stores/settings'
import { useSurveyStore } from '../../application/stores/survey'
import { useSystemStore } from '../../application/stores/system'
import type { Health, UsageEntryDto } from '../../domain/models'
import { clock, currentRate, pushSample, rates, sparkPath, type ProgressSample } from '../../domain/progress'
import { useExportStore } from '../../application/stores/export'
import { barWidth } from '../../domain/format'
import { exportRows, searchFiles, toCsv, toJson, type ExportContent } from '../../domain/surveyData'
import { spaceCommand, spaceTotal } from '../../domain/systemSpace'
import type { SpaceItemDto } from '../../domain/models'
import AppIcon from '../components/AppIcon.vue'
import BarList from '../components/BarList.vue'
import KpiCard from '../components/KpiCard.vue'
import TreeMap from '../components/TreeMap.vue'
import { useI18n } from '../i18n'
import SortHeader from '../components/SortHeader.vue'
import { sortRows, type SortState } from '../../domain/sort'

const system = useSystemStore()
const survey = useSurveyStore()
const settings = useSettingsStore()
const history = useHistoryStore()
const { t, err, gb, num, pct, count, duration, signedGb, date, locale } = useI18n()
const depth = ref<1 | 2>(settings.defaultDepth)

const TONE: Record<Health, string> = { healthy: 'ok', warning: 'warn', critical: 'err' }

/** Volume em exibição: o do sistema, ou outro varrido nesta sessão (só análise). */
const viewRoot = ref<string | null>(null)
const systemRoot = computed(() => system.info?.volumeRoot ?? '')
/** Ajuda da profundidade: a raiz que a varredura usa; sem raiz conhecida, a forma genérica do texto. */
const depthHint = computed(() => {
  const where = systemRoot.value ? t('survey.depthWhere', { root: systemRoot.value }) : t('survey.depthRootFallback')
  const line = t(depth.value === 1 ? 'survey.depthHint1' : 'survey.depthHint2', { where })
  return `${line} ${t('survey.depthHintProfile')}`
})
const scannedRoots = computed(() => Object.keys(survey.reports))
const report = computed(() => (viewRoot.value && survey.reports[viewRoot.value]) || survey.report)
const analysisOnly = computed(() => !!viewRoot.value && viewRoot.value !== systemRoot.value && !!survey.reports[viewRoot.value])
/** Volumes a varrer: o do sistema sempre (é o que a classificação usa). */
const extraRoots = ref<string[]>([])
const otherVolumes = computed(() => (survey.volumes ?? []).filter((v) => v.root.toLowerCase() !== systemRoot.value.toLowerCase()))
const slug = (root: string) => root.replace(/[^A-Za-z0-9]/g, '')
function toggleVolume(root: string) {
  extraRoots.value = extraRoots.value.includes(root) ? extraRoots.value.filter((r) => r !== root) : [...extraRoots.value, root]
}
onMounted(() => {
  if (survey.volumes === null) void survey.loadVolumes()
})
/** Varredura anterior a esta no histórico (para o KPI "Usado"). */
const previous = computed(() => (survey.historyId ? history.previousOf(survey.historyId) : null))
const bars = (list: UsageEntryDto[]) => list.slice(0, 10).map((e) => ({ name: e.name, bytes: e.logicalBytes }))
// Computadas: o filho recebe a mesma referência enquanto o relatório não muda.
const rootBars = computed(() => bars(report.value?.roots ?? []))
const profileBars = computed(() => bars(report.value?.profile ?? []))

// Enquanto varre: amostra o contador a cada meio segundo para tempo e ritmo.
const SAMPLE_MS = 500
const samples = ref<ProgressSample[]>([])
const startedAt = ref(0)
const now = ref(0)
let timer: ReturnType<typeof setInterval> | undefined

function sample() {
  now.value = Date.now()
  samples.value = pushSample(samples.value, { at: now.value, files: survey.progress.files })
}

function stopSampling() {
  clearInterval(timer)
  timer = undefined
}

watch(
  () => survey.status === 'running',
  (running) => {
    stopSampling()
    if (!running) return
    startedAt.value = Date.now()
    samples.value = []
    sample()
    timer = setInterval(sample, SAMPLE_MS)
  },
  { immediate: true },
)
onBeforeUnmount(stopSampling)

const elapsed = computed(() => clock(now.value - startedAt.value))
const rate = computed(() => Math.round(currentRate(samples.value)))
const spark = computed(() => sparkPath(rates(samples.value), 400, 44))

/** Mapa, espaço por tipo ou busca: o mesmo cartão, sem varrer de novo. */
const VIEWS = ['map', 'types', 'search'] as const
const view = ref<(typeof VIEWS)[number]>('map')
const maxType = computed(() => Math.max(0, ...(report.value?.types ?? []).map((x) => x.bytes)))
const PAGE = 10
const query = ref('')
const minGb = ref(0)
const minAge = ref(0)
const shown = ref(PAGE)
const found = computed(() =>
  searchFiles(report.value?.topFiles ?? [], { query: query.value, minBytes: minGb.value * 1024 ** 3, minAgeDays: minAge.value }, Math.floor(Date.now() / 1000)),
)
watch([query, minGb, minAge], () => (shown.value = PAGE))
// Ordenação separada para a busca e para a nuvem. A busca ordena a lista inteira antes do "Mostrar mais".
const fileSort = ref<SortState<string> | null>(null)
const cloudSort = ref<SortState<string> | null>(null)
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? ''
const sortedFound = computed(() =>
  sortRows(found.value, fileSort.value, (f, key) => (key === 'name' ? fileName(f.path) : key === 'bytes' ? f.bytes : f.modified), locale.value),
)
const sortedCloud = computed(() =>
  sortRows(
    report.value?.cloud ?? [],
    cloudSort.value,
    (c, key) => (key === 'name' ? c.name : key === 'logicalBytes' ? c.logicalBytes : key === 'allocatedBytes' ? c.allocatedBytes : c.placeholderBytes),
    locale.value,
  ),
)

/** Exportar a varredura: CSV (Excel pt-BR) ou JSON, gravado pelo "Salvar como". */
const exporter = useExportStore()
const CONTENTS: ExportContent[] = ['level1', 'level2', 'files']
const exportOpen = ref(false)
const exportFormat = ref<'csv' | 'json'>('csv')
const exportContent = ref<ExportContent>('level2')
const rowsFor = (c: ExportContent) => (report.value ? exportRows(report.value, c, system.info?.volumeRoot ?? '') : [])
function openExport() {
  exporter.reset()
  exportOpen.value = true
}
async function saveExport() {
  const rows = rowsFor(exportContent.value)
  const root = system.info?.volumeRoot ?? ''
  const day = new Date().toISOString().slice(0, 10)
  const name = `varredura-${root.replace(/[^A-Za-z0-9]/g, '') || 'volume'}-${day}.${exportFormat.value}`
  const content =
    exportFormat.value === 'csv'
      ? toCsv(rows, [t('survey.export.header.path'), t('survey.export.header.bytes'), t('survey.export.header.modified')])
      : toJson(rows, { volume: root, scannedAt: new Date().toISOString() })
  await exporter.saveText(exportFormat.value, content, name)
}

/** Espaço que o app não limpa: consulta o sistema na primeira abertura. */
const spaceOpen = ref(false)
const spaceRow = ref<Record<number, boolean>>({})
const spaceCopied = ref('')
function toggleSpace() {
  spaceOpen.value = !spaceOpen.value
  if (spaceOpen.value && !survey.systemSpace) void survey.loadSystemSpace()
}
async function copySpace(item: SpaceItemDto) {
  try {
    await navigator.clipboard.writeText(spaceCommand(item) ?? '')
    spaceCopied.value = t('common.copied')
  } catch (e) {
    spaceCopied.value = t('common.copyFailed', { detail: e instanceof Error ? e.message : String(e) })
  }
}

function start() {
  if (!system.info) return
  viewRoot.value = null
  const roots = [system.info.volumeRoot, ...otherVolumes.value.map((v) => v.root).filter((r) => extraRoots.value.includes(r))]
  void survey.runVolumes(roots, system.info.volumeRoot, system.info.profile, depth.value)
}
</script>

<template>
  <header class="page-head">
    <div class="titles">
      <span class="label-caps">{{ t('survey.eyebrow') }}</span>
      <h1>{{ t('survey.title') }}</h1>
    </div>
    <div class="actions">
      <div class="depth-field">
        <label class="field muted" for="depth">{{ t('survey.depth') }}
          <select id="depth" v-model.number="depth" class="select" data-test="depth" aria-describedby="depth-hint">
            <option :value="2">{{ t('survey.depth2Option') }}</option>
            <option :value="1">{{ t('survey.depth1Option') }}</option>
          </select>
        </label>
        <p id="depth-hint" class="depth-hint small muted" data-test="depth-hint">{{ depthHint }}</p>
      </div>
      <button v-if="report" type="button" class="btn" data-test="export-survey" :disabled="survey.status === 'running'" @click="openExport">
        <AppIcon name="download" :size="15" />{{ t('survey.export.open') }}
      </button>
      <button
        type="button"
        class="btn"
        :class="{ 'btn-primary': !report }"
        data-test="start-survey"
        :disabled="!system.info || survey.status === 'running'"
        @click="start"
      >
        {{ report ? t('survey.again') : t('survey.start') }}
      </button>
      <RouterLink v-if="report" class="btn btn-primary" to="/classificacao" data-test="to-classify">{{ t('survey.toClassify') }}</RouterLink>
    </div>
  </header>

  <!-- Sem total conhecido: barra indeterminada, contadores vivos, tempo e ritmo derivados. -->
  <section v-if="survey.status === 'running'" class="card scan" role="status" aria-live="polite" data-test="survey-progress">
    <div class="scan-head">
      <span class="scan-disk" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M3 14h18" />
        </svg>
      </span>
      <div class="scan-title">
        <h2>{{ t('survey.scanning', { root: survey.scanning?.root ?? systemRoot }) }}<template v-if="survey.scanning && survey.scanning.n > 1"> · {{ t('survey.volumeOf', { k: survey.scanning.k, n: survey.scanning.n }) }}</template></h2>
        <span class="small muted">{{ t('survey.readOnly') }}</span>
      </div>
      <span class="pill info live"><span class="dot" />{{ t('survey.live') }}</span>
      <span class="mono small muted" data-test="scan-clock">{{ elapsed }}</span>
    </div>
    <div class="indet" aria-hidden="true" />
    <div class="scan-stats">
      <div class="scan-stat"><span class="small muted">{{ t('survey.filesRead') }}</span><span class="v">{{ count(survey.progress.files) }}</span></div>
      <div class="scan-stat"><span class="small muted">{{ t('survey.logicalRead') }}</span><span class="v">{{ gb(survey.progress.logicalBytes) }}</span></div>
      <div class="scan-stat">
        <span class="small muted">{{ t('survey.rate') }}</span><span class="v" data-test="scan-rate">{{ count(rate) }}</span>
        <span class="small muted">{{ t('survey.perSecond') }}</span>
      </div>
    </div>
    <div class="spark-wrap">
      <span class="small muted">{{ t('survey.rateWindow') }}</span>
      <svg class="spark" viewBox="0 0 400 44" preserveAspectRatio="none" aria-hidden="true">
        <path class="l" :d="spark" />
      </svg>
    </div>
  </section>
  <div v-if="survey.error" class="note warn-note" role="alert" data-test="survey-error">
    <span>{{ t('survey.failed', { error: err(survey.error) }) }}</span>
  </div>
  <!-- Outros volumes ao lado de Varrer: o do sistema sempre entra (é o da classificação). -->
  <div v-if="otherVolumes.length" class="field" style="flex-wrap: wrap" data-test="volumes">
    <span class="small muted">{{ t('survey.alsoScan') }}</span>
    <label v-for="v in otherVolumes" :key="v.root" class="chip-tier" :class="{ on: extraRoots.includes(v.root) }" style="--tc: var(--muted)">
      <input type="checkbox" :data-test="`volume-${slug(v.root)}`" :checked="extraRoots.includes(v.root)" :disabled="survey.status === 'running'" @change="toggleVolume(v.root)" />
      <span class="chip-txt"><strong class="mono">{{ v.root }}</strong><span class="small muted">{{ v.fileSystem }} · {{ t('survey.volumeFree', { free: gb(v.freeBytes) }) }}{{ v.removable ? ` · ${t('survey.removable')}` : '' }}</span></span>
    </label>
  </div>
  <div v-if="scannedRoots.length > 1" class="field" style="flex-wrap: wrap" data-test="volume-view">
    <fieldset class="seg-ctl" :aria-label="t('survey.viewVolume')">
      <label v-for="r in scannedRoots" :key="r"><input class="sr-only" type="radio" name="volume-view" :value="r" :checked="(viewRoot ?? systemRoot) === r" :data-test="`view-volume-${slug(r)}`" @change="viewRoot = r" /><span class="mono">{{ r }}</span></label>
    </fieldset>
    <span v-if="analysisOnly" class="small muted" data-test="analysis-only">{{ t('survey.analysisOnly', { root: systemRoot }) }}</span>
  </div>

  <div v-if="!report && survey.status !== 'running'" class="card empty">
    <h2>{{ t('survey.emptyTitle') }}</h2>
    <p class="muted">{{ t('survey.emptyBody') }}</p>
  </div>

  <template v-if="report">
    <section class="kpis" aria-label="KPIs">
      <KpiCard :label="t('survey.used')" :value="gb(report.volume.usedBytes)" data-test="kpi-used">
        <span class="small muted">
          {{ t('survey.of', { total: gb(report.volume.totalBytes) }) }}<template v-if="previous"> ·
            <RouterLink class="link" to="/historico" data-test="since-last">{{ t('survey.sinceLast', { delta: signedGb(report.volume.usedBytes - previous.usedBytes), date: date(previous.at, false) }) }}</RouterLink>
          </template>
        </span>
      </KpiCard>
      <KpiCard :label="t('survey.free')" :value="gb(report.volume.freeBytes)">
        <span class="pill" :class="TONE[report.volume.health]" data-test="health">
          <span class="dot" />{{ t('survey.freeShare', { health: t(`health.${report.volume.health}`), percent: pct(report.volume.freePercent) }) }}
        </span>
      </KpiCard>
      <KpiCard :label="t('survey.files')" :value="count(report.files)" data-test="scan-stats"
        :hint="t('survey.filesHint', { n: count(report.unreadable), time: duration(report.elapsedMs) })" />
      <KpiCard :label="t('survey.unattributed')" :value="gb(report.unattributedBytes)" :hint="t('survey.unattributedHint')" />
    </section>

    <section class="card">
      <div class="card-head"><h2>{{ t('survey.occupancy', { root: system.info?.volumeRoot ?? '' }) }}</h2><span class="num">{{ pct(report.volume.usedPercent) }}</span></div>
      <div class="meter" role="img" :aria-label="t('survey.occupied', { percent: pct(report.volume.usedPercent) })">
        <span :style="{ width: `${report.volume.usedPercent}%` }" />
      </div>
    </section>

    <div class="grid-2">
      <section class="card" data-test="roots">
        <div class="card-head"><h2>{{ t('survey.roots') }}</h2><span class="small muted">{{ t('survey.logical') }}</span></div>
        <BarList :items="rootBars" />
      </section>
      <section v-if="report.profile.length" class="card" data-test="profile">
        <div class="card-head"><h2>{{ t('survey.profile') }}</h2><span class="small muted mono">{{ system.info?.profile }}</span></div>
        <BarList :items="profileBars" />
      </section>
    </div>

    <section v-if="report.tree" class="card" data-test="volume-map">
      <div class="card-head">
        <h2>{{ t(`survey.explorer.${view}`) }}</h2>
        <fieldset class="seg-ctl" :aria-label="t('survey.explorer.label')" data-test="explorer">
          <label v-for="v in VIEWS" :key="v"><input v-model="view" class="sr-only" type="radio" name="explorer" :value="v" :data-test="`view-${v}`" />{{ t(`survey.explorer.tab.${v}`) }}</label>
        </fieldset>
      </div>
      <template v-if="view === 'map'">
        <span class="small muted">{{ t('survey.mapHint') }}</span>
        <TreeMap :tree="report.tree" />
      </template>
      <div v-else-if="view === 'types'" class="barlist" data-test="types">
        <div v-for="tp in report.types" :key="tp.category" class="stack-sm" data-test="type-row">
          <div class="bar-row">
            <span class="name" style="font-family: inherit">{{ t(`fileType.${tp.category}`) }}</span>
            <div class="track" role="img" :aria-label="`${t(`fileType.${tp.category}`)}: ${gb(tp.bytes)}`"><span :style="{ width: barWidth(tp.bytes, maxType) }" /></div>
            <span class="num">{{ num(tp.bytes) }}</span>
          </div>
          <span class="small muted">
            {{ t('survey.typeFiles', { n: count(tp.files) }) }}<template v-for="e in tp.extensions" :key="e.name"> · <span class="mono">{{ e.name || t('survey.noExtension') }}</span> {{ gb(e.bytes) }}</template>
          </span>
        </div>
      </div>
      <div v-else class="stack-sm" data-test="search">
        <div class="field" style="flex-wrap: wrap">
          <input v-model="query" class="select" style="flex: 2 1 220px; min-width: 0" type="search" data-test="search-query" :placeholder="t('survey.search.placeholder')" :aria-label="t('survey.search.placeholder')" />
          <select v-model.number="minGb" class="select" data-test="search-size" :aria-label="t('survey.search.size')">
            <option :value="0">{{ t('survey.search.anySize') }}</option>
            <option v-for="g in [1, 2, 5]" :key="g" :value="g">{{ t('survey.search.minSize', { n: g }) }}</option>
          </select>
          <select v-model.number="minAge" class="select" data-test="search-age" :aria-label="t('survey.search.age')">
            <option :value="0">{{ t('survey.search.anyAge') }}</option>
            <option v-for="d in [90, 180, 365]" :key="d" :value="d">{{ t('survey.search.minAge', { n: d }) }}</option>
          </select>
        </div>
        <p v-if="!found.length" class="small muted" data-test="search-empty">{{ t('survey.search.empty') }}</p>
        <div v-else class="table-wrap">
          <table>
            <thead><tr>
              <SortHeader :label="t('survey.search.file')" sort-key="name" :state="fileSort" first="asc" data-test="sort-file" @sort="fileSort = $event" />
              <SortHeader label="GB" sort-key="bytes" :state="fileSort" first="desc" numeric data-test="sort-gb" @sort="fileSort = $event" />
              <SortHeader :label="t('survey.search.modified')" sort-key="modified" :state="fileSort" first="desc" numeric data-test="sort-modified" @sort="fileSort = $event" />
            </tr></thead>
            <tbody>
              <tr v-for="f in sortedFound.slice(0, shown)" :key="f.path" data-test="search-row">
                <td>{{ f.path.split(/[\\/]/).pop() }}<span class="path">{{ f.path }}</span></td>
                <td class="num">{{ num(f.bytes) }}</td>
                <td class="small">{{ f.modified === null ? '—' : date(new Date(f.modified * 1000).toISOString(), false) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <button v-if="found.length > shown" type="button" class="fold-btn" style="margin: 0" data-test="search-more" @click="shown += PAGE">{{ t('survey.search.more', { n: Math.min(PAGE, found.length - shown) }) }}</button>
        <span class="small muted">{{ t('survey.search.scope', { n: count(report.topFiles.length) }) }}</span>
      </div>
    </section>

    <section v-if="report.cloud.length" class="card" data-test="cloud">
      <h2>{{ t('survey.cloudTitle') }}</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <SortHeader :label="t('survey.cloudFolder')" sort-key="name" :state="cloudSort" first="asc" data-test="sort-folder" @sort="cloudSort = $event" />
              <SortHeader :label="t('survey.cloudLogical')" sort-key="logicalBytes" :state="cloudSort" first="desc" numeric data-test="sort-logical" @sort="cloudSort = $event" />
              <SortHeader :label="t('survey.cloudReal')" sort-key="allocatedBytes" :state="cloudSort" first="desc" numeric data-test="sort-real" @sort="cloudSort = $event" />
              <SortHeader :label="t('survey.cloudPlaceholder')" sort-key="placeholderBytes" :state="cloudSort" first="desc" numeric data-test="sort-placeholder" @sort="cloudSort = $event" />
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in sortedCloud" :key="c.name">
              <td>{{ c.name }}</td>
              <td class="num">{{ num(c.logicalBytes) }}</td>
              <td class="num" style="font-weight: 600">{{ num(c.allocatedBytes) }}</td>
              <td class="num muted">{{ num(c.placeholderBytes) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="small muted">{{ t('survey.cloudNote') }}</p>
    </section>

    <!-- Só informa: o app nunca executa estes ajustes. Recolhido; consulta o sistema ao abrir. -->
    <section class="grp" :data-open="spaceOpen" style="background: var(--surface)" data-test="system-space">
      <button type="button" class="grp-head" :aria-expanded="spaceOpen" style="padding: 14px 18px" data-test="space-toggle" @click="toggleSpace">
        <AppIcon name="monitor" :size="16" />
        <span class="gi-name" style="flex: 1"><strong>{{ t('space.title') }}</strong><span class="small muted">{{ t('space.hint') }}</span></span>
        <span v-if="survey.systemSpace" class="num">{{ gb(spaceTotal(survey.systemSpace)) }}</span>
        <svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div class="grp-body" :inert="!spaceOpen">
        <div>
          <div class="grps" style="padding: 0 12px 12px">
            <p v-if="survey.spaceError" class="small err" role="alert">{{ err(survey.spaceError) }}</p>
            <p v-else-if="survey.systemSpace && !survey.systemSpace.length" class="small muted" data-test="space-empty">{{ t('space.empty') }}</p>
            <div v-for="(s, i) in survey.systemSpace ?? []" :key="s.kind + s.path" class="grp" :data-open="!!spaceRow[i]" data-test="space-row">
              <button type="button" class="grp-head" :aria-expanded="!!spaceRow[i]" @click="spaceRow = { ...spaceRow, [i]: !spaceRow[i] }">
                <span class="gi-name" style="flex: 1"><span>{{ t(`space.kind.${s.kind}`) }}</span><span class="gi-path">{{ s.path || t('space.noPath') }}</span></span>
                <span class="num">{{ s.sizeBytes === null ? t('space.unknownSize') : gb(s.sizeBytes) }}</span>
                <svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
              </button>
              <div class="grp-body" :inert="!spaceRow[i]">
                <div>
                  <div class="stack-sm" style="padding: 0 12px 12px">
                    <span class="small muted">{{ t(`space.how.${s.kind}`) }}</span>
                    <div v-if="spaceCommand(s)" class="field" style="align-items: flex-start">
                      <pre class="code" style="flex: 1; min-width: 0; padding: 8px 10px" data-test="space-command">{{ spaceCommand(s) }}</pre>
                      <button type="button" class="btn" data-test="space-copy" @click="copySpace(s)">{{ t('space.copy') }}</button>
                    </div>
                    <span class="small warn-line"><AppIcon name="warn" :size="13" />{{ t(`space.warn.${s.kind}`) }}</span>
                  </div>
                </div>
              </div>
            </div>
            <span v-if="spaceCopied" class="small ok" role="status">{{ spaceCopied }}</span>
          </div>
        </div>
      </div>
    </section>

    <p class="small muted">{{ t('survey.footer') }}</p>
  </template>
  <Transition name="drawer">
    <div v-if="exportOpen && report" class="drawer-wrap" data-test="export-drawer">
      <div class="drawer-scrim" @click="exportOpen = false" />
      <aside class="drawer" role="dialog" aria-modal="true" :aria-label="t('survey.export.title')">
        <div class="card-head">
          <h2>{{ t('survey.export.title') }}</h2>
          <button type="button" class="btn" data-test="export-close" :aria-label="t('survey.export.close')" @click="exportOpen = false">×</button>
        </div>
        <fieldset class="seg-ctl" :aria-label="t('survey.export.format')">
          <label v-for="f in ['csv', 'json'] as const" :key="f"><input v-model="exportFormat" class="sr-only" type="radio" name="export-format" :value="f" :data-test="`export-${f}`" />{{ f.toUpperCase() }}</label>
        </fieldset>
        <div class="decision">
          <fieldset>
            <legend>{{ t('survey.export.content') }}</legend>
            <label v-for="c in CONTENTS" :key="c" class="option">
              <input v-model="exportContent" type="radio" name="export-content" :value="c" :data-test="`export-${c}`" />
              <span class="gi-name"><strong>{{ t(`survey.export.${c}`) }}</strong><span class="small muted">{{ t('survey.export.rows', { n: count(rowsFor(c).length) }) }}</span></span>
            </label>
          </fieldset>
        </div>
        <p class="small warn-line"><AppIcon name="warn" :size="13" />{{ t('survey.export.privacy') }}</p>
        <button type="button" class="btn btn-primary btn-lg" data-test="export-save" :disabled="exporter.busy || !rowsFor(exportContent).length" @click="saveExport">
          {{ t('survey.export.save', { format: exportFormat.toUpperCase() }) }}
        </button>
        <p v-if="exporter.status === 'saved'" class="small ok" role="status" data-test="export-saved">{{ t('survey.export.saved', { path: exporter.savedPath ?? '' }) }}</p>
        <p v-else-if="exporter.status === 'error' && exporter.error" class="small err" role="alert">{{ err(exporter.error) }}</p>
      </aside>
    </div>
  </Transition>
</template>
