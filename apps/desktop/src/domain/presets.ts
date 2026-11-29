// Perfis de seleção: atalhos para marcar candidatos. Um perfil só marca e
// desmarca; não muda tier, exclusão nem destino, e nunca aprova nada.
// Bloqueado e dado do usuário (arquivo, cópia, sobra, Lixeira) nunca entram.

import type { CandidateDto } from './models'
import { isIdleEnough, isSelectable, isUserData } from './selection'

export type BuiltInPreset = 'quick' | 'dev' | 'deep'
export const BUILT_IN_PRESETS: readonly BuiltInPreset[] = ['quick', 'dev', 'deep']

export interface SavedPreset {
  name: string
  ids: string[]
}

export type PresetRef = { kind: BuiltInPreset } | { kind: 'saved'; ids: readonly string[] }

const eligible = (c: CandidateDto) => isSelectable(c) && !isUserData(c)

/** Ids que o perfil marca, na ordem dos candidatos. */
export function presetSelection(preset: PresetRef, candidates: readonly CandidateDto[], minIdleDays: number): string[] {
  const keep = (c: CandidateDto): boolean => {
    if (!eligible(c)) return false
    const idleProject = c.project !== null && isIdleEnough(c, minIdleDays)
    switch (preset.kind) {
      case 'quick':
        return c.tier === 'A'
      case 'dev':
        return c.tier === 'A' || idleProject
      case 'deep':
        return c.tier === 'A' || (c.tier === 'C' && (c.project === null || idleProject))
      case 'saved':
        return preset.ids.includes(c.id)
    }
  }
  return candidates.filter(keep).map((c) => c.id)
}

/** O que um perfil salvo guarda da seleção atual: só o que pode ser reaplicado. */
export function savablePreset(selected: readonly string[], candidates: readonly CandidateDto[]): string[] {
  return candidates.filter((c) => selected.includes(c.id) && !isUserData(c)).map((c) => c.id)
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id))

/** Perfil que bate com a seleção (dado do usuário à parte): `quick` | `dev` |
 *  `deep` | `saved:<índice>` | `custom`. */
export function matchingPreset(
  selected: readonly string[],
  candidates: readonly CandidateDto[],
  minIdleDays: number,
  saved: readonly SavedPreset[],
): string {
  const current = candidates.filter((c) => eligible(c) && selected.includes(c.id)).map((c) => c.id)
  const builtIn = BUILT_IN_PRESETS.find((kind) => sameSet(presetSelection({ kind }, candidates, minIdleDays), current))
  if (builtIn) return builtIn
  const i = saved.findIndex((p) => sameSet(presetSelection({ kind: 'saved', ids: p.ids }, candidates, minIdleDays), current))
  return i >= 0 ? `saved:${i}` : 'custom'
}
