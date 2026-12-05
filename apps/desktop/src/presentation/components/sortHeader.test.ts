import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import type { SortState } from '../../domain/sort'
import { SYSTEM_LANGUAGES_KEY } from '../i18n'
import AppIcon from './AppIcon.vue'
import SortHeader from './SortHeader.vue'

const globals = (languages: string[] = ['pt-BR']) => ({
  plugins: [createPinia()],
  provide: { [SYSTEM_LANGUAGES_KEY]: () => languages },
})

const gbHeader = (state: SortState<string> | null, languages?: string[]) =>
  mount(SortHeader, {
    props: { label: 'GB', sortKey: 'size', state, first: 'desc', numeric: true },
    global: globals(languages),
  })

describe('SortHeader', () => {
  it('sem coluna ativa: aria-sort none, rótulo anuncia a primeira direção e o clique emite essa direção', async () => {
    const w = gbHeader(null)
    expect(w.get('th').attributes('aria-sort')).toBe('none')
    expect(w.get('th').classes()).toContain('num')
    expect(w.get('button').text()).toContain('GB')
    expect(w.get('button').attributes('aria-label')).toBe('Ordenar GB, decrescente')
    expect(w.findComponent(AppIcon).props('name')).toBe('sortnone')
    await w.get('button').trigger('click')
    expect(w.emitted('sort')).toEqual([[{ key: 'size', dir: 'desc' }]])
  })

  it('coluna ativa descendente: aria-sort descending, ícone de descida e o clique emite crescente', async () => {
    const w = gbHeader({ key: 'size', dir: 'desc' })
    expect(w.get('th').attributes('aria-sort')).toBe('descending')
    expect(w.findComponent(AppIcon).props('name')).toBe('sortdesc')
    expect(w.get('button').attributes('aria-label')).toBe('Ordenar GB, crescente')
    await w.get('button').trigger('click')
    expect(w.emitted('sort')).toEqual([[{ key: 'size', dir: 'asc' }]])
  })

  it('coluna ativa crescente: aria-sort ascending e o clique volta à ordem original (null)', async () => {
    const w = gbHeader({ key: 'size', dir: 'asc' })
    expect(w.get('th').attributes('aria-sort')).toBe('ascending')
    expect(w.findComponent(AppIcon).props('name')).toBe('sortasc')
    expect(w.get('button').attributes('aria-label')).toBe('Ordenar GB, ordem original')
    await w.get('button').trigger('click')
    expect(w.emitted('sort')).toEqual([[null]])
  })

  it('outra coluna ativa: aria-sort none e o clique começa na primeira direção desta coluna', async () => {
    const w = gbHeader({ key: 'name', dir: 'asc' })
    expect(w.get('th').attributes('aria-sort')).toBe('none')
    expect(w.findComponent(AppIcon).props('name')).toBe('sortnone')
    await w.get('button').trigger('click')
    expect(w.emitted('sort')).toEqual([[{ key: 'size', dir: 'desc' }]])
  })

  it('rótulo acessível em inglês quando o idioma é en', () => {
    const w = gbHeader(null, ['en-US'])
    expect(w.get('button').attributes('aria-label')).toBe('Sort GB descending')
  })
})
