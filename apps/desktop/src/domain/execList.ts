// Lista compacta da execução (domínio puro). Decide o que aparece na tela de execução
// sem formatar texto: a interface traduz os contadores e rótulos.

import type { ItemStatus } from './models'

/** Estado de uma linha durante a execução: ainda não começou, em curso, ou status final. */
export type LiveState = 'queued' | 'running' | ItemStatus

/** Quantos itens `ok` recentes ficam visíveis na lista compacta em execução. */
export const RECENT_OK = 5

/** Limite de linhas visíveis antes de a lista ser compactada ou cortada na prévia. */
export const PREVIEW_LIMIT = 8

/** Conta cada estado; estados ausentes valem 0. */
export function countStates(states: readonly LiveState[]): Record<LiveState, number> {
  const counts: Record<LiveState, number> = { queued: 0, running: 0, ok: 0, partial: 0, skipped: 0, failed: 0 }
  for (const state of states) counts[state] += 1
  return counts
}

/** Mantém, na ordem original, `running`, não-`ok` e os últimos `recentOk` itens `ok`. */
export function compactRunning<T>(rows: readonly { row: T; state: LiveState }[], recentOk: number): T[] {
  const okIndexes = rows.flatMap((entry, index) => (entry.state === 'ok' ? [index] : []))
  const keepOk = new Set(okIndexes.slice(Math.max(0, okIndexes.length - recentOk)))
  const kept: T[] = []
  rows.forEach((entry, index) => {
    if (entry.state === 'queued') return
    if (entry.state === 'ok' && !keepOk.has(index)) return
    kept.push(entry.row)
  })
  return kept
}

/** Separa `ok` dos demais, mantendo a ordem original em cada grupo. */
export function splitResults<T extends { status: ItemStatus }>(items: readonly T[]): { attention: T[]; ok: T[] } {
  const attention: T[] = []
  const ok: T[] = []
  for (const item of items) {
    if (item.status === 'ok') ok.push(item)
    else attention.push(item)
  }
  return { attention, ok }
}
