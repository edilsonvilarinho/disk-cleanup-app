import type { CandidateDto } from './models'

/** Programa aberto que tira itens da seleção: quantos e quanto espaço. */
export interface InUseGroup {
  process: string
  count: number
  bytes: number
}

/** Agrupa por programa os candidatos bloqueados por estar em uso, na ordem em que aparecem. */
export function inUseGroups(candidates: readonly CandidateDto[]): InUseGroup[] {
  const groups = new Map<string, InUseGroup>()
  for (const c of candidates) {
    if (c.blocked?.code !== 'in_use') continue
    const group = groups.get(c.blocked.value) ?? { process: c.blocked.value, count: 0, bytes: 0 }
    group.count += 1
    group.bytes += c.sizeBytes
    groups.set(c.blocked.value, group)
  }
  return [...groups.values()]
}
