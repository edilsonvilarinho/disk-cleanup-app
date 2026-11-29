import { defineStore } from 'pinia'
import { errorInfo, type ErrorInfo } from '../../i18n/i18n'
import type { Settings } from '../settings'
import { backupChanges, makeBackup, mergeBackup, parseBackup, type BackupChange } from '../settingsBackup'
import { useSettingsStore } from './settings'
import { useUpdateStore } from './update'

/** Regra própria do arquivo que o núcleo recusou (pasta protegida, ampla demais...). */
export interface RefusedRule {
  path: string
  code: string
}

type BackupStatus = 'idle' | 'busy' | 'preview' | 'applied'

/** Exportar e importar as configurações. Importar mostra o que muda e só aplica
 *  com confirmação; cada regra própria passa pela mesma checagem da tela de Regras. */
export const useBackupStore = defineStore('backup', {
  state: () => ({
    status: 'idle' as BackupStatus,
    savedPath: null as string | null,
    error: null as ErrorInfo | null,
    /** Arquivo lido e já sem as regras recusadas. */
    incoming: null as Settings | null,
    exportedAt: '',
    appVersion: '',
    changes: [] as BackupChange[],
    refused: [] as RefusedRule[],
    acknowledged: false,
  }),
  actions: {
    async exportFile(now = new Date()) {
      this.error = null
      this.savedPath = null
      const settings = useSettingsStore()
      const text = makeBackup(settings.$state, useUpdateStore().version ?? '', now)
      try {
        this.savedPath = await this.exporter.saveText('json', text, `disk-cleanup-config-${now.toISOString().slice(0, 10)}.json`)
      } catch (e) {
        this.error = errorInfo(e)
      }
    },
    async importFile() {
      this.error = null
      this.savedPath = null
      this.status = 'busy'
      try {
        const text = await this.exporter.openJson()
        if (text === null) {
          this.status = 'idle'
          return
        }
        const parsed = parseBackup(text)
        if ('error' in parsed) {
          this.error = { code: `import_${parsed.error}`, params: {} }
          this.status = 'idle'
          return
        }
        const settings = useSettingsStore()
        const incoming = parsed.backup.settings
        // Exclusões valem já com as do arquivo: regra que cairia numa delas é recusada.
        const exclusions = mergeBackup(settings.$state, incoming).extraExclusions
        const refused: RefusedRule[] = []
        const fresh = incoming.userRules.filter((r) => !settings.userRules.some((c) => c.path.toLowerCase() === r.path.toLowerCase()))
        for (const rule of fresh) {
          const check = await this.gateway.checkRule(exclusions, rule.path)
          if (check.code !== 'ok') refused.push({ path: rule.path, code: check.code })
        }
        this.incoming = { ...incoming, userRules: incoming.userRules.filter((r) => !refused.some((x) => x.path === r.path)) }
        this.refused = refused
        this.changes = backupChanges(settings.$state, this.incoming)
        this.exportedAt = parsed.backup.exportedAt
        this.appVersion = parsed.backup.appVersion
        this.acknowledged = false
        this.status = 'preview'
      } catch (e) {
        this.error = errorInfo(e)
        this.status = 'idle'
      }
    },
    apply() {
      if (this.status !== 'preview' || !this.incoming || !this.acknowledged) return
      const settings = useSettingsStore()
      settings.$patch(mergeBackup(settings.$state, this.incoming))
      settings.persist()
      this.status = 'applied'
    },
    cancel() {
      this.status = 'idle'
      this.incoming = null
      this.changes = []
      this.refused = []
    },
  },
})
