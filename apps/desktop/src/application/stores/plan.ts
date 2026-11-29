import { defineStore } from 'pinia'
import { markRaw } from 'vue'
import { defaultDisposals } from '../../domain/disposal'
import type { ApprovalDto, Disposal, PlanDto, SimulationDto, Tier } from '../../domain/models'
import { TIERS } from '../../domain/selection'
import { errorInfo, type ErrorInfo } from '../../i18n/i18n'
import type { AsyncStatus } from './survey'

export const usePlanStore = defineStore('plan', {
  state: () => ({
    status: 'idle' as AsyncStatus,
    plan: null as PlanDto | null,
    error: null as ErrorInfo | null,
    approvedTiers: [] as Tier[],
    disposals: {} as Partial<Record<Tier, Disposal>>,
    acknowledged: false,
    approval: null as ApprovalDto | null,
    approveError: null as ErrorInfo | null,
    /** Última simulação, com o destino de quando foi feita; trocar o destino a descarta. */
    simulation: null as SimulationDto[] | null,
    simulating: false,
    simError: null as ErrorInfo | null,
    /** Criar ponto de restauração antes de executar (só Windows). */
    restorePoint: false,
  }),
  getters: {
    canApprove: (state): boolean => state.plan !== null && state.approvedTiers.length > 0 && state.acknowledged,
  },
  actions: {
    async build(volume: string, selected: string[]) {
      this.status = 'running'
      this.error = null
      try {
        this.plan = markRaw(await this.gateway.buildPlan(volume, selected))
        this.approvedTiers = this.plan.tiers.map((t) => t.tier)
        this.disposals = defaultDisposals(this.approvedTiers)
        // Ligado por padrão quando há o que não é só cache.
        this.restorePoint = this.approvedTiers.some((t) => t === 'C' || t === 'D')
        this.status = 'done'
      } catch (e) {
        this.plan = null
        this.approvedTiers = []
        this.disposals = {}
        this.error = errorInfo(e)
        this.status = 'error'
      }
      // Plano novo nunca herda aprovação nem simulação: o núcleo também as descarta.
      this.simulation = null
      this.simError = null
      this.acknowledged = false
      this.approval = null
      this.approveError = null
    },
    toggleTier(tier: Tier) {
      const on = this.approvedTiers.includes(tier)
      this.approvedTiers = TIERS.filter((t) => (t === tier ? !on : this.approvedTiers.includes(t)))
    },
    /** O destino é fixado na aprovação: trocá-lo exige aprovar de novo. */
    setDisposal(tier: Tier, disposal: Disposal) {
      this.disposals = { ...this.disposals, [tier]: disposal }
      this.approval = null
      this.simulation = null
    },
    /** Simula com o destino de cada tier que vai rodar; não aprova nada. */
    async simulate() {
      this.simulating = true
      this.simError = null
      try {
        const tiers = [...this.approvedTiers]
        const disposals = Object.fromEntries(tiers.flatMap((t) => (this.disposals[t] ? [[t, this.disposals[t]]] : [])))
        this.simulation = markRaw(await this.gateway.simulatePlan(disposals))
      } catch (e) {
        this.simulation = null
        this.simError = errorInfo(e)
      } finally {
        this.simulating = false
      }
    },
    setRestorePoint(value: boolean) {
      this.restorePoint = value
    },
    setAcknowledged(value: boolean) {
      this.acknowledged = value
    },
    async approve() {
      if (!this.plan) return
      try {
        const tiers = [...this.approvedTiers]
        const disposals = Object.fromEntries(tiers.flatMap((t) => (this.disposals[t] ? [[t, this.disposals[t]]] : [])))
        this.approval = await this.gateway.approvePlan(tiers, disposals, this.acknowledged)
        this.approveError = null
      } catch (e) {
        this.approval = null
        this.approveError = errorInfo(e)
      }
    },
  },
})
