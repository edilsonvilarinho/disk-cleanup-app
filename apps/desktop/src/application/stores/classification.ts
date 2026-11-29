import { defineStore } from 'pinia'
import { markRaw } from 'vue'
import type { CandidateDto, ClassificationDto, DuplicatesDto, TidyDto, Tier } from '../../domain/models'
import { countByTier, defaultSelection, isIdleEnough, isUserData, selectionTotal, toggle, toggleTier, totalsByTier } from '../../domain/selection'
import { errorInfo, type ErrorInfo } from '../../i18n/i18n'
import { EMPTY_CLASSIFY_REQUEST, type ClassifyRequest } from '../gateway'
import type { AsyncStatus } from './survey'

/** Aba ativa: um tier ou `X` (exclusões). */
export type ClassificationTab = Tier | 'X'

export const useClassificationStore = defineStore('classification', {
  state: () => ({
    status: 'idle' as AsyncStatus,
    report: null as ClassificationDto | null,
    selected: [] as string[],
    activeTab: 'A' as ClassificationTab,
    error: null as ErrorInfo | null,
    duplicates: null as DuplicatesDto | null,
    duplicatesStatus: 'idle' as AsyncStatus,
    tidy: null as TidyDto | null,
    tidyStatus: 'idle' as AsyncStatus,
  }),
  getters: {
    candidates: (state): CandidateDto[] => state.report?.candidates ?? [],
    total(): { count: number; bytes: number } {
      return selectionTotal(this.candidates, this.selected)
    },
    totals(): ReturnType<typeof totalsByTier> {
      return totalsByTier(this.candidates, this.selected)
    },
    counts(): Record<Tier, number> {
      return countByTier(this.candidates)
    },
    visible(): CandidateDto[] {
      const tab = this.activeTab
      return tab === 'X' ? [] : this.candidates.filter((c) => c.tier === tab)
    },
  },
  actions: {
    async load(request: ClassifyRequest = EMPTY_CLASSIFY_REQUEST, minIdleDays = 90) {
      this.status = 'running'
      this.error = null
      try {
        this.report = markRaw(await this.gateway.classify(request))
        this.selected = defaultSelection(this.report.candidates, minIdleDays)
        this.status = 'done'
      } catch (e) {
        this.error = errorInfo(e)
        this.status = 'error'
      }
    },
    async ensureLoaded(request: ClassifyRequest = EMPTY_CLASSIFY_REQUEST, minIdleDays = 90) {
      if (this.status === 'idle') await this.load(request, minIdleDays)
    },
    /** Busca duplicados e reclassifica mantendo a seleção que ainda existir. */
    async findDuplicates(request: ClassifyRequest = EMPTY_CLASSIFY_REQUEST, minIdleDays = 90) {
      this.duplicatesStatus = 'running'
      this.error = null
      try {
        this.duplicates = markRaw(await this.gateway.findDuplicates())
        const kept = [...this.selected]
        await this.load(request, minIdleDays)
        this.selected = this.candidates.filter((c) => kept.includes(c.id)).map((c) => c.id)
        this.duplicatesStatus = 'done'
      } catch (e) {
        this.error = errorInfo(e)
        this.duplicatesStatus = 'error'
      }
    },
    /** Procura pastas vazias e atalhos quebrados e reclassifica mantendo a seleção. */
    async findTidy(request: ClassifyRequest = EMPTY_CLASSIFY_REQUEST, minIdleDays = 90) {
      this.tidyStatus = 'running'
      this.error = null
      try {
        this.tidy = markRaw(await this.gateway.findTidy())
        const kept = [...this.selected]
        await this.load(request, minIdleDays)
        this.selected = this.candidates.filter((c) => kept.includes(c.id)).map((c) => c.id)
        this.tidyStatus = 'done'
      } catch (e) {
        this.error = errorInfo(e)
        this.tidyStatus = 'error'
      }
    },
    /** Remarca só os projetos pela idade mínima; o resto da seleção fica. */
    applyMinIdle(minIdleDays: number) {
      this.selected = this.candidates
        .filter((c) => (c.project === null ? this.selected.includes(c.id) : !c.blocked && isIdleEnough(c, minIdleDays)))
        .map((c) => c.id)
    },
    /** Troca a seleção (perfil aplicado); o que é dado do usuário marcado à mão fica. */
    applySelection(ids: string[]) {
      const manual = this.candidates.filter((c) => isUserData(c) && this.selected.includes(c.id)).map((c) => c.id)
      this.selected = [...ids, ...manual]
    },
    toggle(id: string) {
      this.selected = toggle(this.selected, id)
    },
    toggleTier(tier: Tier) {
      this.selected = toggleTier(this.selected, this.candidates, tier)
    },
    setTab(tab: ClassificationTab) {
      this.activeTab = tab
    },
  },
})
