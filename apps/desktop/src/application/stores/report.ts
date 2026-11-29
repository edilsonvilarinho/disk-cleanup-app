import { defineStore } from 'pinia'
import { markRaw } from 'vue'
import type { ReportDto, RestoreDto } from '../../domain/models'
import { errorInfo, type ErrorInfo } from '../../i18n/i18n'
import type { AsyncStatus } from './survey'

export const useReportStore = defineStore('report', {
  state: () => ({
    status: 'idle' as AsyncStatus,
    report: null as ReportDto | null,
    error: null as ErrorInfo | null,
    /** Resultado por `id` da última restauração. */
    restored: {} as Record<string, RestoreDto>,
    restoring: false,
    restoreError: null as ErrorInfo | null,
  }),
  actions: {
    async load() {
      this.status = 'running'
      this.error = null
      try {
        this.report = markRaw(await this.gateway.report())
        this.status = 'done'
      } catch (e) {
        this.report = null
        this.error = errorInfo(e)
        this.status = 'error'
      }
    },
    async restore(ids: string[]) {
      this.restoring = true
      this.restoreError = null
      try {
        const results = await this.gateway.restoreFromTrash(ids)
        this.restored = { ...this.restored, ...Object.fromEntries(results.map((r) => [r.id, r])) }
      } catch (e) {
        this.restoreError = errorInfo(e)
      } finally {
        this.restoring = false
      }
    },
  },
})
