import { describe, expect, it } from 'vitest'
import type { ItemStatus } from './models'
import { PREVIEW_LIMIT, RECENT_OK, compactRunning, countStates, splitResults, type LiveState } from './execList'

/** Monta linhas `{ row, state }` a partir de pares `[nome, estado]` das tabelas da spec. */
const rowsOf = (spec: [string, LiveState][]) => spec.map(([row, state]) => ({ row, state }))

/** Monta itens `{ id, status }` a partir de pares `[id, status]` das tabelas da spec. */
const itemsOf = (spec: [string, ItemStatus][]) => spec.map(([id, status]) => ({ id, status }))

describe('contagem por estado', () => {
  it('conta cada estado presente e devolve 0 para os ausentes', () => {
    expect(countStates(['ok', 'ok', 'partial', 'running', 'queued'])).toEqual({
      queued: 1,
      running: 1,
      ok: 2,
      partial: 1,
      skipped: 0,
      failed: 0,
    })
  })

  it('devolve as seis chaves zeradas quando não há estados', () => {
    expect(countStates([])).toEqual({
      queued: 0,
      running: 0,
      ok: 0,
      partial: 0,
      skipped: 0,
      failed: 0,
    })
  })
})

describe('lista compacta da execução', () => {
  it('mantém running, não-ok e os últimos recentOk ok, na ordem original', () => {
    const rows = rowsOf([
      ['a', 'ok'],
      ['b', 'ok'],
      ['c', 'ok'],
      ['d', 'running'],
      ['e', 'queued'],
    ])
    expect(compactRunning(rows, 2)).toEqual(['b', 'c', 'd'])
  })

  it('mantém partial, failed e running e só o ok mais recente', () => {
    const rows = rowsOf([
      ['a', 'ok'],
      ['b', 'partial'],
      ['c', 'ok'],
      ['d', 'failed'],
      ['e', 'running'],
      ['f', 'queued'],
    ])
    expect(compactRunning(rows, 1)).toEqual(['b', 'c', 'd', 'e'])
  })

  it('mantém skipped e todos os ok quando recentOk excede a quantidade de ok', () => {
    const rows = rowsOf([
      ['a', 'skipped'],
      ['b', 'ok'],
      ['c', 'ok'],
    ])
    expect(compactRunning(rows, 5)).toEqual(['a', 'b', 'c'])
  })

  it('descarta todas as linhas em fila', () => {
    const rows = rowsOf([
      ['a', 'queued'],
      ['b', 'queued'],
    ])
    expect(compactRunning(rows, 5)).toEqual([])
  })
})

describe('separação entre atenção e ok', () => {
  it('separa ok dos demais mantendo a ordem em cada grupo', () => {
    const items = itemsOf([
      ['a', 'ok'],
      ['b', 'partial'],
      ['c', 'ok'],
      ['d', 'failed'],
      ['e', 'skipped'],
    ])
    const { attention, ok } = splitResults(items)
    expect(attention.map((x) => x.id)).toEqual(['b', 'd', 'e'])
    expect(ok.map((x) => x.id)).toEqual(['a', 'c'])
  })

  it('deixa atenção vazia quando todos são ok', () => {
    const items = itemsOf([['a', 'ok']])
    const { attention, ok } = splitResults(items)
    expect(attention).toEqual([])
    expect(ok.map((x) => x.id)).toEqual(['a'])
  })
})

describe('constantes da lista', () => {
  it('fixa RECENT_OK em 5 e PREVIEW_LIMIT em 8', () => {
    expect(RECENT_OK).toBe(5)
    expect(PREVIEW_LIMIT).toBe(8)
  })
})
