<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useExecutionStore } from '../../application/stores/execution'
import { usePlanStore } from '../../application/stores/plan'
import { useSystemStore } from '../../application/stores/system'
import type { ItemResultDto, ItemStatus, StepDto, Tier } from '../../domain/models'
import { compactRunning, countStates, PREVIEW_LIMIT, RECENT_OK, splitResults } from '../../domain/execList'
import type { LiveState } from '../../domain/execList'
import TierBadge from '../components/TierBadge.vue'
import { useI18n } from '../i18n'

const plan = usePlanStore()
const system = useSystemStore()
const exec = useExecutionStore()
const { t, txt, err, gb, num, signedGb } = useI18n()
const approval = computed(() => plan.approval)
const current = computed(() => exec.nextTier)
const steps = computed(() => (current.value ? (exec.previews[current.value] ?? []) : []))
const estimate = computed(() => steps.value.reduce((sum, s) => sum + s.estimatedBytes, 0))
const runningSteps = computed(() => (exec.running ? (exec.previews[exec.running] ?? []) : []))
/** Tiers concluídos abertos pelo usuário; o atual e o em execução ficam sempre abertos. */
const opened = ref<Partial<Record<Tier, boolean>>>({})
/** Ver todos por tier: lista inteira aberta. Não é zerado quando o tier conclui (EXL-CB03). */
const showAll = ref<Partial<Record<Tier, boolean>>>({})

const TONE: Record<ItemStatus, string> = { ok: 'ok', partial: 'warn', skipped: 'neutral', failed: 'err' }
const STATE_TONE: Record<LiveState, string> = { queued: 'neutral', running: 'info', ...TONE }
const SUMMARY_ORDER: LiveState[] = ['ok', 'partial', 'skipped', 'failed', 'queued', 'running']

type RowState = 'done' | 'running' | 'current' | 'waiting'

function rowState(tier: Tier): RowState {
  if (exec.runs[tier]) return 'done'
  if (exec.running === tier) return 'running'
  return tier === current.value ? 'current' : 'waiting'
}

function isOpen(tier: Tier): boolean {
  const state = rowState(tier)
  return state === 'running' || state === 'current' || !!opened.value[tier]
}

function toggle(tier: Tier) {
  const state = rowState(tier)
  if (state === 'running' || state === 'current') return
  opened.value = { ...opened.value, [tier]: !opened.value[tier] }
}

function stageLabel(tier: Tier): string {
  return t(`execute.stage${{ done: 'Done', running: 'Running', current: 'Next', waiting: 'Waiting' }[rowState(tier)]}`)
}

/** Itens e estimativa de um tier: do dry-run quando já carregado, senão do plano. */
function tierFacts(tier: Tier): { count: number | null; bytes: number | null } {
  const preview = exec.previews[tier]
  if (preview) return { count: preview.length, bytes: preview.reduce((s, p) => s + p.estimatedBytes, 0) }
  const fromPlan = plan.plan?.tiers.find((p) => p.tier === tier)
  return fromPlan ? { count: fromPlan.itemCount, bytes: fromPlan.estimatedBytes } : { count: null, bytes: null }
}

const itemsLabel = (n: number) => (n === 1 ? t('common.item', { n }) : t('common.items', { n }))

function liveState(id: string): 'queued' | 'running' | ItemStatus {
  const live = exec.live[id]
  if (live === undefined) return 'queued'
  return live === 'running' ? 'running' : live.status
}

function liveLabel(step: StepDto): string {
  const state = liveState(step.id)
  if (state === 'queued') return t('execute.liveQueued')
  return state === 'running' ? t('execute.liveRunning') : t(`status.${state}`)
}

const runningStates = computed<LiveState[]>(() => runningSteps.value.map((s) => liveState(s.id)))
const runningRows = computed(() => runningSteps.value.map((s) => ({ row: s, state: liveState(s.id) })))
const runningNow = computed(() => runningSteps.value.find((s) => liveState(s.id) === 'running'))

function stateLabel(state: LiveState): string {
  if (state === 'queued') return t('execute.queued')
  return state === 'running' ? t('execute.liveRunning') : t(`status.${state}`)
}

/** Uma pill por estado com contagem > 0, na ordem do resumo. */
function summaryOf(states: readonly LiveState[]): { state: LiveState; n: number; label: string; tone: string }[] {
  const counts = countStates(states)
  return SUMMARY_ORDER.filter((state) => counts[state] > 0).map((state) => ({
    state,
    n: counts[state],
    label: stateLabel(state),
    tone: STATE_TONE[state],
  }))
}

function doneStates(tier: Tier): ItemStatus[] {
  return (exec.runs[tier]?.items ?? []).map((item) => item.status)
}

function isShowAll(tier: Tier): boolean {
  return !!showAll.value[tier]
}

/** Abrir ou fechar a lista inteira; a linha fica aberta junto (ao concluir, o tier continua aberto). */
function toggleShowAll(tier: Tier) {
  showAll.value = { ...showAll.value, [tier]: !showAll.value[tier] }
  opened.value = { ...opened.value, [tier]: true }
}

/** Linhas do tier na lista atual (execução, concluído ou da vez); aguardando = 0. */
function rowCount(tier: Tier): number {
  const run = exec.runs[tier]
  if (run) return run.items.length
  const state = rowState(tier)
  if (state === 'running') return runningSteps.value.length
  if (state === 'current') return steps.value.length
  return 0
}

/** Em execução: fechada e com mais de PREVIEW_LIMIT passos, mostra a lista compacta; senão, todos. */
function visibleRunning(tier: Tier): StepDto[] {
  if (isShowAll(tier) || runningSteps.value.length <= PREVIEW_LIMIT) return runningSteps.value
  return compactRunning(runningRows.value, RECENT_OK)
}

/** Da vez: fechada e com mais de PREVIEW_LIMIT passos, só a prévia. */
function visibleSteps(tier: Tier): StepDto[] {
  const list = exec.previews[tier] ?? []
  return isShowAll(tier) || list.length <= PREVIEW_LIMIT ? list : list.slice(0, PREVIEW_LIMIT)
}

/** Concluído: fechada e com mais de PREVIEW_LIMIT itens, só o que pede atenção; os ok viram contagem. */
function resultRows(tier: Tier): { rows: ItemResultDto[]; okHidden: number } {
  const items = exec.runs[tier]?.items ?? []
  if (isShowAll(tier) || items.length <= PREVIEW_LIMIT) return { rows: items, okHidden: 0 }
  const { attention, ok } = splitResults(items)
  return { rows: attention, okHidden: ok.length }
}

/** Item que foi para a Lixeira mostra o que moveu; os demais, o espaço medido. */
function resultValue(item: ItemResultDto): string {
  return item.trashedBytes > 0 ? t('execute.trashed', { size: gb(item.trashedBytes) }) : signedGb(item.freedBytes)
}

function liveFreed(step: StepDto): string {
  const live = exec.live[step.id]
  return live === undefined || live === 'running' ? `${num(step.estimatedBytes)} GB` : resultValue(live)
}

const toTrash = computed(() => steps.value.some((s) => s.disposal === 'trash'))

const runningDone = computed(() => runningSteps.value.filter((s) => !['queued', 'running'].includes(liveState(s.id))).length)
const runningFreed = computed(() =>
  runningSteps.value.reduce((sum, s) => {
    const live = exec.live[s.id]
    return live && live !== 'running' ? sum + live.freedBytes : sum
  }, 0),
)

function segFill(tier: Tier): string {
  if (exec.runs[tier]) return '100%'
  if (exec.running === tier && runningSteps.value.length) return `${(runningDone.value / runningSteps.value.length) * 100}%`
  return '0%'
}

const stepIndex = computed(() => {
  if (exec.finished) return exec.tiers.length
  const active = exec.running ?? current.value
  return active ? exec.tiers.indexOf(active) + 1 : 1
})

const guide = computed(() => {
  if (exec.finished) {
    const body =
      exec.totalTrashed > 0
        ? t('execute.guideDoneTrashBody', { freed: signedGb(exec.totalFreed), trashed: gb(exec.totalTrashed) })
        : t('execute.guideDoneBody', { freed: signedGb(exec.totalFreed) })
    return { title: t('execute.guideDone'), body }
  }
  if (exec.running) {
    return {
      title: t('execute.running', { tier: exec.running, label: t(`tier.${exec.running}`) }),
      body: t('execute.guideRunningBody', { done: runningDone.value, total: runningSteps.value.length, freed: signedGb(runningFreed.value) }),
    }
  }
  const tier = current.value
  if (!tier) return { title: '', body: '' }
  const label = t(`tier.${tier}`)
  if (exec.confirming === tier) return { title: t('execute.guideConfirm', { tier, label }), body: t('execute.guideConfirmBody') }
  const first = Object.keys(exec.runs).length === 0
  return {
    title: t(first ? 'execute.guideFirst' : 'execute.guideNext', { tier, label }),
    body: t('execute.guideNextBody', { items: itemsLabel(steps.value.length), size: gb(estimate.value), tier }),
  }
})

function causeText(item: ItemResultDto): string {
  if (!item.cause) return ''
  return t(`cause.${item.cause.code}`, { detail: item.cause.detail ?? '', exitCode: item.cause.exitCode ?? '?' })
}

async function previewNext() {
  const tier = exec.nextTier
  if (tier && !exec.previews[tier]) await exec.loadPreview(tier)
}

async function run(tier: Tier) {
  await exec.confirm(tier)
  await previewNext()
}

onMounted(async () => {
  if (!approval.value) return
  if (exec.tiers.join() !== approval.value.tiers.join()) exec.reset(approval.value.tiers, plan.restorePoint && system.info?.os === 'windows')
  await previewNext()
})
</script>

<template>
  <header class="page-head">
    <div class="titles">
      <span class="label-caps">{{ t('execute.eyebrow') }}</span>
      <h1>{{ t('execute.title') }}</h1>
    </div>
    <!-- A próxima ação fica sempre no topo: executar o tier da vez ou ver o relatório. -->
    <div v-if="approval" class="actions">
      <template v-if="exec.finished">
        <span data-test="total-freed">{{ t('execute.total') }} <strong class="num">{{ signedGb(exec.totalFreed) }}</strong></span>
        <span v-if="exec.totalTrashed > 0" class="muted" data-test="total-trashed">{{ t('execute.totalTrashed') }} <strong class="num">{{ gb(exec.totalTrashed) }}</strong></span>
        <RouterLink class="btn btn-primary ready" to="/relatorio" data-test="to-report">{{ t('execute.toReport') }}</RouterLink>
      </template>
      <button v-else-if="exec.running" type="button" class="btn btn-primary" disabled data-test="executing">
        <span class="spin-ring" aria-hidden="true" />{{ t('execute.runningButton', { tier: exec.running }) }}
      </button>
      <button
        v-else-if="current"
        type="button"
        class="btn btn-primary"
        :class="{ ready: exec.confirming !== current }"
        data-test="execute"
        :disabled="exec.confirming === current"
        @click="exec.request(current)"
      >
        {{ t('execute.run', { tier: current }) }}
      </button>
    </div>
  </header>

  <div v-if="!approval" class="card empty" data-test="execute-empty">
    <h2>{{ t('execute.emptyTitle') }}</h2>
    <p class="muted">{{ t('execute.emptyBody') }}</p>
    <RouterLink class="btn btn-primary" to="/plano">{{ t('execute.toPlan') }}</RouterLink>
  </div>

  <template v-else>
    <div v-if="exec.error" class="note warn-note" role="alert" data-test="execute-error">
      <span>{{ err(exec.error) }}</span>
    </div>

    <!-- Guia do passo atual: o que fazer agora e a confirmação no mesmo lugar. -->
    <section class="card guide" :class="{ 'is-done': exec.finished }" aria-live="polite" data-test="guide">
      <div class="guide-top">
        <div class="guide-txt">
          <span class="label-caps">{{ t('execute.step', { k: stepIndex, n: exec.tiers.length }) }}</span>
          <h2>{{ guide.title }}</h2>
          <p class="small muted">{{ guide.body }}</p>
        </div>
        <div class="guide-segs" aria-hidden="true">
          <div v-for="tier in exec.tiers" :key="tier" class="seg" :class="rowState(tier)" :style="{ '--tc': `var(--t${tier})` }">
            <span class="seg-bar"><i :style="{ width: segFill(tier) }" /></span>
            <span class="seg-lbl">
              <svg v-if="exec.runs[tier]" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7" /></svg>
              {{ tier }}
            </span>
          </div>
        </div>
      </div>
      <!-- Proteção antes do primeiro tier: se o ponto não for criado, nada executa e o usuário decide. -->
      <div v-if="exec.restorePoint !== 'off'" class="inset" style="flex-wrap: wrap" data-test="restore-point">
        <span :class="{ ok: exec.restorePoint === 'created', warn: ['cancelled', 'failed', 'unsupported'].includes(exec.restorePoint) }">
          <span v-if="exec.restorePoint === 'running'" class="spin-ring" aria-hidden="true" style="margin-right: 6px" />
          {{ t(`execute.restorePoint.${exec.restorePoint}`, { detail: exec.restoreDetail ?? '' }) }}
        </span>
        <div v-if="['cancelled', 'failed', 'unsupported'].includes(exec.restorePoint)" class="actions">
          <button type="button" class="btn" data-test="restore-retry" @click="exec.retryRestorePoint()">{{ t('execute.restorePoint.retry') }}</button>
          <button type="button" class="btn" data-test="restore-skip" @click="exec.skipRestorePoint()">{{ t('execute.restorePoint.skip') }}</button>
        </div>
      </div>
      <Transition name="fade">
        <div v-if="current && exec.confirming === current && !exec.running" class="inset confirm" data-test="confirm" style="flex-wrap: wrap">
          <span>{{ t(toTrash ? 'execute.confirmTrash' : 'execute.confirm', { tier: current, n: steps.length, size: gb(estimate) }) }}</span>
          <div class="actions">
            <button type="button" class="btn" data-test="cancel" @click="exec.cancel()">{{ t('execute.cancel') }}</button>
            <button type="button" class="btn btn-danger-solid" data-test="confirm-execute" @click="run(current)">{{ t('execute.confirmRun') }}</button>
          </div>
        </div>
      </Transition>
      <p class="small warn-line">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3l9 16H3z" />
          <path d="M12 10v4M12 17h.01" />
        </svg>
        {{ t('execute.warning') }}
      </p>
    </section>

    <!-- Linha do tempo: um tier por linha; o atual aberto, os concluídos recolhidos. -->
    <section class="card xlist" :aria-label="t('execute.tiers')">
      <div
        v-for="(tier, i) in exec.tiers"
        :key="tier"
        class="xrow"
        :class="rowState(tier)"
        :data-open="isOpen(tier)"
        data-test="stage"
      >
        <button type="button" class="xrow-head" :aria-expanded="isOpen(tier)" @click="toggle(tier)">
          <span v-if="rowState(tier) === 'done'" class="xs ok" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7" /></svg>
          </span>
          <span v-else-if="rowState(tier) === 'running'" class="xs spin-ring" aria-hidden="true" />
          <span v-else class="xs n" aria-hidden="true">{{ i + 1 }}</span>
          <TierBadge :tier="tier" />
          <span v-if="tierFacts(tier).count !== null" class="small muted">{{ itemsLabel(tierFacts(tier).count!) }}</span>
          <span class="pill" :class="{ ok: rowState(tier) === 'done', info: rowState(tier) === 'running', neutral: rowState(tier) === 'current' || rowState(tier) === 'waiting', strong: rowState(tier) === 'current' }">
            {{ stageLabel(tier) }}
          </span>
          <span v-if="exec.runs[tier]" class="num">{{ signedGb(exec.runs[tier]!.freedBytes) }} <span class="muted">/ {{ num(exec.runs[tier]!.estimatedBytes) }}</span></span>
          <span v-else-if="tierFacts(tier).bytes !== null" class="num muted">{{ t('execute.estimated', { size: gb(tierFacts(tier).bytes!) }) }}</span>
          <span v-if="exec.runs[tier]?.trashedBytes" class="small muted">{{ t('execute.trashed', { size: gb(exec.runs[tier]!.trashedBytes) }) }}</span>
          <svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <div class="grp-body" :inert="!isOpen(tier)">
          <div>
            <div class="xrow-inner">
              <template v-if="rowState(tier) === 'running'">
                <div v-if="runningSteps.length > 1" class="exec-summary" data-test="exec-summary">
                  <span v-for="p in summaryOf(runningStates)" :key="p.state" class="pill" :class="p.tone">{{ p.label }} {{ p.n }}</span>
                </div>
                <p v-if="runningNow" class="small exec-now" data-test="exec-now">{{ t('execute.now', { item: txt(runningNow.label) }) }}</p>
                <div :class="{ 'exec-scroll': isShowAll(tier) }">
                  <TransitionGroup tag="ul" name="list" class="exec-list" data-test="running">
                    <li v-for="s in visibleRunning(tier)" :key="s.id" class="exec-item" :class="liveState(s.id)">
                      <span class="exec-ico" aria-hidden="true">
                        <span class="ring" />
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7" /></svg>
                      </span>
                      <span class="exec-name">{{ txt(s.label) }}<span class="exec-st small muted">{{ liveLabel(s) }}</span></span>
                      <span class="num small">{{ liveFreed(s) }}</span>
                    </li>
                  </TransitionGroup>
                </div>
              </template>
              <template v-else-if="exec.runs[tier]">
                <p class="small muted">{{ t('execute.freeRange', { before: gb(exec.runs[tier]!.freeBeforeBytes), after: gb(exec.runs[tier]!.freeAfterBytes) }) }}</p>
                <div v-if="exec.runs[tier]!.items.length > 1" class="exec-summary" data-test="exec-summary">
                  <span v-for="p in summaryOf(doneStates(tier))" :key="p.state" class="pill" :class="p.tone">{{ p.label }} {{ p.n }}</span>
                </div>
                <div :class="{ 'exec-scroll': isShowAll(tier) }">
                  <ul class="res-list">
                    <li v-for="item in resultRows(tier).rows" :key="item.id" data-test="result">
                      <span class="pill" :class="TONE[item.status]"><span class="dot" />{{ t(`status.${item.status}`) }}</span>
                      <span class="gi-name">{{ txt(item.label) }}<span v-if="item.cause" class="gi-path">{{ causeText(item) }}</span></span>
                      <span class="num">{{ resultValue(item) }}</span>
                    </li>
                  </ul>
                </div>
              </template>
              <template v-else-if="rowState(tier) === 'current'">
                <p class="small muted">{{ t('execute.dryRunNote') }}</p>
                <div :class="{ 'exec-scroll': isShowAll(tier) }">
                  <ul class="grp-items">
                    <li v-for="s in visibleSteps(tier)" :key="s.id" data-test="step">
                      <span class="gi-name">{{ txt(s.label) }}<span class="gi-path">{{ s.kind === 'trash' ? t('classify.trashOlder', { n: s.target }) : s.target }}</span></span>
                      <span class="mono small muted">{{ s.kind }}</span>
                      <span class="small muted">{{ s.disposal ? t(s.disposal === 'trash' ? 'execute.disposalTrash' : 'execute.disposalPermanent') : '' }}</span>
                      <span class="num">{{ num(s.estimatedBytes) }}</span>
                    </li>
                  </ul>
                </div>
              </template>
              <p v-else class="small muted">{{ t('execute.waitingNote') }}</p>
              <div v-if="rowCount(tier) > PREVIEW_LIMIT" class="exec-more">
                <span v-if="resultRows(tier).okHidden > 0" class="small muted" data-test="ok-hidden">{{ t('execute.okHidden', { n: resultRows(tier).okHidden }) }}</span>
                <button type="button" class="btn" data-test="show-all" :aria-expanded="isShowAll(tier)" @click="toggleShowAll(tier)">
                  {{ isShowAll(tier) ? t('execute.showLess') : t('execute.showAll', { n: rowCount(tier) }) }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  </template>
</template>
