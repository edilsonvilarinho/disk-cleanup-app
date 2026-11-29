import { defineStore } from 'pinia'
import { markRaw } from 'vue'
import type { MountedVolumeDto, ScanProgressDto, SpaceItemDto, SurveyDto } from '../../domain/models'
import type { SurveyRequest } from '../gateway'
import { errorInfo, type ErrorInfo } from '../../i18n/i18n'
import { useHistoryStore } from './history'

export type AsyncStatus = 'idle' | 'running' | 'done' | 'error'

export const useSurveyStore = defineStore('survey', {
  state: () => ({
    status: 'idle' as AsyncStatus,
    report: null as SurveyDto | null,
    progress: { files: 0, logicalBytes: 0 } as ScanProgressDto,
    error: null as ErrorInfo | null,
    /** Id desta varredura no histórico. */
    historyId: null as string | null,
    /** Espaço que o app não limpa; `null` até a primeira consulta. */
    systemSpace: null as SpaceItemDto[] | null,
    spaceError: null as ErrorInfo | null,
    /** Volumes montados; `null` até a primeira consulta. */
    volumes: null as MountedVolumeDto[] | null,
    /** Relatório de cada volume varrido nesta sessão (o do sistema também em `report`). */
    reports: {} as Record<string, SurveyDto>,
    /** Volume sendo varrido e a posição na fila (`k` de `n`). */
    scanning: null as { root: string; k: number; n: number } | null,
  }),
  actions: {
    async run(request: SurveyRequest) {
      this.status = 'running'
      this.error = null
      this.progress = { files: 0, logicalBytes: 0 }
      try {
        this.report = markRaw(await this.gateway.runSurvey(request, (p) => {
          this.progress = p
        }))
        this.status = 'done'
        // Toda varredura concluída entra no histórico (análise ao longo do tempo).
        this.historyId = useHistoryStore().record(this.report, request)
      } catch (e) {
        this.error = errorInfo(e)
        this.status = 'error'
      }
    },
    async loadVolumes() {
      try {
        this.volumes = markRaw(await this.gateway.listVolumes())
      } catch {
        this.volumes = []
      }
    },
    /** Varre os volumes em sequência (no mesmo disco físico, em paralelo eles
     *  disputariam a leitura). Só o do sistema tem perfil e alimenta a
     *  classificação; os outros são análise. Falha num volume não para os outros. */
    async runVolumes(roots: string[], systemRoot: string, profile: string | null, depth: 1 | 2) {
      this.status = 'running'
      this.error = null
      let failed = false
      for (const [i, root] of roots.entries()) {
        this.scanning = { root, k: i + 1, n: roots.length }
        this.progress = { files: 0, logicalBytes: 0 }
        const request = { volumeRoot: root, profile: root === systemRoot ? profile : null, depth }
        try {
          const report = markRaw(await this.gateway.runSurvey(request, (p) => {
            this.progress = p
          }))
          this.reports = { ...this.reports, [root]: report }
          const id = useHistoryStore().record(report, request)
          if (root === systemRoot) {
            this.report = report
            this.historyId = id
          }
        } catch (e) {
          failed = true
          this.error = errorInfo(e)
        }
      }
      this.scanning = null
      this.status = failed && !this.report ? 'error' : 'done'
    },
    async loadSystemSpace() {
      this.spaceError = null
      try {
        this.systemSpace = markRaw(await this.gateway.systemSpace())
      } catch (e) {
        this.spaceError = errorInfo(e)
      }
    },
  },
})
