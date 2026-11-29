<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { messageOf } from '../../application/gateway'
import { useClassificationStore } from '../../application/stores/classification'
import { usePlanStore } from '../../application/stores/plan'
import { useSurveyStore } from '../../application/stores/survey'
import { useSystemStore } from '../../application/stores/system'
import { splitByDisposal } from '../../domain/disposal'
import type { Disposal, Tier } from '../../domain/models'
import TierBadge from '../components/TierBadge.vue'
import { useI18n } from '../i18n'
import { volumeLabel } from '../labels'

const system = useSystemStore()
const survey = useSurveyStore()
const classification = useClassificationStore()
const planStore = usePlanStore()
const router = useRouter()
const { t, txt, err, gb, num, count } = useI18n()
const copyStatus = ref('')
/** Grupos por tier abertos; começam recolhidos para a tela caber sem rolar. */
const open = ref<Partial<Record<Tier, boolean>>>({})
const drawer = ref(false)
/** Requisito que falta, destacado quando o usuário tenta aprovar antes da hora. */
const attention = ref<'tiers' | 'ack' | null>(null)
const ackInput = ref<HTMLInputElement | null>(null)

const ready = computed(() => classification.status === 'done' && system.info !== null)
const windows = computed(() => system.info?.os === 'windows')
const items = computed(() => classification.candidates.filter((c) => classification.selected.includes(c.id) && !c.blocked))
const groups = computed(() =>
  (planStore.plan?.tiers ?? []).map((pt) => {
    const tierItems = items.value.filter((c) => c.tier === pt.tier)
    return {
      tier: pt.tier,
      bytes: pt.estimatedBytes,
      items: tierItems,
      approved: planStore.approvedTiers.includes(pt.tier),
      /** Só caminho vai para a Lixeira; tier só de comandos não tem destino. */
      hasPaths: tierItems.some((c) => c.kind === 'path'),
      disposal: planStore.disposals[pt.tier],
    }
  }),
)
const maxBytes = computed(() => Math.max(1, ...groups.value.map((g) => g.bytes)))
const running = computed(() => groups.value.filter((g) => g.approved))
const runCount = computed(() => running.value.reduce((n, g) => n + g.items.length, 0))
/** O que libera agora × o que vai para a Lixeira (só libera ao esvaziar). */
const split = computed(() => splitByDisposal(running.value.flatMap((g) => g.items), planStore.disposals))
const DISPOSALS: Disposal[] = ['trash', 'permanent']
const allOpen = computed(() => groups.value.length > 0 && groups.value.every((g) => open.value[g.tier]))
const missing = computed(() => (planStore.approvedTiers.length === 0 ? t('plan.missingTier') : t('plan.missingAck')))

const itemsLabel = (n: number) => (n === 1 ? t('common.item', { n }) : t('common.items', { n }))

/** Resultado simulado por item e o resumo (rodaria × pularia). */
const simById = computed(() => new Map((planStore.simulation ?? []).map((s) => [s.id, s])))
const simCounts = computed(() => {
  const all = planStore.simulation ?? []
  const skip = all.filter((s) => s.outcome === 'skip').length
  return { run: all.length - skip, skip }
})
function simText(id: string): string {
  const s = simById.value.get(id)
  if (!s) return ''
  if (s.outcome === 'skip') {
    const cause = s.cause ? t(`cause.${s.cause.code}`, { detail: s.cause.detail ?? '', exitCode: s.cause.exitCode ?? '?' }) : ''
    return t('sim.skip', { cause })
  }
  return t(`sim.${s.outcome}`, { size: gb(s.nowBytes ?? s.estimatedBytes) })
}

onMounted(() => {
  if (ready.value) void planStore.build(volumeLabel(system.info!.volumeRoot), [...classification.selected])
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') drawer.value = false
}

async function approve() {
  if (!planStore.canApprove) {
    // Botão com aria-disabled (não disabled): o clique aponta o que falta.
    attention.value = null
    await nextTick()
    attention.value = planStore.approvedTiers.length === 0 ? 'tiers' : 'ack'
    if (attention.value === 'ack') ackInput.value?.focus()
    return
  }
  await planStore.approve()
  if (planStore.approval) await router.push('/execucao')
}

function onAck(event: Event) {
  planStore.setAcknowledged((event.target as HTMLInputElement).checked)
}

function toggleGroup(tier: Tier) {
  open.value = { ...open.value, [tier]: !open.value[tier] }
}

function toggleAll() {
  const next = !allOpen.value
  open.value = Object.fromEntries(groups.value.map((g) => [g.tier, next]))
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    copyStatus.value = t('common.copied')
  } catch (e) {
    copyStatus.value = t('common.copyFailed', { detail: messageOf(e) })
  }
}
</script>

<template>
  <header class="page-head">
    <div class="titles">
      <span class="label-caps">{{ t('plan.eyebrow') }}</span>
      <h1>{{ t('plan.title') }}</h1>
    </div>
    <div class="actions">
      <RouterLink class="btn" to="/classificacao">{{ t('plan.back') }}</RouterLink>
      <button v-if="planStore.plan" type="button" class="btn" data-test="open-json" @click="drawer = true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M14 3H6v18h12V7z" />
          <path d="M14 3v4h4" />
        </svg>
        plan.json
      </button>
      <button
        v-if="planStore.plan"
        type="button"
        class="btn btn-primary"
        :class="{ ready: planStore.canApprove }"
        data-test="approve"
        :aria-disabled="!planStore.canApprove"
        :title="planStore.canApprove ? undefined : missing"
        @click="approve"
      >
        {{ t('plan.approve') }}
      </button>
    </div>
  </header>

  <div v-if="!ready" class="card empty" data-test="plan-empty">
    <h2>{{ t('plan.emptyTitle') }}</h2>
    <p class="muted">{{ t('plan.emptyBody') }}</p>
    <RouterLink class="btn btn-primary" to="/classificacao">{{ t('plan.toClassify') }}</RouterLink>
  </div>

  <div v-else-if="planStore.error" class="note warn-note" role="alert" data-test="plan-error">
    <span>{{ t('plan.failed', { error: err(planStore.error) }) }}</span>
  </div>

  <template v-else-if="planStore.plan">
    <!-- Aprovação logo abaixo do botão: os dois requisitos ficam colados no controle que liberam. -->
    <section class="card approve-card" data-test="approval" :aria-label="t('plan.approval')">
      <div class="ap-sum">
        <div class="ap-kpi"><span class="small muted">{{ t('plan.runItems') }}</span><span class="ap-v" data-test="run-count">{{ count(runCount) }}</span></div>
        <div class="ap-kpi"><span class="small muted">{{ t('plan.freeNow') }}</span><span class="ap-v" data-test="run-bytes">{{ gb(split.now) }}</span></div>
        <div v-if="split.trash > 0" class="ap-kpi">
          <span class="small muted">{{ t('plan.toTrash') }}</span>
          <span class="ap-v info" data-test="trash-bytes">{{ gb(split.trash) }}</span>
          <span class="small muted">{{ t('plan.toTrashHint') }}</span>
        </div>
        <div v-if="survey.report" class="ap-kpi">
          <span class="small muted">{{ t('plan.freeAfter') }}</span>
          <span class="ap-v" data-test="free-after">{{ gb(survey.report.volume.freeBytes + split.now) }}</span>
        </div>
      </div>
      <div class="ap-ctrl">
        <div class="ap-step">
          <span class="label-caps"><span class="ap-n">1</span>{{ t('plan.approvedTiers') }}</span>
          <div class="chips" :class="{ attn: attention === 'tiers' }" data-test="plan-tiers">
            <label v-for="g in groups" :key="g.tier" class="chip-tier" :class="{ on: g.approved }" :style="{ '--tc': `var(--t${g.tier})` }">
              <input type="checkbox" :data-test="`approve-tier-${g.tier}`" :checked="g.approved" @change="planStore.toggleTier(g.tier)" />
              <span class="chip-box" aria-hidden="true">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7" /></svg>
              </span>
              <span class="chip-txt">
                <strong>{{ g.tier }} · {{ t(`tier.${g.tier}`) }}</strong>
                <span class="small muted">{{ itemsLabel(g.items.length) }} · {{ gb(g.bytes) }}</span>
              </span>
            </label>
          </div>
        </div>
        <div v-if="running.length" class="ap-step">
          <span class="label-caps"><span class="ap-n">2</span>{{ t('plan.disposal') }}</span>
          <div class="dest-rows" data-test="plan-disposals">
            <div v-for="g in running" :key="g.tier" class="dest-row">
              <TierBadge :tier="g.tier" />
              <div v-if="g.hasPaths" class="dest" role="group" :aria-label="`${t('plan.disposal')} · ${g.tier}`">
                <button
                  v-for="d in DISPOSALS"
                  :key="d"
                  type="button"
                  :data-test="`dest-${g.tier}-${d}`"
                  :aria-pressed="g.disposal === d"
                  @click="planStore.setDisposal(g.tier, d)"
                >
                  <svg v-if="d === 'trash'" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                  {{ t(d === 'trash' ? 'plan.disposalTrash' : 'plan.disposalPermanent') }}
                </button>
              </div>
              <span v-else class="small muted" :data-test="`dest-${g.tier}-none`">{{ t('plan.disposalCommands') }}</span>
            </div>
          </div>
        </div>
        <div v-if="windows" class="ap-step" data-test="protection">
          <span class="label-caps"><span class="ap-n">{{ running.length ? 3 : 2 }}</span>{{ t('plan.protection') }}</span>
          <label class="field" style="gap: 10px; cursor: pointer">
            <span class="switch"><input type="checkbox" data-test="restore-point-toggle" :checked="planStore.restorePoint" @change="planStore.setRestorePoint(($event.target as HTMLInputElement).checked)" /><i /></span>
            <span>{{ t('plan.restorePoint') }} <span class="small warn">· {{ t('plan.restorePointAdmin') }}</span></span>
          </label>
        </div>
        <div class="ap-step">
          <span class="label-caps"><span class="ap-n">{{ (running.length ? 3 : 2) + (windows ? 1 : 0) }}</span>{{ t('plan.confirm') }}</span>
          <label class="ack" :class="{ on: planStore.acknowledged, attn: attention === 'ack' }">
            <input ref="ackInput" type="checkbox" data-test="ack" :checked="planStore.acknowledged" @change="onAck" />
            <span>{{ t('plan.ack') }}</span>
          </label>
        </div>
        <p v-if="!planStore.canApprove" class="small muted" data-test="approve-missing">{{ missing }}</p>
        <p v-else class="small ok" data-test="approve-ready">{{ t('plan.ready') }}</p>
        <p v-if="planStore.approveError" class="small err" role="alert" data-test="approve-error">{{ err(planStore.approveError) }}</p>
        <p class="small muted">{{ t('plan.approvalHint') }}</p>
        <!-- Simular fica colado na aprovação: mesmo destino, nenhuma remoção. -->
        <div class="row" style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
          <button type="button" class="btn" data-test="simulate" :disabled="planStore.simulating || !running.length" @click="planStore.simulate()">
            <span v-if="planStore.simulating" class="spin-ring" aria-hidden="true" />
            {{ planStore.simulating ? t('plan.simulating') : planStore.simulation ? t('plan.simulateAgain') : t('plan.simulate') }}
          </button>
          <span class="small muted">{{ t('plan.simulateHint') }}</span>
        </div>
        <p v-if="planStore.simError" class="small err" role="alert" data-test="sim-error">{{ err(planStore.simError) }}</p>
      </div>
    </section>

    <section class="card" data-test="plan-items">
      <div class="card-head">
        <h2>{{ t('plan.byTier') }}</h2>
        <div class="actions">
          <span v-if="planStore.simulation" class="small" data-test="sim-summary">
            {{ t(simCounts.run === 1 ? 'plan.simRunOne' : 'plan.simRun', { n: simCounts.run }) }} ·
            {{ t(simCounts.skip === 1 ? 'plan.simSkipOne' : 'plan.simSkip', { n: simCounts.skip }) }}
          </span>
          <span v-else class="small muted">{{ t('plan.order') }}</span>
          <button type="button" class="btn" data-test="toggle-groups" @click="toggleAll">{{ allOpen ? t('plan.collapseAll') : t('plan.expandAll') }}</button>
        </div>
      </div>
      <div class="grps">
        <div v-for="g in groups" :key="g.tier" class="grp" :class="{ off: !g.approved }" :data-open="!!open[g.tier]" data-test="plan-group">
          <button type="button" class="grp-head" :aria-expanded="!!open[g.tier]" @click="toggleGroup(g.tier)">
            <TierBadge :tier="g.tier" />
            <span class="small muted">{{ itemsLabel(g.items.length) }}</span>
            <span v-if="!g.approved" class="pill neutral">{{ t('plan.outOfRun') }}</span>
            <span v-else-if="g.hasPaths && g.disposal === 'trash'" class="pill info"><span class="dot" />{{ t('plan.groupTrash') }}</span>
            <span v-else-if="g.hasPaths" class="pill neutral"><span class="dot" />{{ t('plan.groupPermanent') }}</span>
            <span class="grp-bar" aria-hidden="true"><i :style="{ width: `${(g.bytes / maxBytes) * 100}%`, background: `var(--t${g.tier})` }" /></span>
            <span class="num">{{ gb(g.bytes) }}</span>
            <svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          <div class="grp-body" :inert="!open[g.tier]">
            <div>
              <ul class="grp-items">
                <li v-for="c in g.items" :key="c.id">
                  <span class="gi-name">{{ txt(c.label) }}<span class="gi-path">{{ c.kind === 'trash' ? t('classify.trashOlder', { n: c.target }) : c.target }}</span></span>
                  <span class="mono small muted">{{ c.kind }}</span>
                  <span v-if="simById.has(c.id)" class="small" :class="simById.get(c.id)!.outcome === 'skip' ? 'warn' : 'ok'" data-test="sim-outcome">{{ simText(c.id) }}</span>
                  <span v-else class="small muted">{{ t(`risk.${c.risk}`) }}</span>
                  <span class="num">{{ num(c.sizeBytes) }}</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>

    <Transition name="drawer">
      <div v-if="drawer" class="drawer-wrap" data-test="json-drawer">
        <div class="drawer-scrim" @click="drawer = false" />
        <aside class="drawer" role="dialog" aria-modal="true" aria-label="plan.json">
          <div class="card-head">
            <h2>plan.json</h2>
            <div class="actions">
              <span class="small muted" aria-live="polite" data-test="copy-status">{{ copyStatus }}</span>
              <button type="button" class="btn" data-test="copy-json" @click="copy(planStore.plan.json)">{{ t('plan.copy') }}</button>
              <button type="button" class="btn" data-test="close-json" :aria-label="t('plan.close')" @click="drawer = false">×</button>
            </div>
          </div>
          <p class="small muted">{{ t('plan.skillHint') }} <span class="mono">cleanup.ps1 -Plan plan.json -Tier A</span></p>
          <pre class="code" data-test="plan-json">{{ planStore.plan.json }}</pre>
        </aside>
      </div>
    </Transition>
  </template>
</template>
