<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useHistoryStore } from '../../application/stores/history'
import { forecastFull, FORECAST_MIN_SCANS, FORECAST_MIN_SPAN_DAYS } from '../../domain/forecast'
import { DETAIL_LIMIT, DIFF_LIMIT, HISTORY_LIMIT, largestEntries } from '../../domain/history'
import { sortRows, type SortState, type SortValue } from '../../domain/sort'
import { HISTORY_PAGE_SIZE, paginate } from '../../domain/paginate'
import BarList from '../components/BarList.vue'
import DiffList from '../components/DiffList.vue'
import KpiCard from '../components/KpiCard.vue'
import SortHeader from '../components/SortHeader.vue'
import UsageChart from '../components/UsageChart.vue'
import { useI18n } from '../i18n'

const history = useHistoryStore()
const { t, gb, signedGb, count, duration, date, locale } = useI18n()
const confirming = ref(false)

onMounted(() => history.load())

const snapshots = computed(() => history.snapshots)
const first = computed(() => snapshots.value[0] ?? null)
const latest = computed(() => history.latest)
const previous = computed(() => history.previous)
/** Tabela: mais recente primeiro, com a variação em relação à varredura anterior. */
const rows = computed(() =>
  snapshots.value.map((s, i) => ({ s, delta: i > 0 ? s.usedBytes - snapshots.value[i - 1]!.usedBytes : null })).reverse(),
)
// Ordenação da tabela: estado local à view; sem estado, vale a ordem de `rows` (mais recente primeiro).
const sort = ref<SortState<string> | null>(null)
type HistoryRow = (typeof rows)['value'][number]
function sortValue(row: HistoryRow, key: string): SortValue {
  switch (key) {
    case 'at':
      return Date.parse(row.s.at)
    case 'used':
      return row.s.usedBytes
    case 'free':
      return row.s.freeBytes
    case 'delta':
      return row.delta
    case 'files':
      return row.s.files
    default:
      return row.s.elapsedMs
  }
}
const sortedRows = computed(() => sortRows(rows.value, sort.value, sortValue, locale.value))
function onSort(next: SortState<string> | null) {
  sort.value = next
  page.value = 1
}
/** Página pedida pelo usuário; a tela sempre lê `paged.page` (já limitada a [1, pages]). Ordena a lista inteira e depois corta a página. */
const page = ref(1)
const paged = computed(() => paginate(sortedRows.value, page.value, HISTORY_PAGE_SIZE))
const points = computed(() => snapshots.value.map((s) => ({ id: s.id, at: s.at, usedBytes: s.usedBytes })))
/** Disco cheio no ritmo das varreduras recentes do mesmo volume (nunca uma data exata). */
const forecast = computed(() => forecastFull(snapshots.value))
const forecastValue = computed(() => {
  const f = forecast.value
  if (f.kind === 'days') return t('history.forecastDays', { n: count(f.days) })
  return t(`history.forecast_${f.kind}`)
})
const forecastHint = computed(() => {
  const f = forecast.value
  if (f.kind === 'insufficient') return t('history.forecastNeeds', { min: FORECAST_MIN_SCANS, days: FORECAST_MIN_SPAN_DAYS })
  return t('history.forecastPace', { size: signedGb(f.perWeekBytes), n: f.scans })
})
const highlight = computed(() => [history.from?.id, history.to?.id].filter((id): id is string => !!id))

/** Só é lido dentro do bloco com histórico: há ao menos uma varredura. */
const detail = computed(() => history.detail!)
const detailPrevious = computed(() => history.detailPrevious)
const detailRoots = computed(() => largestEntries(detail.value.roots))
const detailProfile = computed(() => largestEntries(detail.value.profile))
const detailCard = ref<HTMLElement | null>(null)
const compareCard = ref<HTMLElement | null>(null)
// Rolagem suave (ou não, com movimento reduzido) vem do CSS (`scroll-behavior`).
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'start' })

function inspect(id: string, scroll = false) {
  history.inspect(id)
  if (scroll) reveal(detailCard.value)
}

function compareWithPrevious() {
  history.compareDetailWithPrevious()
  reveal(compareCard.value)
}

function pick(side: 'from' | 'to', event: Event) {
  const id = (event.target as HTMLSelectElement).value
  if (side === 'from') history.select(id, history.to?.id ?? id)
  else history.select(history.from?.id ?? id, id)
}

function clearAll() {
  history.clear()
  confirming.value = false
  page.value = 1
}

function prevPage() {
  page.value = paged.value.page - 1
}

function nextPage() {
  page.value = paged.value.page + 1
}

function removeScan(id: string) {
  history.remove(id)
  // PAG-RN04: excluir a última linha da última página leva à página anterior existente.
  page.value = paged.value.page
}
</script>

<template>
  <header class="page-head">
    <div class="titles">
      <span class="label-caps">{{ t('history.eyebrow') }}</span>
      <h1>{{ t('history.title') }}</h1>
    </div>
    <div class="actions">
      <span class="small muted">{{ t('history.stored', { n: HISTORY_LIMIT }) }}</span>
      <button v-if="snapshots.length" type="button" class="btn" data-test="clear-history" @click="confirming = true">{{ t('history.clear') }}</button>
    </div>
  </header>

  <div v-if="history.saveFailed" class="note warn-note" role="alert" data-test="history-save-failed">
    <span>{{ t('history.saveFailed') }}</span>
  </div>

  <Transition name="fade">
    <div v-if="confirming" class="inset" data-test="clear-confirm" style="flex-wrap: wrap">
      <span>{{ t('history.clearConfirm', { n: snapshots.length }) }}</span>
      <div class="actions">
        <button type="button" class="btn" data-test="clear-cancel" @click="confirming = false">{{ t('history.clearCancel') }}</button>
        <button type="button" class="btn btn-primary btn-danger" data-test="clear-ok" @click="clearAll">{{ t('history.clearOk') }}</button>
      </div>
    </div>
  </Transition>

  <div v-if="!latest" class="card empty" data-test="history-empty">
    <h2>{{ t('history.emptyTitle') }}</h2>
    <p class="muted">{{ t('history.emptyBody') }}</p>
    <RouterLink class="btn btn-primary" to="/">{{ t('history.toSurvey') }}</RouterLink>
  </div>

  <template v-else>
    <section class="kpis" aria-label="KPIs">
      <KpiCard :label="t('history.count')" :value="count(snapshots.length)" :hint="t('history.since', { date: date(first!.at, false) })" data-test="kpi-count" />
      <KpiCard :label="t('history.lastUsed')" :value="gb(latest.usedBytes)" :hint="t('history.lastUsedHint', { total: gb(latest.totalBytes), date: date(latest.at, false) })" />
      <KpiCard
        :label="t('history.sincePrevious')"
        :value="previous ? signedGb(latest.usedBytes - previous.usedBytes) : '—'"
        :hint="previous ? t('history.range', { from: date(previous.at, false), to: date(latest.at, false) }) : t('history.onlyOne')"
        data-test="kpi-previous"
      />
      <KpiCard
        :label="t('history.period')"
        :value="previous ? signedGb(latest.usedBytes - first!.usedBytes) : '—'"
        :hint="previous ? t('history.range', { from: date(first!.at, false), to: date(latest.at, false) }) : ''"
        data-test="kpi-period"
      />
      <KpiCard :label="t('history.forecastLabel', { root: latest.volumeRoot })" :value="forecastValue" :hint="forecastHint" data-test="kpi-forecast" />
    </section>

    <section class="card">
      <div class="card-head">
        <h2>{{ t('history.chartTitle', { root: latest.volumeRoot }) }}</h2>
        <span class="small muted">{{ t('history.chartHint') }}</span>
      </div>
      <UsageChart :points="points" :capacity-bytes="latest.totalBytes" :highlight="highlight" :selected="detail.id" @pick="inspect" />
    </section>

    <section ref="detailCard" class="card" data-test="detail" aria-labelledby="detail-title">
      <div class="card-head">
        <h2 id="detail-title">{{ t('history.detailTitle') }}</h2>
        <div class="compare-pick">
          <label class="sr-only" for="detail-pick">{{ t('history.detailPick') }}</label>
          <select id="detail-pick" class="select" data-test="detail-pick" :value="detail.id" @change="inspect(($event.target as HTMLSelectElement).value)">
            <option v-for="s in snapshots" :key="s.id" :value="s.id">{{ date(s.at) }}</option>
          </select>
          <button v-if="detailPrevious" type="button" class="btn" data-test="detail-compare" @click="compareWithPrevious">{{ t('history.detailCompare') }}</button>
        </div>
      </div>
      <div class="inset" style="flex-wrap: wrap; gap: 24px; justify-content: flex-start" data-test="detail-summary">
        <div class="cmp-stat"><span class="small muted">{{ t('history.used') }}</span><span class="num">{{ gb(detail.usedBytes) }}</span></div>
        <div class="cmp-stat"><span class="small muted">{{ t('history.free') }}</span><span class="num">{{ gb(detail.freeBytes) }}</span></div>
        <div class="cmp-stat"><span class="small muted">{{ t('history.detailTotal') }}</span><span class="num">{{ gb(detail.totalBytes) }}</span></div>
        <div class="cmp-stat"><span class="small muted">{{ t('history.detailVsPrevious') }}</span><span class="num">{{ detailPrevious ? signedGb(detail.usedBytes - detailPrevious.usedBytes) : t('history.detailFirst') }}</span></div>
        <div class="cmp-stat"><span class="small muted">{{ t('history.files') }}</span><span class="num">{{ count(detail.files) }}</span></div>
        <div class="cmp-stat"><span class="small muted">{{ t('history.detailUnreadable') }}</span><span class="num">{{ count(detail.unreadable) }}</span></div>
        <div class="cmp-stat"><span class="small muted">{{ t('history.durationCol') }}</span><span class="num">{{ duration(detail.elapsedMs) }}</span></div>
        <div class="cmp-stat"><span class="small muted">{{ t('history.depth') }}</span><span class="num">{{ t(detail.depth === 1 ? 'survey.depth1' : 'survey.depth2') }}</span></div>
      </div>
      <div class="legend"><span>{{ t('history.detailLegend', { n: DETAIL_LIMIT }) }}</span></div>
      <div class="grid-2">
        <div class="diff-col" data-test="detail-roots">
          <h3 class="label-caps">{{ t('history.roots') }} <span class="mono">{{ detail.volumeRoot }}</span></h3>
          <BarList :items="detailRoots" />
        </div>
        <div class="diff-col" data-test="detail-profile">
          <h3 class="label-caps">{{ t('history.profile') }} <span v-if="detail.profilePath" class="mono">{{ detail.profilePath }}</span></h3>
          <BarList v-if="detailProfile.length" :items="detailProfile" />
          <p v-else class="small muted" data-test="detail-no-profile">{{ t('history.detailNoProfile') }}</p>
        </div>
      </div>
    </section>

    <section ref="compareCard" class="card" data-test="compare">
      <div class="card-head">
        <h2>{{ t('history.compareTitle') }}</h2>
        <div v-if="snapshots.length > 1" class="compare-pick">
          <label class="small muted" for="cmp-from">{{ t('history.from') }}</label>
          <select id="cmp-from" class="select" data-test="cmp-from" :value="history.from?.id" @change="pick('from', $event)">
            <option v-for="s in snapshots" :key="s.id" :value="s.id">{{ date(s.at) }}</option>
          </select>
          <label class="small muted" for="cmp-to">{{ t('history.to') }}</label>
          <select id="cmp-to" class="select" data-test="cmp-to" :value="history.to?.id" @change="pick('to', $event)">
            <option v-for="s in snapshots" :key="s.id" :value="s.id">{{ date(s.at) }}</option>
          </select>
        </div>
      </div>

      <p v-if="snapshots.length < 2" class="muted" data-test="need-two">{{ t('history.needTwo') }}</p>
      <p v-else-if="!history.comparison" class="muted" data-test="same-scan">{{ t('history.sameScan') }}</p>
      <template v-else>
        <div class="inset" style="flex-wrap: wrap; gap: 24px; justify-content: flex-start" data-test="cmp-summary">
          <div class="cmp-stat"><span class="small muted">{{ t('history.used') }}</span><span class="num">{{ signedGb(history.comparison.usedDelta) }}</span></div>
          <div class="cmp-stat"><span class="small muted">{{ t('history.free') }}</span><span class="num">{{ signedGb(history.comparison.freeDelta) }}</span></div>
          <div class="cmp-stat"><span class="small muted">{{ t('history.files') }}</span><span class="num">{{ (history.comparison.filesDelta < 0 ? '-' : '+') + count(Math.abs(history.comparison.filesDelta)) }}</span></div>
          <div class="cmp-stat"><span class="small muted">{{ t('history.interval') }}</span><span class="num">{{ t('history.days', { n: history.comparison.days }) }}</span></div>
        </div>
        <div v-if="history.comparison.profile === null" class="note warn-note" role="note" data-test="profile-differs">
          <span>{{ t('history.profileDiffers') }}</span>
        </div>
        <div class="legend">
          <span><span class="key" style="background: var(--grow)" />{{ t('history.grew') }}</span>
          <span><span class="key" style="background: var(--shrink)" />{{ t('history.shrank') }}</span>
          <span>{{ t('history.order', { n: DIFF_LIMIT }) }}</span>
        </div>
        <div class="grid-2">
          <div class="diff-col" data-test="diff-roots">
            <h3 class="label-caps">{{ t('history.roots') }}</h3>
            <DiffList :items="history.comparison.roots" />
          </div>
          <div v-if="history.comparison.profile" class="diff-col" data-test="diff-profile">
            <h3 class="label-caps">{{ t('history.profile') }}</h3>
            <DiffList :items="history.comparison.profile" />
          </div>
        </div>
      </template>
    </section>

    <section class="card">
      <h2>{{ t('history.listTitle') }}</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <SortHeader :label="t('history.date')" sort-key="at" :state="sort" first="desc" data-test="sort-at" @sort="onSort" />
              <th scope="col">{{ t('history.depth') }}</th>
              <SortHeader :label="t('history.usedCol')" sort-key="used" :state="sort" first="desc" numeric data-test="sort-used" @sort="onSort" />
              <SortHeader :label="t('history.freeCol')" sort-key="free" :state="sort" first="desc" numeric data-test="sort-free" @sort="onSort" />
              <SortHeader :label="t('history.deltaCol')" sort-key="delta" :state="sort" first="desc" numeric data-test="sort-delta" @sort="onSort" />
              <SortHeader :label="t('history.filesCol')" sort-key="files" :state="sort" first="desc" numeric data-test="sort-files" @sort="onSort" />
              <SortHeader :label="t('history.durationCol')" sort-key="elapsed" :state="sort" first="desc" numeric data-test="sort-duration" @sort="onSort" />
              <th scope="col"><span class="sr-only">{{ t('history.actions') }}</span></th>
            </tr>
          </thead>
          <TransitionGroup tag="tbody" name="list">
            <tr v-for="row in paged.items" :key="row.s.id" :class="{ current: row.s.id === detail.id }" data-test="history-row">
              <td class="date">
                {{ date(row.s.at) }}
                <span v-if="row.s.id === detail.id" class="tag">{{ t('history.tagDetail') }}</span>
                <span v-if="history.comparison && row.s.id === history.from?.id" class="tag">{{ t('history.tagFrom') }}</span>
                <span v-if="history.comparison && row.s.id === history.to?.id" class="tag">{{ t('history.tagTo') }}</span>
              </td>
              <td class="small">{{ t(row.s.depth === 1 ? 'survey.depth1' : 'survey.depth2') }}</td>
              <td class="num">{{ gb(row.s.usedBytes).replace(' GB', '') }}</td>
              <td class="num">{{ gb(row.s.freeBytes).replace(' GB', '') }}</td>
              <td class="num">{{ row.delta === null ? '—' : signedGb(row.delta).replace(' GB', '') }}</td>
              <td class="num">{{ count(row.s.files) }}</td>
              <td class="num muted">{{ duration(row.s.elapsedMs) }}</td>
              <td class="row-actions">
                <button type="button" class="btn" data-test="view-scan" :aria-label="t('history.viewLabel', { date: date(row.s.at) })" @click="inspect(row.s.id, true)">
                  {{ t('history.view') }}
                </button>
                <button type="button" class="btn" data-test="remove-scan" :aria-label="t('history.removeLabel', { date: date(row.s.at) })" @click="removeScan(row.s.id)">
                  {{ t('history.remove') }}
                </button>
              </td>
            </tr>
          </TransitionGroup>
        </table>
      </div>
      <nav v-if="paged.pages > 1" class="pager" :aria-label="t('history.pager')" data-test="history-pager">
        <span class="small muted" data-test="history-range">{{ t('history.pageRange', { from: paged.from, to: paged.to, total: paged.total }) }}</span>
        <div class="pager-ctrl">
          <button type="button" class="btn" data-test="history-prev" :disabled="paged.page === 1" @click="prevPage">{{ t('history.prev') }}</button>
          <span class="small muted page-label" aria-live="polite" data-test="history-page">{{ t('history.pageOf', { k: paged.page, n: paged.pages }) }}</span>
          <button type="button" class="btn" data-test="history-next" :disabled="paged.page === paged.pages" @click="nextPage">{{ t('history.next') }}</button>
        </div>
      </nav>
    </section>
  </template>
</template>
