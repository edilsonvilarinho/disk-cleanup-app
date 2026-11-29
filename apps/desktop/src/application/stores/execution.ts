import { defineStore } from 'pinia'
import type { ItemResultDto, StepDto, Tier, TierRunDto } from '../../domain/models'
import { errorInfo, type ErrorInfo } from '../../i18n/i18n'

/** Ponto de restauração antes do primeiro tier: `off` = não pedido. */
export type RestorePointState = 'off' | 'pending' | 'running' | 'created' | 'skipped' | 'cancelled' | 'failed' | 'unsupported'

/** Execução tier a tier: dry-run, confirmação explícita, eventos ao vivo. */
export const useExecutionStore = defineStore('execution', {
  state: () => ({
    tiers: [] as Tier[],
    previews: {} as Partial<Record<Tier, StepDto[]>>,
    runs: {} as Partial<Record<Tier, TierRunDto>>,
    live: {} as Record<string, ItemResultDto | 'running'>,
    confirming: null as Tier | null,
    running: null as Tier | null,
    error: null as ErrorInfo | null,
    restorePoint: 'off' as RestorePointState,
    restoreDetail: null as string | null,
  }),
  getters: {
    nextTier: (state): Tier | null => state.tiers.find((t) => !state.runs[t]) ?? null,
    finished(): boolean {
      return this.tiers.length > 0 && this.nextTier === null
    },
    totalFreed: (state): number => Object.values(state.runs).reduce((sum, r) => sum + (r?.freedBytes ?? 0), 0),
    /** Movido para a Lixeira: não libera espaço até ela ser esvaziada. */
    totalTrashed: (state): number => Object.values(state.runs).reduce((sum, r) => sum + (r?.trashedBytes ?? 0), 0),
  },
  actions: {
    reset(tiers: Tier[], restorePoint = false) {
      this.restorePoint = restorePoint ? 'pending' : 'off'
      this.restoreDetail = null
      this.tiers = [...tiers]
      this.previews = {}
      this.runs = {}
      this.live = {}
      this.confirming = null
      this.running = null
      this.error = null
    },
    async loadPreview(tier: Tier) {
      try {
        this.previews[tier] = await this.gateway.previewTier(tier)
      } catch (e) {
        this.error = errorInfo(e)
      }
    },
    request(tier: Tier) {
      this.confirming = tier
    },
    cancel() {
      this.confirming = null
    },
    /** Tentar o ponto de restauração de novo no próximo "Executar". */
    retryRestorePoint() {
      this.restorePoint = 'pending'
      this.restoreDetail = null
    },
    /** O usuário decidiu seguir sem ponto de restauração. */
    skipRestorePoint() {
      this.restorePoint = 'skipped'
    },
    /** Só executa o tier que o usuário pediu e confirmou. Com ponto de
     *  restauração pedido, ele vem antes; se não for criado, nada executa. */
    async confirm(tier: Tier) {
      if (this.confirming !== tier) return
      this.confirming = null
      if (this.restorePoint === 'pending') {
        this.restorePoint = 'running'
        try {
          const result = await this.gateway.createRestorePoint()
          this.restorePoint = result.status
          this.restoreDetail = result.detail
        } catch (e) {
          this.restorePoint = 'failed'
          this.error = errorInfo(e)
        }
        if (this.restorePoint !== 'created') return
      }
      this.running = tier
      this.error = null
      try {
        this.runs[tier] = await this.gateway.executeTier(tier, (event) => {
          this.live[event.id] = event.kind === 'started' || !event.result ? 'running' : event.result
        })
      } catch (e) {
        this.error = errorInfo(e)
      } finally {
        this.running = null
      }
    },
  },
})
