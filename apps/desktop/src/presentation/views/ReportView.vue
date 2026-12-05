<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { messageOf } from '../../application/gateway'
import { resetCleanupFlow } from '../../application/session'
import { useExportStore } from '../../application/stores/export'
import { useReportStore } from '../../application/stores/report'
import { useSystemStore } from '../../application/stores/system'
import { useUpdateStore } from '../../application/stores/update'
import type { ItemResultDto } from '../../domain/models'
import { reportMarkdown } from '../../domain/report'
import { reportCardFileName, reportCardSvg } from '../../domain/reportCard'
import TierBadge from '../components/TierBadge.vue'
import { useI18n } from '../i18n'
import { useTheme } from '../theme'

const store = useReportStore()
const exporter = useExportStore()
const system = useSystemStore()
const update = useUpdateStore()
const router = useRouter()
const theme = useTheme()
const { t, txt, err, gb, pct, signedGb, locale } = useI18n()
const copyStatus = ref('')
onMounted(() => store.load())

/** Itens que esta limpeza mandou para a Lixeira (o núcleo resolve os caminhos). */
const trashed = computed(() => store.report?.runs.flatMap((r) => r.items.filter((i) => i.trashedBytes > 0)) ?? [])
const picked = ref<string[]>([])
const pickable = (id: string) => store.restored[id]?.status !== 'restored'
const pickedBytes = computed(() => trashed.value.filter((i) => picked.value.includes(i.id)).reduce((s, i) => s + i.trashedBytes, 0))
function togglePick(id: string) {
  picked.value = picked.value.includes(id) ? picked.value.filter((p) => p !== id) : [...picked.value, id]
}
async function restore() {
  await store.restore([...picked.value])
  picked.value = picked.value.filter(pickable)
}
const itemsLabel = (n: number) => (n === 1 ? t('common.item', { n }) : t('common.items', { n }))

function causeText(item: ItemResultDto): string {
  if (!item.cause) return ''
  return t(`cause.${item.cause.code}`, { detail: item.cause.detail ?? '', exitCode: item.cause.exitCode ?? '?' })
}

async function newAnalysis() {
  resetCleanupFlow()
  await router.push('/')
}

function saveImage() {
  const now = new Date()
  const card = reportCardSvg({
    report: store.report!,
    t,
    locale: locale.value,
    generatedAt: now,
    volumeRoot: system.info?.volumeRoot ?? '',
    version: update.version,
    theme: theme.current.value,
  })
  void exporter.savePng({ ...card, fileName: reportCardFileName(t('reportCard.fileName'), now) })
}

async function copy() {
  try {
    await navigator.clipboard.writeText(reportMarkdown(store.report!, t, locale.value))
    copyStatus.value = t('common.copied')
  } catch (e) {
    copyStatus.value = t('common.copyFailed', { detail: messageOf(e) })
  }
}
</script>

<template>
  <header class="page-head">
    <div class="titles">
      <span class="label-caps">{{ t('report.eyebrow') }}</span>
      <h1>{{ t('report.title') }}</h1>
    </div>
    <div v-if="store.report" class="actions">
      <span class="small muted" aria-live="polite" data-test="copy-report-status">{{ copyStatus }}</span>
      <button type="button" class="btn" data-test="copy-report" @click="copy">{{ t('report.copy') }}</button>
      <button type="button" class="btn" data-test="export-pdf" :disabled="exporter.busy" @click="exporter.print()">{{ t('report.exportPdf') }}</button>
      <button type="button" class="btn" data-test="export-image" :disabled="exporter.busy" @click="saveImage">
        {{ exporter.busy ? t('report.exporting') : t('report.exportImage') }}
      </button>
      <button type="button" class="btn btn-primary" data-test="new-analysis" :title="t('report.newAnalysisHint')" @click="newAnalysis">{{ t('report.newAnalysis') }}</button>
    </div>
  </header>

  <div v-if="exporter.status === 'saved'" class="note no-print" role="status" data-test="export-saved">
    <span>{{ t('report.imageSaved', { path: exporter.savedPath ?? '' }) }}</span>
  </div>
  <div v-else-if="exporter.status === 'cancelled'" class="note no-print" role="status" data-test="export-cancelled">
    <span>{{ t('report.imageCancelled') }}</span>
  </div>
  <div v-else-if="exporter.status === 'error' && exporter.error" class="note warn-note no-print" role="alert" data-test="export-error">
    <span>{{ t('report.exportFailed', { error: err(exporter.error) }) }}</span>
  </div>

  <div v-if="store.error" class="card empty" data-test="report-error">
    <h2>{{ t('report.emptyTitle') }}</h2>
    <p class="muted">{{ t('report.emptyBody', { error: err(store.error) }) }}</p>
    <RouterLink class="btn btn-primary" to="/execucao">{{ t('report.toExecute') }}</RouterLink>
  </div>

  <template v-if="store.report">
    <section class="kpis" aria-label="KPIs">
      <div class="kpi"><span class="small muted">{{ t('report.freed') }}</span><span class="value" data-test="report-freed">{{ signedGb(store.report.freedBytes) }}</span><span class="small muted">{{ t('report.estimated', { size: gb(store.report.estimatedBytes) }) }}</span><span v-if="store.report.trashedBytes > 0" class="small muted" data-test="report-trashed">{{ t('report.trashed', { size: gb(store.report.trashedBytes) }) }}</span></div>
      <div class="kpi"><span class="small muted">{{ t('report.free') }}</span><span class="value">{{ gb(store.report.last.freeBytes) }}</span><span class="small muted">{{ t('report.before', { value: gb(store.report.initial.freeBytes) }) }}</span></div>
      <div class="kpi"><span class="small muted">{{ t('report.occupancy') }}</span><span class="value">{{ pct(store.report.last.usedPercent) }}</span><span class="small muted">{{ t('report.before', { value: pct(store.report.initial.usedPercent) }) }}</span></div>
      <div class="kpi"><span class="small muted">{{ t('report.pending') }}</span><span class="value">{{ store.report.pending.length }}</span><span class="small muted">{{ t('report.executed', { n: store.report.itemCount }) }}</span></div>
    </section>

    <section class="card" data-test="report-tiers">
      <div class="card-head"><h2>{{ t('report.byTier') }}</h2><span class="small muted">{{ t('report.measured') }}</span></div>
      <div v-for="run in store.report.runs" :key="run.tier" class="kv">
        <TierBadge :tier="run.tier" />
        <span class="num">{{ signedGb(run.freedBytes) }} <span class="muted">/ {{ gb(run.estimatedBytes) }}</span><span v-if="run.trashedBytes > 0" class="muted"> · {{ t('report.tierTrashed', { size: gb(run.trashedBytes) }) }}</span></span>
      </div>
    </section>

    <div class="grid-2">
      <section class="card" data-test="report-blocked">
        <h2>{{ t('report.divergences') }}</h2>
        <ul v-if="store.report.blocked.length" class="checklist small">
          <li v-for="c in store.report.blocked" :key="c.id">
            <strong>{{ txt(c.label) }}</strong>
            <span class="muted">{{ t('report.kept', { reason: c.blocked ? t(`block.${c.blocked.code}`, { value: c.blocked.value }) : '' }) }}</span>
          </li>
        </ul>
        <p v-else class="muted">{{ t('report.noDivergence') }}</p>
      </section>
      <section class="card" data-test="report-pending">
        <h2>{{ t('report.pending') }}</h2>
        <ul v-if="store.report.pending.length" class="checklist small">
          <li v-for="i in store.report.pending" :key="i.id"><strong>{{ txt(i.label) }}</strong><span class="muted">{{ t(`status.${i.status}`) }}: {{ causeText(i) }}</span></li>
        </ul>
        <p v-else class="muted">{{ t('report.noPending') }}</p>
      </section>
    </div>

    <section v-if="trashed.length" class="card no-print" data-test="restore">
      <div class="card-head"><h2>{{ t('report.restoreTitle') }}</h2><span class="small muted">{{ t('report.restoreHint') }}</span></div>
      <div class="table-wrap">
        <table>
          <tbody>
            <tr v-for="i in trashed" :key="i.id" :class="{ blocked: !pickable(i.id) }">
              <td>
                <input :id="`r-${i.id}`" type="checkbox" :checked="picked.includes(i.id)" :disabled="!pickable(i.id) || store.restoring" @change="togglePick(i.id)" />
              </td>
              <td><label :for="`r-${i.id}`">{{ txt(i.label) }}</label></td>
              <td class="num">{{ gb(i.trashedBytes) }}</td>
              <td>
                <span v-if="store.restored[i.id]" :class="['pill', store.restored[i.id]!.status === 'restored' ? 'ok' : 'warn']">
                  <span class="dot" />{{ t(`report.restore.${store.restored[i.id]!.status}`, { detail: store.restored[i.id]!.detail ?? '' }) }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="store.restoreError" class="note warn-note" role="alert"><span>{{ err(store.restoreError) }}</span></div>
      <!-- Requisito colado no botão: o que volta e quanto volta a ocupar. -->
      <div class="footer-actions">
        <span class="small muted">{{ picked.length ? t('report.restoreBack', { size: gb(pickedBytes) }) : t('report.restorePick') }}</span>
        <button type="button" class="btn btn-primary" data-test="restore-run" :disabled="!picked.length || store.restoring" @click="restore">
          <span v-if="store.restoring" class="spin-ring" aria-hidden="true" />
          {{ picked.length ? t('report.restoreRun', { items: itemsLabel(picked.length) }) : t('report.restoreRunEmpty') }}
        </button>
      </div>
    </section>

    <section class="card" data-test="report-untouched">
      <h2>{{ t('report.untouched') }}</h2>
      <ul class="checklist small">
        <li v-for="e in store.report.exclusions" :key="e.pattern"><span class="mono">{{ e.pattern }}</span><span class="muted">{{ txt(e.reason) }}</span></li>
      </ul>
    </section>

  </template>
</template>
