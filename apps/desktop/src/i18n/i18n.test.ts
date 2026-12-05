import { describe, expect, it } from 'vitest'
import { errorInfo, intlLocale, pickText, resolveLocale, translate, translateError } from './i18n'
import { en, pt, type Messages } from './messages'

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  )
}

describe('mensagens', () => {
  it('inglês e português têm exatamente as mesmas chaves, nenhuma vazia', () => {
    expect(keys(en)).toEqual(keys(pt))
    const leaves = (m: Messages) => keys(m).map((k) => k.split('.').reduce<unknown>((o, p) => (o as never)[p], m))
    expect(leaves(pt).every((v) => typeof v === 'string' && v.length > 0)).toBe(true)
    expect(leaves(en).every((v) => typeof v === 'string' && v.length > 0)).toBe(true)
  })
})

describe('resolveLocale', () => {
  it('automático segue o primeiro idioma do sistema; pt* vira português, o resto inglês', () => {
    expect(resolveLocale('auto', ['pt-BR', 'en-US'])).toBe('pt')
    expect(resolveLocale('auto', ['pt'])).toBe('pt')
    expect(resolveLocale('auto', ['en-GB', 'pt-BR'])).toBe('en')
    expect(resolveLocale('auto', ['es-ES'])).toBe('en')
    expect(resolveLocale('auto', [])).toBe('en')
  })

  it('escolha explícita vence o sistema', () => {
    expect(resolveLocale('pt', ['en-US'])).toBe('pt')
    expect(resolveLocale('en', ['pt-BR'])).toBe('en')
  })

  it('mapeia para o locale do Intl', () => {
    expect(intlLocale('pt')).toBe('pt-BR')
    expect(intlLocale('en')).toBe('en-US')
  })
})

describe('translate', () => {
  it('busca por caminho, interpola parâmetros e devolve a chave se faltar', () => {
    expect(translate(pt, 'nav.settings')).toBe('Configurações')
    expect(translate(en, 'nav.settings')).toBe('Settings')
    expect(translate(pt, 'block.env_var', { value: 'CUDA_PATH' })).toBe('variável CUDA_PATH aponta para este caminho')
    expect(translate(en, 'block.env_var', { value: 'CUDA_PATH' })).toBe('variable CUDA_PATH points to this path')
    expect(translate(pt, 'nao.existe')).toBe('nao.existe')
    expect(translate(pt, 'nav')).toBe('nav')
    expect(translate(pt, 'common.items', {})).toBe('{n} itens')
  })

  it('escolhe o texto bilíngue do núcleo pelo idioma', () => {
    expect(pickText({ pt: 'Lixeira', en: 'Trash' }, 'pt')).toBe('Lixeira')
    expect(pickText({ pt: 'Lixeira', en: 'Trash' }, 'en')).toBe('Trash')
  })
})

describe('erros', () => {
  it('normaliza erro do núcleo, Error e texto', () => {
    expect(errorInfo({ code: 'tier_already_run', params: { tier: 'A' } })).toEqual({ code: 'tier_already_run', params: { tier: 'A' } })
    expect(errorInfo({ code: 'no_execution' })).toEqual({ code: 'no_execution', params: {} })
    expect(errorInfo(new Error('sem IPC'))).toEqual({ message: 'sem IPC' })
    expect(errorInfo('texto')).toEqual({ message: 'texto' })
    expect(errorInfo({ outro: 1 })).toEqual({ message: '[object Object]' })
  })

  it('traduz o código; código desconhecido vira mensagem genérica com o código', () => {
    expect(translateError(pt, { code: 'tier_already_run', params: { tier: 'A' } })).toBe('O tier A já foi executado nesta aprovação.')
    expect(translateError(en, { code: 'tier_already_run', params: { tier: 'A' } })).toBe('Tier A was already run in this approval.')
    expect(translateError(en, { code: 'xyz', params: {} })).toBe('Unexpected error (xyz).')
    expect(translateError(pt, { message: 'sem IPC' })).toBe('sem IPC')
  })
})

describe('profundidade explicada', () => {
  it('rótulos das opções de profundidade saem em pt e en', () => {
    expect(translate(pt, 'survey.depth1Option')).toBe('1 nível · pastas da raiz')
    expect(translate(en, 'survey.depth1Option')).toBe('1 level · root folders')
    expect(translate(pt, 'survey.depth2Option')).toBe('2 níveis · raiz e subpastas')
    expect(translate(en, 'survey.depth2Option')).toBe('2 levels · root and subfolders')
  })

  it('ajuda de 2 níveis interpola o trecho {where} como texto em pt e en', () => {
    expect(translate(pt, 'survey.depthHint2', { where: 'em C:\\' })).toBe('Mede cada pasta em C:\\ e também as subpastas de cada uma.')
    expect(translate(en, 'survey.depthHint2', { where: 'under C:\\' })).toBe("Measures each folder under C:\\ and also each one's subfolders.")
  })

  it('ajuda de 1 nível interpola o trecho {where} como texto em pt e en', () => {
    expect(translate(pt, 'survey.depthHint1', { where: 'em C:\\' })).toBe('Mede cada pasta direto em C:\\.')
    expect(translate(en, 'survey.depthHint1', { where: 'under C:\\' })).toBe('Measures each folder directly under C:\\.')
  })

  it('trecho depthWhere interpola a raiz com a preposição dentro da chave', () => {
    expect(translate(pt, 'survey.depthWhere', { root: 'C:\\' })).toBe('em C:\\')
    expect(translate(en, 'survey.depthWhere', { root: 'C:\\' })).toBe('under C:\\')
  })

  it('sem raiz conhecida a ajuda usa o fallback com preposição correta em pt e en', () => {
    expect(translate(pt, 'survey.depthHint1', { where: 'na raiz do volume' })).toBe('Mede cada pasta direto na raiz do volume.')
    expect(translate(pt, 'survey.depthHint2', { where: 'na raiz do volume' })).toBe(
      'Mede cada pasta na raiz do volume e também as subpastas de cada uma.',
    )
    expect(translate(en, 'survey.depthHint1', { where: 'under the volume root' })).toBe('Measures each folder directly under the volume root.')
    expect(translate(en, 'survey.depthHint2', { where: 'under the volume root' })).toBe(
      "Measures each folder under the volume root and also each one's subfolders.",
    )
  })

  it('texto do perfil e fallback da raiz saem em pt e en', () => {
    expect(translate(pt, 'survey.depthHintProfile')).toBe(
      'O disco inteiro é lido nos dois casos; muda só o detalhe. A pasta do usuário é sempre detalhada.',
    )
    expect(translate(en, 'survey.depthHintProfile')).toBe(
      'The whole disk is read either way; only the detail changes. Your user folder is always detailed.',
    )
    expect(translate(pt, 'survey.depthRootFallback')).toBe('na raiz do volume')
    expect(translate(en, 'survey.depthRootFallback')).toBe('under the volume root')
  })

  it('rótulos curtos depth1/depth2 continuam para o Histórico', () => {
    expect(translate(pt, 'survey.depth1')).toBe('1 nível')
    expect(translate(en, 'survey.depth1')).toBe('1 level')
    expect(translate(pt, 'survey.depth2')).toBe('2 níveis')
    expect(translate(en, 'survey.depth2')).toBe('2 levels')
  })
})
