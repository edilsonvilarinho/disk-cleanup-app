import { defineStore } from 'pinia'
import type { LanguagePreference } from '../../i18n/i18n'
import type { UserRule } from '../../domain/models'
import type { ClassifyRequest } from '../gateway'
import type { ScanSchedule } from '../../domain/monitor'
import { DEFAULT_SETTINGS, MAX_PRESETS, sanitizeSettings, type LowSpaceGb, type MinIdleDays, type Settings, type ThemeMode, type TrashMinAgeDays } from '../settings'

/** Acrescenta caminho aparado; `null` se vazio ou já existente (sem diferenciar maiúsculas). */
function addPath(list: readonly string[], path: string): string[] | null {
  const value = path.trim()
  if (!value || list.some((p) => p.toLowerCase() === value.toLowerCase())) return null
  return [...list, value]
}

export const useSettingsStore = defineStore('settings', {
  state: (): Settings => ({ ...DEFAULT_SETTINGS, extraExclusions: [], projectRoots: [], userRules: [], disabledProfiles: [], selectionPresets: [] }),
  getters: {
    /** O que a classificação recebe destas Configurações. */
    classifyRequest(): ClassifyRequest {
      return {
        extraExclusions: [...this.extraExclusions],
        projectRoots: [...this.projectRoots],
        userRules: this.userRules.map((r) => ({ ...r })),
        disabledProfiles: [...this.disabledProfiles],
        findOrphans: this.findOrphans,
        trashMinAgeDays: this.trashMinAgeDays === 0 ? null : this.trashMinAgeDays,
      }
    },
  },
  actions: {
    load() {
      this.$patch(sanitizeSettings(this.settingsStorage.load()))
    },
    persist() {
      this.settingsStorage.save({
        language: this.language,
        theme: this.theme,
        extraExclusions: [...this.extraExclusions],
        defaultDepth: this.defaultDepth,
        autoUpdate: this.autoUpdate,
        betaUpdates: this.betaUpdates,
        projectRoots: [...this.projectRoots],
        minIdleDays: this.minIdleDays,
        userRules: this.userRules.map((r) => ({ ...r })),
        disabledProfiles: [...this.disabledProfiles],
        findOrphans: this.findOrphans,
        trashMinAgeDays: this.trashMinAgeDays,
        selectionPresets: this.selectionPresets.map((p) => ({ name: p.name, ids: [...p.ids] })),
        backgroundEnabled: this.backgroundEnabled,
        lowSpaceGb: this.lowSpaceGb,
        schedule: this.schedule,
        releaseNotes: this.releaseNotes,
        seenVersion: this.seenVersion,
      })
    },
    setLanguage(language: LanguagePreference) {
      this.language = language
      this.persist()
    },
    setTheme(theme: ThemeMode) {
      this.theme = theme
      this.persist()
    },
    setDefaultDepth(depth: 1 | 2) {
      this.defaultDepth = depth
      this.persist()
    },
    setAutoUpdate(enabled: boolean) {
      this.autoUpdate = enabled
      this.persist()
    },
    setBetaUpdates(enabled: boolean) {
      this.betaUpdates = enabled
      this.persist()
    },
    /** `false` se vazia ou já existente (sem diferenciar maiúsculas). */
    addExclusion(path: string): boolean {
      const next = addPath(this.extraExclusions, path)
      if (!next) return false
      this.extraExclusions = next
      this.persist()
      return true
    },
    addProjectRoot(path: string): boolean {
      const next = addPath(this.projectRoots, path)
      if (!next) return false
      this.projectRoots = next
      this.persist()
      return true
    },
    removeProjectRoot(path: string) {
      this.projectRoots = this.projectRoots.filter((p) => p !== path)
      this.persist()
    },
    /** `false` se a pasta já tem regra (sem diferenciar maiúsculas). */
    addUserRule(rule: UserRule): boolean {
      const path = rule.path.trim()
      if (!path || this.userRules.some((r) => r.path.toLowerCase() === path.toLowerCase())) return false
      this.userRules = [...this.userRules, { label: rule.label.trim(), path, tier: rule.tier }]
      this.persist()
      return true
    },
    removeUserRule(path: string) {
      this.userRules = this.userRules.filter((r) => r.path !== path)
      this.persist()
    },
    setBackgroundEnabled(enabled: boolean) {
      this.backgroundEnabled = enabled
      this.persist()
    },
    setLowSpaceGb(gb: LowSpaceGb) {
      this.lowSpaceGb = gb
      this.persist()
    },
    setSchedule(schedule: ScanSchedule) {
      this.schedule = schedule
      this.persist()
    },
    setReleaseNotes(enabled: boolean) {
      this.releaseNotes = enabled
      this.persist()
    },
    setSeenVersion(version: string) {
      if (this.seenVersion === version) return
      this.seenVersion = version
      this.persist()
    },
    setFindOrphans(enabled: boolean) {
      this.findOrphans = enabled
      this.persist()
    },
    toggleProfile(id: string) {
      this.disabledProfiles = this.disabledProfiles.includes(id)
        ? this.disabledProfiles.filter((p) => p !== id)
        : [...this.disabledProfiles, id]
      this.persist()
    },
    /** Salva (ou substitui, pelo nome) um perfil de seleção. */
    savePreset(name: string, ids: string[]): boolean {
      const clean = name.trim()
      if (!clean) return false
      const others = this.selectionPresets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase())
      if (others.length >= MAX_PRESETS) return false
      this.selectionPresets = [...others, { name: clean, ids: [...ids] }]
      this.persist()
      return true
    },
    removePreset(name: string) {
      this.selectionPresets = this.selectionPresets.filter((p) => p.name !== name)
      this.persist()
    },
    setTrashMinAgeDays(days: TrashMinAgeDays) {
      this.trashMinAgeDays = days
      this.persist()
    },
    setMinIdleDays(days: MinIdleDays) {
      this.minIdleDays = days
      this.persist()
    },
    removeExclusion(path: string) {
      this.extraExclusions = this.extraExclusions.filter((p) => p !== path)
      this.persist()
    },
  },
})
