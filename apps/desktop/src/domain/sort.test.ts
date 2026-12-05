import { describe, expect, it } from 'vitest'
import { nextSort, sortRows, type SortState, type SortValue } from './sort'

interface Row {
  id: string
  v: SortValue
}

const value = (row: Row) => row.v
const ids = (rows: readonly Row[]) => rows.map((r) => r.id)

const porNumero: Row[] = [
  { id: 'a', v: 2 },
  { id: 'b', v: 10 },
  { id: 'c', v: 1 },
]
const comNulo: Row[] = [
  { id: 'a', v: 2 },
  { id: 'b', v: null },
  { id: 'c', v: 1 },
]
const comEmpate: Row[] = [
  { id: 'a', v: 1 },
  { id: 'b', v: 1 },
  { id: 'c', v: 0 },
]
const comTexto: Row[] = [
  { id: 'a', v: 'item10' },
  { id: 'b', v: 'Item2' },
  { id: 'c', v: 'item1' },
]

describe('nextSort', () => {
  // Tabela literal de ORD-CA01 (docs/specs/16-ordenacao-tabelas/README.md).
  it.each<[SortState<string> | null, string, 'asc' | 'desc', SortState<string> | null]>([
    [null, 'size', 'desc', { key: 'size', dir: 'desc' }],
    [{ key: 'size', dir: 'desc' }, 'size', 'desc', { key: 'size', dir: 'asc' }],
    [{ key: 'size', dir: 'asc' }, 'size', 'desc', null],
    [{ key: 'size', dir: 'asc' }, 'label', 'asc', { key: 'label', dir: 'asc' }],
  ])('ciclo de %j ao clicar %s (first %s) devolve %j', (current, key, first, expected) => {
    expect(nextSort(current, key, first)).toEqual(expected)
  })
})

describe('sortRows', () => {
  // Tabela literal de ORD-CA02 (docs/specs/16-ordenacao-tabelas/README.md).
  it.each<[string, Row[], SortState<'v'> | null, string[]]>([
    ['números em ordem decrescente', porNumero, { key: 'v', dir: 'desc' }, ['b', 'a', 'c']],
    ['números em ordem crescente', porNumero, { key: 'v', dir: 'asc' }, ['c', 'a', 'b']],
    ['nulo por último na decrescente', comNulo, { key: 'v', dir: 'desc' }, ['a', 'c', 'b']],
    ['nulo por último na crescente', comNulo, { key: 'v', dir: 'asc' }, ['c', 'a', 'b']],
    ['empates mantêm a ordem de entrada', comEmpate, { key: 'v', dir: 'desc' }, ['a', 'b', 'c']],
    ['texto com numeric collator', comTexto, { key: 'v', dir: 'asc' }, ['c', 'b', 'a']],
    ['estado nulo devolve a ordem original', porNumero, null, ['a', 'b', 'c']],
  ])('%s', (_nome, rows, state, esperado) => {
    expect(ids(sortRows(rows, state, value, 'en'))).toEqual(esperado)
  })

  it('não muta a entrada, nem o array nem as linhas', () => {
    const rows = Object.freeze(porNumero.map((r) => Object.freeze({ ...r })))
    const saida = sortRows(rows, { key: 'v', dir: 'desc' }, value, 'en')
    expect(ids(saida)).toEqual(['b', 'a', 'c'])
    expect(ids(rows)).toEqual(['a', 'b', 'c'])
  })

  it('texto compara sem diferenciar caixa e mantém empate na ordem de entrada', () => {
    const rows: Row[] = [
      { id: 'x', v: 'b' },
      { id: 'y', v: 'A' },
      { id: 'z', v: 'a' },
    ]
    expect(ids(sortRows(rows, { key: 'v', dir: 'asc' }, value, 'en'))).toEqual(['y', 'z', 'x'])
  })

  // ORD-CB01: lista vazia.
  it('lista vazia devolve lista vazia', () => {
    expect(sortRows([] as Row[], { key: 'v', dir: 'desc' }, value, 'en')).toEqual([])
  })
})
