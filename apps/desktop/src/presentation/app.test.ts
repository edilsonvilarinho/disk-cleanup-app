import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent } from 'vue'
import { createMemoryHistory } from 'vue-router'
import type { ClassifyRequest, DiskCleanupGateway } from '../application/gateway'
import { backgroundPlugin, type BackgroundPort } from '../application/background'
import { exporterPlugin, type ReportExporter } from '../application/exporter'
import { gatewayPlugin } from '../application/gatewayPlugin'
import { historyPlugin, memoryHistoryStorage, type HistoryStorage } from '../application/history'
import { settingsPlugin, type Settings } from '../application/settings'
import { useClassificationStore } from '../application/stores/classification'
import { useExecutionStore } from '../application/stores/execution'
import { usePlanStore } from '../application/stores/plan'
import { useReleaseNotesStore } from '../application/stores/releaseNotes'
import { useSettingsStore } from '../application/stores/settings'
import { ThemeController } from '../application/theme'
import { updaterPlugin, type UpdaterPort } from '../application/updater'
import { fakeBackground } from '../test/fakeBackground'
import { fakeGateway } from '../test/fakeGateway'
import { fakeUpdater, updateInfo } from '../test/fakeUpdater'
import type { ItemResultDto } from '../domain/models'
import { approval, candidate, classification, report, runA, runCTrash, stepsA, survey, systemInfo } from '../test/fixtures'
import { GIB } from '../domain/format'
import { toSnapshot, type ScanSnapshot } from '../domain/history'
import type { FileDto } from '../domain/models'
import App from './App.vue'
import { SYSTEM_LANGUAGES_KEY } from './i18n'
import { volumeLabel } from './labels'
import { createAppRouter } from './router'
import { THEME_KEY, useTheme } from './theme'

interface MountOptions {
  languages?: string[]
  saved?: Partial<Settings>
  updater?: UpdaterPort
  history?: HistoryStorage
  exporter?: ReportExporter
  background?: BackgroundPort
}

function fakeExporter(overrides: Partial<ReportExporter> = {}): ReportExporter {
  return {
    print: vi.fn(async () => {}),
    renderPng: vi.fn(async () => new Uint8Array([137, 80, 78, 71])),
    savePng: vi.fn(async () => 'C:\\Users\\u\\r.png'),
    saveText: vi.fn(async (_f: 'json' | 'csv', _c: string, name: string) => `C:\\Users\\u\\${name}`),
    openJson: vi.fn(async () => null),
    ...overrides,
  }
}

async function mountApp(path: string, gateway: DiskCleanupGateway = fakeGateway(), options: MountOptions = {}) {
  const saved: Settings[] = []
  const pinia = createPinia()
  const updater = options.updater ?? fakeUpdater()
  pinia.use(gatewayPlugin(gateway))
  pinia.use(settingsPlugin({ load: () => options.saved ?? null, save: (s) => saved.push(structuredClone(s)) }))
  pinia.use(updaterPlugin(updater))
  pinia.use(historyPlugin(options.history ?? memoryHistoryStorage()))
  pinia.use(exporterPlugin(options.exporter ?? fakeExporter()))
  pinia.use(backgroundPlugin(options.background ?? fakeBackground()))
  const router = createAppRouter(createMemoryHistory())
  const apply = vi.fn()
  const theme = new ThemeController(() => true, apply)
  // Mesma ordem do main.ts: preferências carregadas antes de montar.
  createApp({}).use(pinia)
  useSettingsStore(pinia).load()
  await router.push(path)
  await router.isReady()
  const wrapper = mount(App, {
    global: {
      plugins: [pinia, router],
      provide: { [THEME_KEY]: theme, [SYSTEM_LANGUAGES_KEY]: () => options.languages ?? ['pt-BR'] },
    },
  })
  await flushPromises()
  return { wrapper, gateway, router, theme, pinia, saved, apply, updater }
}

describe('useTheme', () => {
  it('falha explicitamente sem ThemeController fornecido', () => {
    const Probe = defineComponent({ setup: () => useTheme(), render: () => null })
    expect(() => mount(Probe)).toThrow('ThemeController')
  })
})

describe('labels', () => {
  it('normaliza o volume para o plan.json', () => {
    expect(volumeLabel('C:\\')).toBe('C:')
    expect(volumeLabel('/')).toBe('/')
    expect(volumeLabel('/mnt/data/')).toBe('/mnt/data')
  })
})

describe('shell', () => {
  it('mostra as 5 etapas e o ambiente na barra de status; o tema não fica na barra lateral', async () => {
    const { wrapper } = await mountApp('/')
    // Início: só a Varredura é navegável; as demais abas ficam trancadas.
    expect(wrapper.findAll('[data-test="nav"] .flow-step')).toHaveLength(5)
    expect(wrapper.findAll('[data-test="nav"] a')).toHaveLength(1)
    expect(wrapper.get('[data-test="nav"] a[aria-current="page"]').text()).toContain('Varredura')
    expect(wrapper.get('[data-test="step-classify"]').attributes('aria-disabled')).toBe('true')
    expect(wrapper.get('[data-test="step-classify"]').attributes('title')).toContain('Varredura')
    const bar = wrapper.get('[data-test="statusbar"]')
    expect(bar.get('[data-test="env-os"]').text()).toBe('windows')
    // Catálogo igual ao sistema não se repete.
    expect(bar.find('[data-test="env-catalog"]').exists()).toBe(false)
    expect(bar.get('[data-test="sb-state"]').text()).toBe('Pronto')
    expect(bar.text()).toContain('C:\\')
    expect(bar.text()).toContain('Aprovação explícita')
    expect(wrapper.find('[data-test="theme-toggle"]').exists()).toBe(false)
    expect(wrapper.find('.sidebar .env').exists()).toBe(false)
    expect(document.documentElement.getAttribute('lang')).toBe('pt-BR')
  })

  it('a barra de status mostra o catálogo quando difere do sistema e leva a versão às Configurações', async () => {
    const systemInfo = vi.fn(async () => ({ os: 'linux', volumeRoot: '/', profile: '/home/u', catalog: 'macos', projectProfiles: [] }))
    const { wrapper, router } = await mountApp('/', fakeGateway({ systemInfo }))
    expect(wrapper.get('[data-test="env-catalog"]').text()).toContain('macos')
    await wrapper.get('[data-test="app-version"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/configuracoes/atualizacoes'))
    expect(wrapper.get('[data-test="nav-settings"]').attributes('aria-current')).toBe('page')
  })

  it('libera as abas conforme cada etapa é concluída', async () => {
    const { wrapper, router, pinia } = await mountApp('/')
    const isLink = (name: string) => wrapper.get(`[data-test="step-${name}"]`).element.tagName === 'A'
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(isLink('classify')).toBe(true)
    expect(isLink('plan')).toBe(false)

    await router.push('/classificacao')
    await flushPromises()
    expect(isLink('plan')).toBe(true)
    expect(wrapper.get('[data-test="step-survey"]').classes()).toContain('done')
    expect(isLink('execute')).toBe(false)

    usePlanStore(pinia).approval = approval
    await flushPromises()
    expect(isLink('execute')).toBe(true)
    expect(isLink('report')).toBe(false)
  })

  it('tranca o Plano quando a seleção fica vazia', async () => {
    const { wrapper } = await mountApp('/classificacao')
    for (const tier of ['A', 'C']) {
      await wrapper.get(`[data-test="tab-${tier}"]`).trigger('click')
      for (const box of wrapper.findAll('[data-test="row"] input:not([disabled])')) await box.setValue(false)
    }
    expect(wrapper.get('[data-test="step-plan"]').element.tagName).not.toBe('A')
    expect(wrapper.get('[data-test="to-plan"]').attributes('disabled')).toBeDefined()
  })

  it('mostra erro de ambiente quando o núcleo não responde', async () => {
    const { wrapper } = await mountApp('/', fakeGateway({ systemInfo: vi.fn(async () => Promise.reject(new Error('sem IPC'))) }))
    expect(wrapper.get('[data-test="env-error"]').text()).toContain('sem IPC')
  })
})

describe('Survey', () => {
  it('executa a varredura e mostra o painel do volume', async () => {
    const { wrapper, gateway } = await mountApp('/')
    expect(wrapper.find('[data-test="kpi-used"]').exists()).toBe(false)
    await wrapper.get('[data-test="depth"]').setValue('1')
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(gateway.runSurvey).toHaveBeenCalledWith({ volumeRoot: 'C:\\', profile: 'C:\\Users\\u', depth: 1 }, expect.any(Function))
    expect(wrapper.get('[data-test="kpi-used"]').text()).toContain('891,4 GB')
    expect(wrapper.get('[data-test="health"]').text()).toContain('Crítico')
    expect(wrapper.get('[data-test="roots"]').text()).toContain('Users')
    expect(wrapper.get('[data-test="profile"]').text()).toContain('AppData')
    expect(wrapper.get('[data-test="cloud"]').text()).toContain('9,1')
    expect(wrapper.get('[data-test="scan-stats"]').text()).toContain('1.284.316')
    expect(wrapper.get('[data-test="to-classify"]').attributes('href')).toContain('classificacao')
  })

  it('ajuda da profundidade: rótulos das opções, texto com a raiz e vínculo com o seletor', async () => {
    const { wrapper } = await mountApp('/')
    const select = wrapper.get('[data-test="depth"]')
    expect(select.findAll('option').map((o) => o.text())).toEqual(['2 níveis · raiz e subpastas', '1 nível · pastas da raiz'])
    expect(select.attributes('aria-describedby')).toBe('depth-hint')
    expect(wrapper.get('[data-test="depth-hint"]').attributes('id')).toBe('depth-hint')
    expect(wrapper.get('[data-test="depth-hint"]').text()).toBe(
      'Mede cada pasta em C:\\ e também as subpastas de cada uma. O disco inteiro é lido nos dois casos; muda só o detalhe. A pasta do usuário é sempre detalhada.',
    )
  })

  it('trocar para 1 nível atualiza a ajuda para o texto de 1 nível', async () => {
    const { wrapper } = await mountApp('/')
    await wrapper.get('[data-test="depth"]').setValue('1')
    expect(wrapper.get('[data-test="depth-hint"]').text()).toBe(
      'Mede cada pasta direto em C:\\. O disco inteiro é lido nos dois casos; muda só o detalhe. A pasta do usuário é sempre detalhada.',
    )
  })

  it('sem raiz conhecida a ajuda da profundidade usa "na raiz do volume"', async () => {
    const { wrapper } = await mountApp('/', fakeGateway({ systemInfo: vi.fn(async () => ({ ...systemInfo, volumeRoot: '' })) }))
    expect(wrapper.get('[data-test="depth-hint"]').text()).toBe(
      'Mede cada pasta na raiz do volume e também as subpastas de cada uma. O disco inteiro é lido nos dois casos; muda só o detalhe. A pasta do usuário é sempre detalhada.',
    )
  })

  it('o cartão do mapa troca para espaço por tipo e busca, sem varrer de novo', async () => {
    const { wrapper, gateway } = await mountApp('/')
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="view-types"]').setValue(true)
    const rows = wrapper.findAll('[data-test="type-row"]').map((r) => r.text())
    expect(rows[0]).toContain('Vídeo')
    expect(rows[0]).toContain('.mp4')
    expect(rows[1]).toContain('Código e artefatos')
    expect(rows[2]).toContain('sem extensão')

    await wrapper.get('[data-test="view-search"]').setValue(true)
    expect(wrapper.findAll('[data-test="search-row"]')).toHaveLength(2)
    await wrapper.get('[data-test="search-query"]').setValue('iso')
    expect(wrapper.findAll('[data-test="search-row"]').map((r) => r.text())).toEqual([expect.stringContaining('Win11_24H2_x64.iso')])
    await wrapper.get('[data-test="search-query"]').setValue('')
    await wrapper.get('[data-test="search-age"]').setValue('90')
    // Sem data de modificação não passa no filtro de idade.
    expect(wrapper.findAll('[data-test="search-row"]')).toHaveLength(1)
    await wrapper.get('[data-test="search-size"]').setValue('5')
    await wrapper.get('[data-test="search-age"]').setValue('0')
    expect(wrapper.findAll('[data-test="search-row"]')).toHaveLength(1)
    await wrapper.get('[data-test="search-size"]').setValue('2')
    await wrapper.get('[data-test="search-query"]').setValue('nada-disso')
    expect(wrapper.get('[data-test="search-empty"]').text()).toContain('Nada encontrado')
    await wrapper.get('[data-test="view-map"]').setValue(true)
    expect(wrapper.find('[data-test="search"]').exists()).toBe(false)
    expect(gateway.runSurvey).toHaveBeenCalledTimes(1)
  })

  it('espaço que o app não limpa: consulta ao abrir, explica e copia o comando sem executar nada', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { wrapper, gateway } = await mountApp('/')
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(gateway.systemSpace).not.toHaveBeenCalled()
    await wrapper.get('[data-test="space-toggle"]').trigger('click')
    await flushPromises()
    expect(gateway.systemSpace).toHaveBeenCalledTimes(1)
    const rows = wrapper.findAll('[data-test="space-row"]')
    expect(rows.map((r) => r.text())).toEqual([
      expect.stringContaining('Disco virtual do Docker Desktop'),
      expect.stringContaining('Arquivo de paginação'),
      expect.stringContaining('tamanho exige administrador'),
    ])
    expect(wrapper.get('[data-test="system-space"]').text()).toContain('70,0 GB')
    await rows[0]!.get('.grp-head').trigger('click')
    expect(rows[0]!.get('[data-test="space-command"]').text()).toContain('compact vdisk')
    await rows[0]!.get('[data-test="space-copy"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('docker_data.vhdx'))
    // Paginação não tem comando: só onde ajustar.
    expect(rows[1]!.find('[data-test="space-command"]').exists()).toBe(false)
    writeText.mockRejectedValueOnce(new Error('negado'))
    await rows[0]!.get('[data-test="space-copy"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="system-space"]').text()).toContain('negado')
    // Fechar e abrir de novo não consulta outra vez.
    await wrapper.get('[data-test="space-toggle"]').trigger('click')
    await wrapper.get('[data-test="space-toggle"]').trigger('click')
    expect(gateway.systemSpace).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })

  it('espaço que o app não limpa: lista vazia ou erro aparecem no cartão', async () => {
    const empty = await mountApp('/', fakeGateway({ systemSpace: vi.fn(async () => []) }))
    await empty.wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    await empty.wrapper.get('[data-test="space-toggle"]').trigger('click')
    await flushPromises()
    expect(empty.wrapper.find('[data-test="space-empty"]').exists()).toBe(true)

    const failing = await mountApp('/', fakeGateway({ systemSpace: vi.fn(async () => Promise.reject(new Error('sem acesso'))) }))
    await failing.wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    await failing.wrapper.get('[data-test="space-toggle"]').trigger('click')
    await flushPromises()
    expect(failing.wrapper.get('[data-test="system-space"]').text()).toContain('sem acesso')
  })

  it('varre outros volumes em sequência; o do sistema alimenta a classificação e os outros são análise', async () => {
    const dSurvey = { ...survey, volume: { ...survey.volume, usedBytes: 1210 * GIB, totalBytes: 1863 * GIB } }
    const runSurvey = vi.fn(async (request: { volumeRoot: string }) => (request.volumeRoot === 'D:\\' ? dSurvey : survey))
    const history = memoryHistoryStorage()
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey }), { history })
    expect(wrapper.get('[data-test="volumes"]').text()).toContain('D:\\')
    expect(wrapper.find('[data-test="volume-C"]').exists()).toBe(false)
    await wrapper.get('[data-test="volume-D"]').setValue(true)
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(runSurvey.mock.calls.map((c) => c[0])).toEqual([
      { volumeRoot: 'C:\\', profile: 'C:\\Users\\u', depth: 2 },
      { volumeRoot: 'D:\\', profile: null, depth: 2 },
    ])
    expect(history.load()).toHaveLength(2)
    expect(wrapper.get('[data-test="kpi-used"]').text()).toContain('891,4 GB')
    await wrapper.get('[data-test="view-volume-D"]').setValue(true)
    expect(wrapper.get('[data-test="kpi-used"]').text()).toContain('1.210,0 GB')
    expect(wrapper.get('[data-test="analysis-only"]').text()).toContain('usam C:\\')
    await wrapper.get('[data-test="view-volume-C"]').setValue(true)
    expect(wrapper.find('[data-test="analysis-only"]').exists()).toBe(false)
  })

  it('falha num volume extra não perde o do sistema', async () => {
    const runSurvey = vi.fn(async (request: { volumeRoot: string }) => {
      if (request.volumeRoot === 'D:\\') throw new Error('D:\\ indisponível')
      return survey
    })
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey }))
    await wrapper.get('[data-test="volume-D"]').setValue(true)
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="survey-error"]').text()).toContain('indisponível')
    expect(wrapper.get('[data-test="kpi-used"]').text()).toContain('891,4 GB')
    expect(wrapper.find('[data-test="volume-view"]').exists()).toBe(false)
  })

  it('sem lista de volumes, varre só o do sistema', async () => {
    const { wrapper } = await mountApp('/', fakeGateway({ listVolumes: vi.fn(async () => Promise.reject(new Error('x'))) }))
    expect(wrapper.find('[data-test="volumes"]').exists()).toBe(false)
  })

  it('busca mostra 10 por vez', async () => {
    const many = Array.from({ length: 23 }, (_, i) => ({ path: `C:\\f\\a${i}.bin`, bytes: (100 - i) * GIB, modified: null }))
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey: vi.fn(async () => ({ ...survey, topFiles: many })) }))
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="view-search"]').setValue(true)
    expect(wrapper.findAll('[data-test="search-row"]')).toHaveLength(10)
    await wrapper.get('[data-test="search-more"]').trigger('click')
    await wrapper.get('[data-test="search-more"]').trigger('click')
    expect(wrapper.findAll('[data-test="search-row"]')).toHaveLength(23)
    expect(wrapper.find('[data-test="search-more"]').exists()).toBe(false)
  })

  it('exporta a varredura em CSV ou JSON pelo "Salvar como"', async () => {
    const exporter = fakeExporter()
    const { wrapper } = await mountApp('/', fakeGateway(), { exporter })
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="export-survey"]').trigger('click')
    expect(wrapper.get('[data-test="export-drawer"]').text()).toContain('3 linhas')
    await wrapper.get('[data-test="export-save"]').trigger('click')
    await flushPromises()
    const saveText = exporter.saveText as ReturnType<typeof vi.fn>
    const [format, csv, name] = saveText.mock.calls[0]!
    expect(format).toBe('csv')
    expect(name).toMatch(/^varredura-C-\d{4}-\d{2}-\d{2}\.csv$/)
    expect((csv as string).split('\r\n')[0]).toBe('caminho;bytes;modificado')
    expect(csv).toContain('"C:\\Users\\u";')
    expect(wrapper.get('[data-test="export-saved"]').text()).toContain('varredura-C-')

    await wrapper.get('[data-test="export-json"]').setValue(true)
    await wrapper.get('[data-test="export-files"]').setValue(true)
    await wrapper.get('[data-test="export-save"]').trigger('click')
    await flushPromises()
    const json = JSON.parse(saveText.mock.calls[1]![1] as string)
    expect(json.items[0]).toMatchObject({ bytes: 5.8 * GIB })

    saveText.mockRejectedValueOnce({ code: 'export_write', params: { detail: 'disco cheio' } })
    await wrapper.get('[data-test="export-save"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="export-drawer"]').text()).toContain('disco cheio')
    await wrapper.get('[data-test="export-drawer"] .drawer-scrim').trigger('click')
    expect(wrapper.find('[data-test="export-drawer"]').exists()).toBe(false)
    await wrapper.get('[data-test="export-survey"]').trigger('click')
    await wrapper.get('[data-test="export-level1"]').setValue(true)
    expect(wrapper.get('[data-test="export-drawer"]').text()).toContain('2 linhas')
    await wrapper.get('[data-test="export-close"]').trigger('click')
    expect(wrapper.find('[data-test="export-drawer"]').exists()).toBe(false)
  })

  it('mostra o progresso enquanto varre: contadores, tempo decorrido e ritmo', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    let finish: (v: typeof survey) => void = () => {}
    let progress: (p: { files: number; logicalBytes: number }) => void = () => {}
    const runSurvey = vi.fn((_r, onProgress) => {
      progress = onProgress
      onProgress({ files: 20_000, logicalBytes: 5 * 1024 ** 3 })
      return new Promise<typeof survey>((resolve) => (finish = resolve))
    })
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey }))
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    const card = () => wrapper.get('[data-test="survey-progress"]')
    expect(card().text()).toContain('20.000')
    expect(card().text()).toContain('Varrendo C:\\')
    expect(wrapper.get('[data-test="sb-state"]').text()).toBe('Varrendo C:\\ · 20.000 arquivos')
    expect(wrapper.get('[data-test="start-survey"]').attributes('disabled')).toBeDefined()
    progress({ files: 70_000, logicalBytes: 9 * 1024 ** 3 })
    vi.advanceTimersByTime(500)
    await flushPromises()
    // 50.000 arquivos em 0,5 s = 100.000 arquivos/s.
    expect(wrapper.get('[data-test="scan-rate"]').text()).toBe('100.000')
    vi.advanceTimersByTime(1500)
    await flushPromises()
    expect(wrapper.get('[data-test="scan-clock"]').text()).toBe('00:02')
    finish(survey)
    await flushPromises()
    expect(wrapper.find('[data-test="survey-progress"]').exists()).toBe(false)
    vi.useRealTimers()
  })

  it('classifica a saúde do volume e omite seções vazias', async () => {
    const healthy = {
      ...survey,
      volume: { ...survey.volume, health: 'healthy' as const },
      cloud: [],
      profile: [],
    }
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey: vi.fn(async () => healthy) }))
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="health"]').text()).toContain('Saudável')
    expect(wrapper.find('[data-test="cloud"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="profile"]').exists()).toBe(false)

    const warning = { ...healthy, volume: { ...healthy.volume, health: 'warning' as const } }
    const second = await mountApp('/', fakeGateway({ runSurvey: vi.fn(async () => warning) }))
    await second.wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(second.wrapper.get('[data-test="health"]').text()).toContain('Atenção')
  })

  it('mostra falha da varredura', async () => {
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey: vi.fn(async () => Promise.reject(new Error('sem acesso'))) }))
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="survey-error"]').text()).toContain('sem acesso')
  })

  it('não inicia sem informações do sistema', async () => {
    const { wrapper, gateway } = await mountApp('/', fakeGateway({ systemInfo: vi.fn(async () => Promise.reject(new Error('x'))) }))
    expect(wrapper.get('[data-test="start-survey"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    expect(gateway.runSurvey).not.toHaveBeenCalled()
  })

  // Ordenação da busca e das pastas de nuvem (ORD-CA06, ORD-CA07, ORD-CB03). Arquivos: nome, GB, modificado (s).
  const SEARCH_FILES: Array<[string, number, number | null]> = [
    ['zeta.iso', 3, 1_700_000_000],
    ['alfa.iso', 1, null],
    ['beta.iso', 4, 1_600_000_000],
    ['gama.iso', 2, 1_650_000_000],
    ['delta.iso', 6, 1_690_000_000],
    ['epsilon.iso', 5, null],
    ['teta.iso', 8, 1_500_000_000],
    ['iota.iso', 1, 1_720_000_000],
    ['kappa.iso', 4, 1_710_000_000],
    ['lambda.iso', 3, 1_580_000_000],
    ['mu.iso', 2, null],
    ['nu.iso', 9, 1_400_000_000],
  ]
  // Ordem da varredura (GB desc, empates na ordem de entrada) e as demais ordens esperadas.
  const BY_GB_DESC = ['nu.iso', 'teta.iso', 'delta.iso', 'epsilon.iso', 'beta.iso', 'kappa.iso', 'zeta.iso', 'lambda.iso', 'gama.iso', 'mu.iso', 'alfa.iso', 'iota.iso']
  const BY_GB_ASC = ['alfa.iso', 'iota.iso', 'gama.iso', 'mu.iso', 'zeta.iso', 'lambda.iso', 'beta.iso', 'kappa.iso', 'epsilon.iso', 'delta.iso', 'teta.iso', 'nu.iso']
  const BY_NAME_ASC = ['alfa.iso', 'beta.iso', 'delta.iso', 'epsilon.iso', 'gama.iso', 'iota.iso', 'kappa.iso', 'lambda.iso', 'mu.iso', 'nu.iso', 'teta.iso', 'zeta.iso']
  const BY_NAME_DESC = ['zeta.iso', 'teta.iso', 'nu.iso', 'mu.iso', 'lambda.iso', 'kappa.iso', 'iota.iso', 'gama.iso', 'epsilon.iso', 'delta.iso', 'beta.iso', 'alfa.iso']
  // Desconhecidos (null) mantêm a ordem por GB da busca (epsilon 5, mu 2, alfa 1), nas duas direções.
  const BY_MODIFIED_DESC = ['iota.iso', 'kappa.iso', 'zeta.iso', 'delta.iso', 'gama.iso', 'beta.iso', 'lambda.iso', 'teta.iso', 'nu.iso', 'epsilon.iso', 'mu.iso', 'alfa.iso']
  const BY_MODIFIED_ASC = ['nu.iso', 'teta.iso', 'lambda.iso', 'beta.iso', 'gama.iso', 'delta.iso', 'zeta.iso', 'kappa.iso', 'iota.iso', 'epsilon.iso', 'mu.iso', 'alfa.iso']

  /** Busca com 12 arquivos (mais que a página de 10) e a ordem visível das linhas. */
  async function searchView() {
    const files: FileDto[] = SEARCH_FILES.map(([name, gb, modified]) => ({ path: `C:\\f\\${name}`, bytes: gb * GIB, modified }))
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey: vi.fn(async () => ({ ...survey, topFiles: files })) }))
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="view-search"]').setValue(true)
    return {
      wrapper,
      order: () => wrapper.findAll('[data-test="search-row"]').map((r) => r.get('.path').text().replace('C:\\f\\', '')),
      click: (key: string) => wrapper.get(`[data-test="sort-${key}"] button`).trigger('click'),
      more: () => wrapper.get('[data-test="search-more"]').trigger('click'),
    }
  }

  it('busca: GB ascendente mostra os menores antes do "Mostrar mais" e segue a coluna na lista inteira (ORD-CA06, ORD-CB03)', async () => {
    const s = await searchView()
    expect(s.order()).toEqual(BY_GB_DESC.slice(0, 10))
    await s.click('gb')
    expect(s.wrapper.get('[data-test="sort-gb"]').attributes('aria-sort')).toBe('descending')
    expect(s.order()).toEqual(BY_GB_DESC.slice(0, 10))
    await s.click('gb')
    expect(s.wrapper.get('[data-test="sort-gb"]').attributes('aria-sort')).toBe('ascending')
    expect(s.order()).toEqual(['alfa.iso', 'iota.iso', 'gama.iso', 'mu.iso', 'zeta.iso', 'lambda.iso', 'beta.iso', 'kappa.iso', 'epsilon.iso', 'delta.iso'])
    await s.more()
    expect(s.order()).toEqual(BY_GB_ASC)
    expect(s.wrapper.find('[data-test="search-more"]').exists()).toBe(false)
  })

  it('busca: terceiro clique em GB devolve a ordem da varredura (ORD-RN01)', async () => {
    const s = await searchView()
    await s.click('gb')
    await s.click('gb')
    await s.click('gb')
    expect(s.wrapper.get('[data-test="sort-gb"]').attributes('aria-sort')).toBe('none')
    await s.more()
    expect(s.order()).toEqual(BY_GB_DESC)
  })

  it('busca: Arquivo ordena por nome, primeiro ascendente e depois descendente (ORD-CA06)', async () => {
    const s = await searchView()
    await s.click('file')
    expect(s.order()).toEqual(BY_NAME_ASC.slice(0, 10))
    await s.more()
    expect(s.order()).toEqual(BY_NAME_ASC)
    await s.click('file')
    expect(s.wrapper.get('[data-test="sort-file"]').attributes('aria-sort')).toBe('descending')
    expect(s.order()).toEqual(BY_NAME_DESC)
  })

  it('busca: Modificado ordena por data e deixa os desconhecidos (null) por último nas duas direções (ORD-CA06, ORD-RN04)', async () => {
    const s = await searchView()
    await s.click('modified')
    expect(s.order()).toEqual(BY_MODIFIED_DESC.slice(0, 10))
    await s.more()
    expect(s.order()).toEqual(BY_MODIFIED_DESC)
    await s.click('modified')
    expect(s.wrapper.get('[data-test="sort-modified"]').attributes('aria-sort')).toBe('ascending')
    expect(s.order()).toEqual(BY_MODIFIED_ASC)
  })

  /** Pasta de nuvem: lógico, real e placeholder em GB. */
  const cloudEntry = (name: string, logicalGb: number, realGb: number, placeholderGb: number) => ({
    key: [name],
    name,
    logicalBytes: logicalGb * GIB,
    allocatedBytes: realGb * GIB,
    placeholderBytes: placeholderGb * GIB,
    files: 1,
    isCloud: true,
  })
  // Ordem de entrada: OneDrive, Dropbox, Google Drive (diferente de qualquer ordem esperada).
  const CLOUD = [cloudEntry('OneDrive', 60, 9, 10), cloudEntry('Dropbox', 20, 5, 15), cloudEntry('Google Drive', 40, 12, 28)]

  async function cloudView() {
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey: vi.fn(async () => ({ ...survey, cloud: CLOUD })) }))
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    return {
      wrapper,
      order: () => wrapper.findAll('[data-test="cloud"] tbody tr').map((r) => r.findAll('td')[0]!.text()),
      click: (key: string) => wrapper.get(`[data-test="sort-${key}"] button`).trigger('click'),
    }
  }

  it('nuvem: Pasta ordena por nome nas duas direções e volta à ordem da varredura (ORD-CA07)', async () => {
    const c = await cloudView()
    expect(c.order()).toEqual(['OneDrive', 'Dropbox', 'Google Drive'])
    await c.click('folder')
    expect(c.order()).toEqual(['Dropbox', 'Google Drive', 'OneDrive'])
    await c.click('folder')
    expect(c.order()).toEqual(['OneDrive', 'Google Drive', 'Dropbox'])
    await c.click('folder')
    expect(c.order()).toEqual(['OneDrive', 'Dropbox', 'Google Drive'])
  })

  it('nuvem: Lógico, Real e Placeholder ordenam por GB, primeiro descendente (ORD-CA07)', async () => {
    const c = await cloudView()
    await c.click('logical')
    expect(c.order()).toEqual(['OneDrive', 'Google Drive', 'Dropbox'])
    await c.click('logical')
    expect(c.order()).toEqual(['Dropbox', 'Google Drive', 'OneDrive'])
    await c.click('real')
    expect(c.order()).toEqual(['Google Drive', 'OneDrive', 'Dropbox'])
    await c.click('real')
    expect(c.order()).toEqual(['Dropbox', 'OneDrive', 'Google Drive'])
    await c.click('placeholder')
    expect(c.order()).toEqual(['Google Drive', 'Dropbox', 'OneDrive'])
    await c.click('placeholder')
    expect(c.order()).toEqual(['OneDrive', 'Dropbox', 'Google Drive'])
  })

  it('busca e nuvem guardam estados de ordenação separados (ORD-CA06, ORD-CA07)', async () => {
    const files: FileDto[] = SEARCH_FILES.map(([name, gb, modified]) => ({ path: `C:\\f\\${name}`, bytes: gb * GIB, modified }))
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey: vi.fn(async () => ({ ...survey, topFiles: files, cloud: CLOUD })) }))
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="view-search"]').setValue(true)
    await wrapper.get('[data-test="sort-gb"] button').trigger('click')
    await wrapper.get('[data-test="sort-gb"] button').trigger('click')
    await wrapper.get('[data-test="sort-real"] button').trigger('click')
    expect(wrapper.get('[data-test="sort-gb"]').attributes('aria-sort')).toBe('ascending')
    expect(wrapper.get('[data-test="sort-real"]').attributes('aria-sort')).toBe('descending')
    expect(wrapper.get('[data-test="sort-folder"]').attributes('aria-sort')).toBe('none')
    expect(wrapper.findAll('[data-test="search-row"]').map((r) => r.get('.path').text())[0]).toBe('C:\\f\\alfa.iso')
    expect(wrapper.findAll('[data-test="cloud"] tbody tr').map((r) => r.findAll('td')[0]!.text())[0]).toBe('Google Drive')
  })
})

describe('Classificação', () => {
  it('carrega ao abrir, lista por tier e recalcula o total ao marcar', async () => {
    const { wrapper, gateway } = await mountApp('/classificacao')
    expect(gateway.classify).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-test="tab-A"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.findAll('[data-test="row"]')).toHaveLength(2)
    expect(wrapper.get('[data-test="row"]').text()).toContain('npm cache clean --force')
    expect(wrapper.get('[data-test="total"]').text()).toContain('25,4 GB')

    await wrapper.get('[data-test="row"] input[type="checkbox"]').setValue(false)
    expect(wrapper.get('[data-test="total"]').text()).toContain('19,0 GB')
    await wrapper.get('[data-test="toggle-tier"]').trigger('click')
    expect(wrapper.get('[data-test="total"]').text()).toContain('25,4 GB')
  })

  it('mostra bloqueados desabilitados, exclusões e regras ignoradas', async () => {
    const { wrapper } = await mountApp('/classificacao')
    await wrapper.get('[data-test="tab-C"]').trigger('click')
    const rows = wrapper.findAll('[data-test="row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('re-download')
    expect(rows[1]!.get('input').attributes('disabled')).toBeDefined()
    expect(rows[1]!.text()).toContain('CUDA_PATH')

    await wrapper.get('[data-test="tab-X"]').trigger('click')
    expect(wrapper.get('[data-test="exclusions"]').text()).toContain('C:\\Windows\\Installer')
    expect(wrapper.find('[data-test="toggle-tier"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="skipped"]').text()).toContain('yarn-cache')
    expect(wrapper.get('[data-test="to-plan"]').attributes('href')).toContain('plano')
  })

  it('reclassifica sob demanda', async () => {
    const { wrapper, gateway } = await mountApp('/classificacao')
    await wrapper.get('[data-test="reclassify"]').trigger('click')
    await flushPromises()
    expect(gateway.classify).toHaveBeenCalledTimes(2)
  })

  it('ordena por GB em ciclo (decrescente, crescente, ordem original), mantém a ordem ao trocar de aba e não mexe na seleção (ORD-CA04)', async () => {
    const sized = {
      ...classification,
      candidates: [candidate('a-09', 'A', 0.9), candidate('a-83', 'A', 8.3), candidate('a-16', 'A', 1.6), candidate('c-05', 'C', 0.5)],
    }
    const { wrapper, pinia } = await mountApp('/classificacao', fakeGateway({ classify: vi.fn(async () => sized) }))
    const store = useClassificationStore(pinia)
    const labels = () => wrapper.findAll('[data-test="row"] label').map((l) => l.text())
    const sizeHeader = wrapper.find('[data-test="sort-size"]')
    expect(sizeHeader.exists()).toBe(true)
    const selectedBefore = [...store.selected]
    expect(labels()).toEqual(['Rótulo a-09', 'Rótulo a-83', 'Rótulo a-16'])

    await sizeHeader.get('button').trigger('click')
    expect(labels()).toEqual(['Rótulo a-83', 'Rótulo a-16', 'Rótulo a-09'])
    expect(sizeHeader.attributes('aria-sort')).toBe('descending')

    await sizeHeader.get('button').trigger('click')
    expect(labels()).toEqual(['Rótulo a-09', 'Rótulo a-16', 'Rótulo a-83'])
    expect(sizeHeader.attributes('aria-sort')).toBe('ascending')

    await sizeHeader.get('button').trigger('click')
    expect(labels()).toEqual(['Rótulo a-09', 'Rótulo a-83', 'Rótulo a-16'])
    expect(sizeHeader.attributes('aria-sort')).toBe('none')

    await sizeHeader.get('button').trigger('click')
    await wrapper.get('[data-test="tab-C"]').trigger('click')
    expect(labels()).toEqual(['Rótulo c-05'])
    await wrapper.get('[data-test="tab-A"]').trigger('click')
    expect(labels()).toEqual(['Rótulo a-83', 'Rótulo a-16', 'Rótulo a-09'])
    expect(store.selected).toEqual(selectedBefore)
  })

  it('mostra tier sem candidatos', async () => {
    const { wrapper } = await mountApp('/classificacao')
    await wrapper.get('[data-test="tab-B"]').trigger('click')
    expect(wrapper.get('[data-test="tier-empty"]').text()).toContain('Nenhum candidato')
  })

  it('mostra falha e permite tentar de novo', async () => {
    const classify = vi.fn().mockRejectedValueOnce(new Error('catálogo inválido')).mockResolvedValue(classification)
    const { wrapper } = await mountApp('/classificacao', fakeGateway({ classify }))
    expect(wrapper.get('[data-test="classify-error"]').text()).toContain('catálogo inválido')
    await wrapper.get('[data-test="retry"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-test="row"]')).toHaveLength(2)
  })

  it('agrupa os itens com programa aberto num aviso e reclassifica em "Verificar de novo"', async () => {
    const chrome = { code: 'in_use' as const, value: 'chrome.exe' }
    const open = {
      ...classification,
      candidates: [
        ...classification.candidates,
        candidate('chrome-cache', 'A', 1.4, { blocked: chrome }),
        candidate('chrome-code', 'A', 0.5, { blocked: chrome }),
      ],
    }
    const classify = vi.fn().mockResolvedValueOnce(open).mockResolvedValue(classification)
    const { wrapper } = await mountApp('/classificacao', fakeGateway({ classify }))
    const notice = wrapper.get('[data-test="in-use"]')
    expect(notice.text()).toContain('chrome.exe aberto: 2 itens (1,9 GB) fora da seleção')
    const rows = wrapper.findAll('[data-test="row"]')
    expect(rows[2]!.get('input').attributes('disabled')).toBeDefined()
    expect(rows[2]!.text()).toContain('chrome.exe está aberto')

    await wrapper.get('[data-test="recheck-in-use"]').trigger('click')
    await flushPromises()
    expect(classify).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-test="in-use"]').exists()).toBe(false)
  })

  it('itens antigos da Lixeira vêm desmarcados, apagam de vez e a idade é escolhida na própria linha', async () => {
    const trash = candidate('trash-old', 'C', 6.2, { kind: 'trash', target: '30', origin: 'trash', risk: 'low' })
    const withTrash = { ...classification, candidates: [...classification.candidates, trash] }
    const classify = vi.fn(async (_request: ClassifyRequest) => withTrash)
    const { wrapper, saved } = await mountApp('/classificacao', fakeGateway({ classify }))
    expect(classify.mock.calls[0]![0].trashMinAgeDays).toBe(30)
    await wrapper.get('[data-test="tab-C"]').trigger('click')
    const row = wrapper.findAll('[data-test="row"]').find((r) => r.text().includes('Rótulo trash-old'))!
    expect((row.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)
    expect(row.text()).toContain('definitivo')
    // "Marcar tier inteiro" não leva a Lixeira junto.
    await wrapper.get('[data-test="toggle-tier"]').trigger('click')
    await wrapper.get('[data-test="toggle-tier"]').trigger('click')
    expect((row.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)

    await row.get('[data-test="trash-age"]').setValue('90')
    await flushPromises()
    expect(saved.at(-1)!.trashMinAgeDays).toBe(90)
    expect(classify).toHaveBeenCalledTimes(2)
    expect(classify.mock.calls[1]![0].trashMinAgeDays).toBe(90)
  })

  it('perfis de seleção marcam por regra, reconhecem a seleção e podem ser salvos e excluídos', async () => {
    const withProject = {
      ...classification,
      candidates: [...classification.candidates, candidate('project:D:\\old\\node_modules', 'C', 2, { origin: 'project', project: 'D:\\old', idleDays: 400 })],
    }
    const { wrapper, saved } = await mountApp('/classificacao', fakeGateway({ classify: vi.fn(async () => withProject) }))
    const preset = () => (wrapper.get('[data-test="preset"]').element as HTMLSelectElement).value
    expect(preset()).toBe('deep')
    await wrapper.get('[data-test="preset"]').setValue('quick')
    expect(wrapper.get('[data-test="total"]').text()).toContain('11,2 GB')
    expect(preset()).toBe('quick')
    expect(wrapper.get('[data-test="preset-hint"]').text()).toContain('Só o tier A')
    await wrapper.get('[data-test="preset"]').setValue('dev')
    expect(wrapper.get('[data-test="total"]').text()).toContain('13,2 GB')

    // Mexer à mão vira "personalizada"; salvar guarda e reconhece.
    await wrapper.get('[data-test="row"] input[type="checkbox"]').setValue(false)
    expect(preset()).toBe('custom')
    await wrapper.get('[data-test="preset-save"] input').setValue(' Notebook ')
    await wrapper.get('[data-test="preset-save"]').trigger('submit')
    expect(saved.at(-1)!.selectionPresets).toEqual([{ name: 'Notebook', ids: ['nvidia-dxcache', 'project:D:\\old\\node_modules'] }])
    expect(preset()).toBe('saved:0')
    await wrapper.get('[data-test="preset"]').setValue('deep')
    await wrapper.get('[data-test="preset"]').setValue('saved:0')
    expect(wrapper.get('[data-test="total"]').text()).toContain('6,8 GB')
    await wrapper.get('[data-test="preset-remove"]').trigger('click')
    expect(saved.at(-1)!.selectionPresets).toEqual([])
    expect(preset()).toBe('custom')
  })

  it('mostra carregamento enquanto classifica', async () => {
    const classify = vi.fn(() => new Promise<typeof classification>(() => {}))
    const { wrapper } = await mountApp('/classificacao', fakeGateway({ classify }))
    expect(wrapper.find('[data-test="classify-loading"]').exists()).toBe(true)
    expect(wrapper.get('[data-test="sb-state"]').text()).toBe('Classificando…')
  })
})

describe('Plano', () => {
  it('pede a classificação antes de montar o plano', async () => {
    const { wrapper, gateway } = await mountApp('/plano')
    expect(wrapper.get('[data-test="plan-empty"]').text()).toContain('Classificação')
    expect(gateway.buildPlan).not.toHaveBeenCalled()
  })

  it('monta o plano com a seleção atual e copia o plan.json', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { wrapper, gateway, router } = await mountApp('/classificacao')
    await router.push('/plano')
    await flushPromises()
    expect(gateway.buildPlan).toHaveBeenCalledWith('C:', ['npm-cache', 'nvidia-dxcache', 'gradle-caches'])
    expect(wrapper.get('[data-test="plan-tiers"]').text()).toContain('Cache')
    expect(wrapper.get('[data-test="plan-items"]').text()).toContain('Rótulo gradle-caches')
    // Grupos por tier começam recolhidos; abrir um e depois "expandir/recolher todos".
    const groups = wrapper.findAll('[data-test="plan-group"]')
    expect(groups.every((g) => g.attributes('data-open') === 'false')).toBe(true)
    await groups[0]!.get('button').trigger('click')
    expect(groups[0]!.attributes('data-open')).toBe('true')
    await wrapper.get('[data-test="toggle-groups"]').trigger('click')
    expect(wrapper.findAll('[data-test="plan-group"]').every((g) => g.attributes('data-open') === 'true')).toBe(true)
    expect(wrapper.get('[data-test="toggle-groups"]').text()).toBe('Recolher todos')
    await wrapper.get('[data-test="toggle-groups"]').trigger('click')
    expect(wrapper.findAll('[data-test="plan-group"]').every((g) => g.attributes('data-open') === 'false')).toBe(true)
    // plan.json fica numa gaveta: abre, fecha pelo botão e pelo Esc.
    expect(wrapper.find('[data-test="plan-json"]').exists()).toBe(false)
    await wrapper.get('[data-test="open-json"]').trigger('click')
    expect(wrapper.get('[data-test="plan-json"]').text()).toContain('"volume": "C:"')
    await wrapper.get('[data-test="close-json"]').trigger('click')
    expect(wrapper.find('[data-test="json-drawer"]').exists()).toBe(false)
    await wrapper.get('[data-test="open-json"]').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await flushPromises()
    expect(wrapper.find('[data-test="json-drawer"]').exists()).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.find('[data-test="json-drawer"]').exists()).toBe(false)
    await wrapper.get('[data-test="open-json"]').trigger('click')
    await wrapper.get('[data-test="copy-json"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalled()
    expect(wrapper.get('[data-test="copy-status"]').text()).toBe('Copiado')

    writeText.mockRejectedValueOnce(new Error('negado'))
    await wrapper.get('[data-test="copy-json"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="copy-status"]').text()).toContain('negado')
    vi.unstubAllGlobals()
  })

  it('mostra erro ao montar o plano', async () => {
    const { wrapper, router } = await mountApp(
      '/classificacao',
      fakeGateway({ buildPlan: vi.fn(async () => Promise.reject(new Error('nenhum item selecionado'))) }),
    )
    await router.push('/plano')
    await flushPromises()
    expect(wrapper.get('[data-test="plan-error"]').text()).toContain('nenhum item selecionado')
  })
})

describe('Projetos na Classificação', () => {
  it('mostra a idade, filtra por idade mínima e guarda a escolha', async () => {
    const project = (name: string, idle: number | null) =>
      candidate(`project:D:\\dev\\${name}\\node_modules`, 'C', 1, { origin: 'project', project: `D:\\dev\\${name}`, idleDays: idle, label: { pt: `${name} · node_modules`, en: `${name} · node_modules` } })
    const withProjects = { ...classification, candidates: [...classification.candidates, project('loja', 412), project('novo', 0), project('x', null)] }
    const { wrapper, saved } = await mountApp('/classificacao', fakeGateway({ classify: vi.fn(async () => withProjects) }))
    await wrapper.get('[data-test="tab-C"]').trigger('click')
    const rows = () => wrapper.findAll('[data-test="row"]').filter((r) => r.text().includes('node_modules'))
    expect(rows()[0]!.text()).toContain('sem atividade há 412 dias')
    expect(rows()[1]!.text()).toContain('atividade hoje')
    expect(rows()[2]!.text()).toContain('idade desconhecida')
    const checked = () => rows().map((r) => (r.get('input').element as HTMLInputElement).checked)
    expect(checked()).toEqual([true, false, false])
    await wrapper.get('[data-test="min-idle"]').setValue('30')
    expect(saved.at(-1)!.minIdleDays).toBe(30)
    expect(checked()).toEqual([true, false, false])
    await wrapper.get('[data-test="min-idle"]').setValue('365')
    expect(checked()).toEqual([true, false, false])
    // tier sem projetos não mostra o filtro
    await wrapper.get('[data-test="tab-A"]').trigger('click')
    expect(wrapper.find('[data-test="min-idle"]').exists()).toBe(false)
  })
})

describe('Monitoramento', () => {
  it('avisa uma vez quando o livre está abaixo do limite; limite desligado nem mede', async () => {
    const background = fakeBackground({ volumeUsage: vi.fn(async () => ({ ...survey.volume, freeBytes: 10 * GIB })) })
    await mountApp('/', fakeGateway(), { background, saved: { lowSpaceGb: 15 } })
    await flushPromises()
    expect(background.notify).toHaveBeenCalledTimes(1)
    expect(vi.mocked(background.notify).mock.calls[0]![0]).toBe('Pouco espaço em C:\\')
    expect(vi.mocked(background.notify).mock.calls[0]![1]).toContain('10,0 GB livres (limite 15 GB)')

    const off = fakeBackground()
    await mountApp('/', fakeGateway(), { background: off, saved: { lowSpaceGb: 0 } })
    await flushPromises()
    expect(off.volumeUsage).not.toHaveBeenCalled()
  })

  it('falha ao medir não derruba o app nem avisa', async () => {
    const background = fakeBackground({ volumeUsage: vi.fn(async () => Promise.reject(new Error('sem volume'))) })
    const { wrapper } = await mountApp('/', fakeGateway(), { background })
    await flushPromises()
    expect(background.notify).not.toHaveBeenCalled()
    expect(wrapper.find('[data-test="statusbar"]').exists()).toBe(true)
  })

  it('varredura agendada roda sem varredura anterior e mostra a próxima na barra', async () => {
    const { wrapper, gateway } = await mountApp('/', fakeGateway(), { saved: { schedule: 'weekly' } })
    await flushPromises()
    expect(gateway.runSurvey).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-test="sb-next-scan"]').text()).toContain('Próxima varredura')
    const quiet = await mountApp('/', fakeGateway())
    await flushPromises()
    expect(quiet.gateway.runSurvey).not.toHaveBeenCalled()
    expect(quiet.wrapper.find('[data-test="sb-next-scan"]').exists()).toBe(false)
  })

  it('bandeja e "Varrer agora": liga com os textos traduzidos e varre só lendo', async () => {
    const background = fakeBackground()
    const { wrapper, gateway, router, saved } = await mountApp('/configuracoes/monitoramento', fakeGateway(), { background })
    await flushPromises()
    expect(wrapper.get('[data-test="never-auto"]').text()).toContain('nunca')
    await wrapper.get('[data-test="bg-tray"] input').setValue(true)
    await flushPromises()
    expect(background.setBackground).toHaveBeenLastCalledWith(true, expect.objectContaining({ open: 'Abrir Disk Cleanup', quit: 'Sair' }))
    expect(saved.at(-1)!.backgroundEnabled).toBe(true)
    await wrapper.get('[data-test="low-space"]').setValue('25')
    expect(saved.at(-1)!.lowSpaceGb).toBe(25)
    await wrapper.get('[data-test="schedule"]').setValue('daily')
    expect(saved.at(-1)!.schedule).toBe('daily')
    background.trayScan()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
    expect(gateway.runSurvey).toHaveBeenCalled()
  })

  it('com a bandeja ligada nas preferências, liga ao abrir', async () => {
    const background = fakeBackground({ setBackground: vi.fn(async () => Promise.reject(new Error('sem bandeja'))) })
    await mountApp('/', fakeGateway(), { background, saved: { backgroundEnabled: true } })
    await flushPromises()
    expect(background.setBackground).toHaveBeenCalledWith(true, expect.objectContaining({ scan: 'Varrer agora (somente leitura)' }))
  })
})

describe('Duplicados na Classificação', () => {
  it('procura sob demanda, mostra as etapas e oferece a cópia sem marcar', async () => {
    const dup = candidate('dup:C:\\Users\\u\\b.zip', 'D', 2, {
      origin: 'duplicate',
      label: { pt: 'b.zip', en: 'b.zip' },
      note: { pt: 'cópia de C:\\Users\\u\\a.zip', en: 'copy of C:\\Users\\u\\a.zip' },
    })
    const classify = vi
      .fn()
      .mockResolvedValueOnce(classification)
      .mockResolvedValueOnce({ ...classification, candidates: [...classification.candidates, dup] })
    const { wrapper, gateway } = await mountApp('/classificacao', fakeGateway({ classify }))
    await wrapper.get('[data-test="tab-A"]').trigger('click')
    expect(wrapper.find('[data-test="find-duplicates"]').exists()).toBe(false)
    await wrapper.get('[data-test="tab-D"]').trigger('click')
    expect(wrapper.find('[data-test="duplicates-summary"]').exists()).toBe(false)
    // seleção manual anterior sobrevive à reclassificação
    await wrapper.get('[data-test="tab-A"]').trigger('click')
    await wrapper.findAll('[data-test="row"]')[0]!.get('input').trigger('change')
    await wrapper.get('[data-test="tab-D"]').trigger('click')
    await wrapper.get('[data-test="find-duplicates"]').trigger('click')
    await flushPromises()
    expect(gateway.findDuplicates).toHaveBeenCalledTimes(1)
    expect(classify).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-test="duplicates-summary"]').text()).toContain('2 confirmados byte a byte (1 grupos)')
    const row = wrapper.findAll('[data-test="row"]').find((r) => r.text().includes('b.zip'))!
    expect(row.text()).toContain('cópia de C:\\Users\\u\\a.zip')
    expect((row.get('input').element as HTMLInputElement).checked).toBe(false)
    await wrapper.get('[data-test="tab-A"]').trigger('click')
    expect((wrapper.findAll('[data-test="row"]')[0]!.get('input').element as HTMLInputElement).checked).toBe(false)
  })

  it('procura pastas vazias e atalhos sob demanda; vêm desmarcados no tier D', async () => {
    const tidyItem = candidate('tidy:C:\\Users\\u\\Desktop\\x.lnk', 'D', 0, { origin: 'tidy', note: { pt: 'atalho quebrado: C:\\x.exe não existe', en: 'broken shortcut' } })
    const classify = vi.fn().mockResolvedValueOnce(classification).mockResolvedValue({ ...classification, candidates: [...classification.candidates, tidyItem] })
    const { wrapper, gateway } = await mountApp('/classificacao', fakeGateway({ classify }))
    await wrapper.get('[data-test="tab-D"]').trigger('click')
    await wrapper.get('[data-test="find-tidy"]').trigger('click')
    await flushPromises()
    expect(gateway.findTidy).toHaveBeenCalled()
    expect(classify).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-test="tidy-summary"]').text()).toContain('1 pastas vazias e 1 atalhos quebrados')
    const row = wrapper.findAll('[data-test="row"]').find((r) => r.text().includes('x.lnk'))!
    expect((row.get('input').element as HTMLInputElement).checked).toBe(false)
  })

  it('busca de arrumação sem resultado ou com erro', async () => {
    const none = await mountApp('/classificacao', fakeGateway({ findTidy: vi.fn(async () => ({ emptyFolders: 0, brokenShortcuts: 0 })) }))
    await none.wrapper.get('[data-test="tab-D"]').trigger('click')
    await none.wrapper.get('[data-test="find-tidy"]').trigger('click')
    await flushPromises()
    expect(none.wrapper.get('[data-test="tidy-summary"]').text()).toContain('Nenhuma pasta vazia')
    const failing = await mountApp('/classificacao', fakeGateway({ findTidy: vi.fn(async () => Promise.reject(new Error('sem acesso'))) }))
    await failing.wrapper.get('[data-test="tab-D"]').trigger('click')
    await failing.wrapper.get('[data-test="find-tidy"]').trigger('click')
    await flushPromises()
    expect(failing.wrapper.get('[data-test="classify-error"]').text()).toContain('sem acesso')
  })

  it('erro na busca aparece sem perder a classificação', async () => {
    const findDuplicates = vi.fn(async () => Promise.reject(new Error('sem acesso ao perfil')))
    const { wrapper } = await mountApp('/classificacao', fakeGateway({ findDuplicates }))
    await wrapper.get('[data-test="tab-D"]').trigger('click')
    await wrapper.get('[data-test="find-duplicates"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="classify-error"]').text()).toContain('sem acesso ao perfil')
    expect(wrapper.findAll('[data-test="tab-A"]')).toHaveLength(1)
  })
})

describe('Mapa do volume', () => {
  it('entra na pasta, volta pela trilha e não abre "outros" nem folha', async () => {
    const { wrapper } = await mountApp('/')
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    const cells = () => wrapper.findAll('[data-test="tm-cell"]')
    expect(cells().map((c) => c.attributes('aria-label'))).toEqual(['Users · 412,6 GB', 'Windows · 38,9 GB'])
    await cells()[1]!.trigger('click')
    expect(cells()).toHaveLength(2)
    await cells()[0]!.trigger('click')
    expect(wrapper.get('[data-test="crumb-1"]').text()).toBe('Users')
    expect(cells().map((c) => c.attributes('aria-label'))).toEqual(['u · 400,0 GB', 'outros · 12,6 GB'])
    await cells()[1]!.trigger('click')
    expect(wrapper.find('[data-test="crumb-2"]').exists()).toBe(false)
    await cells()[0]!.trigger('click')
    expect(wrapper.find('[data-test="crumb-2"]').exists()).toBe(false)
    await wrapper.get('[data-test="crumb-0"]').trigger('click')
    expect(cells()).toHaveLength(2)
  })

  it('volume sem subpastas medidas explica em vez de desenhar vazio', async () => {
    const runSurvey = vi.fn(async () => ({ ...survey, tree: { name: 'C:\\', bytes: 1, children: [] } }))
    const { wrapper } = await mountApp('/', fakeGateway({ runSurvey }))
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="treemap-empty"]').text()).toContain('Sem subpastas')
  })
})

describe('Arquivos grandes na Classificação', () => {
  it('mostra a idade, avisa que nada vem marcado e deixa marcar um a um', async () => {
    const iso = candidate('file:C:\\Users\\u\\Downloads\\ubuntu.iso', 'D', 4.9, {
      origin: 'file',
      idleDays: 420,
      label: { pt: 'ubuntu.iso', en: 'ubuntu.iso' },
      risk: 'low',
    })
    const novo = candidate('file:C:\\Users\\u\\x.bin', 'D', 1, { origin: 'file', idleDays: null, label: { pt: 'x.bin', en: 'x.bin' } })
    const withFiles = { ...classification, candidates: [...classification.candidates, iso, novo] }
    const { wrapper } = await mountApp('/classificacao', fakeGateway({ classify: vi.fn(async () => withFiles) }))
    await wrapper.get('[data-test="tab-D"]').trigger('click')
    expect(wrapper.text()).toContain('nada vem marcado')
    const rows = wrapper.findAll('[data-test="row"]')
    expect(rows[0]!.text()).toContain('modificado há 420 dias')
    expect(rows[1]!.text()).toContain('idade desconhecida')
    const box = rows[0]!.get('input')
    expect((box.element as HTMLInputElement).checked).toBe(false)
    await box.trigger('change')
    expect((box.element as HTMLInputElement).checked).toBe(true)
  })
})

describe('Aprovação no Plano', () => {
  async function planScreen(gateway = fakeGateway()) {
    const ctx = await mountApp('/classificacao', gateway)
    await ctx.router.push('/plano')
    await flushPromises()
    return ctx
  }

  it('simula sem apagar com o destino escolhido, mostra o resultado de cada item', async () => {
    const simulatePlan = vi.fn(async () => [
      { id: 'npm-cache', tier: 'A' as const, outcome: 'run' as const, estimatedBytes: 6.4 * GIB, nowBytes: null, cause: null },
      { id: 'nvidia-dxcache', tier: 'A' as const, outcome: 'skip' as const, estimatedBytes: 4.8 * GIB, nowBytes: null, cause: { code: 'in_use' as const, detail: 'chrome.exe', exitCode: null } },
      { id: 'gradle-caches', tier: 'C' as const, outcome: 'trash' as const, estimatedBytes: 14.2 * GIB, nowBytes: 14.3 * GIB, cause: null },
    ])
    const { wrapper } = await planScreen(fakeGateway({ simulatePlan }))
    expect(wrapper.find('[data-test="sim-summary"]').exists()).toBe(false)
    await wrapper.get('[data-test="dest-C-permanent"]').trigger('click')
    await wrapper.get('[data-test="simulate"]').trigger('click')
    await flushPromises()
    expect(simulatePlan).toHaveBeenCalledWith({ A: 'permanent', C: 'permanent' })
    expect(wrapper.get('[data-test="sim-summary"]').text()).toContain('2 rodariam')
    expect(wrapper.get('[data-test="sim-summary"]').text()).toContain('1 pularia')
    const outcomes = wrapper.findAll('[data-test="sim-outcome"]').map((o) => o.text())
    expect(outcomes).toEqual([
      'rodaria o comando',
      'pularia: chrome.exe estava aberto',
      'moveria para a Lixeira · 14,3 GB agora',
    ])
    expect(wrapper.get('[data-test="simulate"]').text()).toContain('Simular de novo')

    // Trocar o destino invalida a simulação: ela usava o destino anterior.
    await wrapper.get('[data-test="dest-C-trash"]').trigger('click')
    expect(wrapper.find('[data-test="sim-summary"]').exists()).toBe(false)
  })

  it('erro na simulação aparece colado no botão e não bloqueia a aprovação', async () => {
    const simulatePlan = vi.fn(async () => Promise.reject(new Error('sem plano')))
    const { wrapper } = await planScreen(fakeGateway({ simulatePlan }))
    await wrapper.get('[data-test="simulate"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="sim-error"]').text()).toContain('sem plano')
  })

  it('no Windows, a proteção vem ligada com tier C e pode ser desligada', async () => {
    const { wrapper, pinia } = await planScreen()
    const toggle = wrapper.get('[data-test="restore-point-toggle"]')
    expect((toggle.element as HTMLInputElement).checked).toBe(true)
    await toggle.setValue(false)
    expect(usePlanStore(pinia).restorePoint).toBe(false)
  })

  it('fora do Windows não oferece ponto de restauração', async () => {
    const { wrapper } = await planScreen(fakeGateway({ systemInfo: vi.fn(async () => ({ ...systemInfo, os: 'linux' as const })) }))
    expect(wrapper.find('[data-test="protection"]').exists()).toBe(false)
  })

  it('só aprova com ciência e leva para a Execução', async () => {
    const { wrapper, gateway, router } = await planScreen()
    const approve = wrapper.get('[data-test="approve"]')
    expect(approve.attributes('aria-disabled')).toBe('true')
    expect(wrapper.get('[data-test="approve-missing"]').text()).toContain('Confirme a revisão')
    expect(wrapper.get('[data-test="approve-tier-A"]').element).toHaveProperty('checked', true)
    expect(wrapper.get('[data-test="run-count"]').text()).toBe('3')
    // Sem varredura nesta sessão não há espaço livre de partida para estimar.
    expect(wrapper.find('[data-test="free-after"]').exists()).toBe(false)
    // Clicar antes da hora não aprova: destaca a confirmação que falta e põe o foco nela.
    await approve.trigger('click')
    await flushPromises()
    expect(gateway.approvePlan).not.toHaveBeenCalled()
    expect(wrapper.get('[data-test="ack"]').element.closest('label')!.classList.contains('attn')).toBe(true)
    await wrapper.get('[data-test="ack"]').setValue(true)
    expect(approve.attributes('aria-disabled')).toBe('false')
    expect(wrapper.find('[data-test="approve-missing"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="approve-ready"]').text()).toBe('Pronto para aprovar.')
    await wrapper.get('[data-test="approve-tier-A"]').setValue(false)
    await wrapper.get('[data-test="approve-tier-C"]').setValue(false)
    expect(wrapper.get('[data-test="approve-missing"]').text()).toContain('ao menos um tier')
    expect(wrapper.get('[data-test="plan-items"]').text()).toContain('fora desta execução')
    await approve.trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="plan-tiers"]').classes()).toContain('attn')
    await wrapper.get('[data-test="approve-tier-A"]').setValue(true)
    await approve.trigger('click')
    await flushPromises()
    expect(gateway.approvePlan).toHaveBeenCalledWith(['A'], { A: 'permanent' }, true)
    // A Execução é carregada sob demanda: a navegação termina depois do import.
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/execucao'))
  })

  it('com varredura feita, estima o livre depois dos tiers que vão rodar', async () => {
    const { wrapper, router } = await mountApp('/')
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    await router.push('/classificacao')
    await flushPromises()
    await router.push('/plano')
    await flushPromises()
    // Só o que libera agora entra no livre depois: C vai para a Lixeira por padrão.
    const before = wrapper.get('[data-test="free-after"]').text()
    await wrapper.get('[data-test="approve-tier-C"]').setValue(false)
    expect(wrapper.get('[data-test="free-after"]').text()).toBe(before)
    expect(wrapper.get('[data-test="run-count"]').text()).toBe('2')
    await wrapper.get('[data-test="approve-tier-A"]').setValue(false)
    expect(wrapper.get('[data-test="free-after"]').text()).not.toBe(before)
  })

  it('escolhe o destino de cada tier e separa o que libera agora do que vai para a Lixeira', async () => {
    const { wrapper, gateway } = await planScreen()
    // Padrões: A definitivo; C (gradle, caminho de 14,2 GB) para a Lixeira.
    expect(wrapper.get('[data-test="dest-A-permanent"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-test="dest-C-trash"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-test="run-bytes"]').text()).toBe('11,2 GB')
    expect(wrapper.get('[data-test="trash-bytes"]').text()).toBe('14,2 GB')
    expect(wrapper.get('[data-test="plan-items"]').text()).toContain('vai para a Lixeira')
    expect(wrapper.get('[data-test="plan-items"]').text()).toContain('remoção definitiva')
    await wrapper.get('[data-test="dest-C-permanent"]').trigger('click')
    expect(wrapper.find('[data-test="trash-bytes"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="run-bytes"]').text()).toBe('25,4 GB')
    // Comando não vai para a Lixeira: em A só o caminho (4,8 GB) muda de destino.
    await wrapper.get('[data-test="dest-A-trash"]').trigger('click')
    expect(wrapper.get('[data-test="trash-bytes"]').text()).toBe('4,8 GB')
    await wrapper.get('[data-test="ack"]').setValue(true)
    await wrapper.get('[data-test="approve"]').trigger('click')
    await flushPromises()
    expect(gateway.approvePlan).toHaveBeenCalledWith(['A', 'C'], { A: 'trash', C: 'permanent' }, true)
  })

  it('tier só com comandos não tem destino a escolher', async () => {
    const { wrapper, pinia } = await planScreen()
    useClassificationStore(pinia).selected = ['npm-cache', 'gradle-caches']
    await flushPromises()
    expect(wrapper.find('[data-test="dest-A-trash"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="dest-A-none"]').text()).toContain('só comandos')
    expect(wrapper.find('[data-test="dest-C-trash"]').exists()).toBe(true)
  })

  it('mostra a recusa do núcleo e fica no Plano', async () => {
    const { wrapper, router } = await planScreen(
      fakeGateway({ approvePlan: vi.fn(async () => Promise.reject(new Error('tier C não existe no plano'))) }),
    )
    await wrapper.get('[data-test="ack"]').setValue(true)
    await wrapper.get('[data-test="approve"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="approve-error"]').text()).toContain('tier C não existe')
    expect(router.currentRoute.value.path).toBe('/plano')
  })
})

describe('Execução', () => {
  async function executeScreen(gateway = fakeGateway()) {
    const ctx = await mountApp('/', gateway)
    usePlanStore(ctx.pinia).approval = approval
    await ctx.router.push('/execucao')
    await flushPromises()
    return ctx
  }

  async function protectedScreen(gateway = fakeGateway()) {
    const ctx = await mountApp('/', gateway)
    const plan = usePlanStore(ctx.pinia)
    plan.approval = approval
    plan.restorePoint = true
    await ctx.router.push('/execucao')
    await flushPromises()
    return ctx
  }

  it('com proteção pedida, cria o ponto de restauração antes do primeiro tier', async () => {
    const { wrapper, gateway } = await protectedScreen()
    expect(wrapper.get('[data-test="restore-point"]').text()).toContain('vai pedir administrador')
    await wrapper.get('[data-test="execute"]').trigger('click')
    await wrapper.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    expect(gateway.createRestorePoint).toHaveBeenCalledTimes(1)
    expect(gateway.executeTier).toHaveBeenCalledWith('A', expect.any(Function))
    expect(wrapper.get('[data-test="restore-point"]').text()).toContain('Ponto de restauração criado')
    // Só antes do primeiro tier.
    await wrapper.get('[data-test="execute"]').trigger('click')
    await wrapper.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    expect(gateway.createRestorePoint).toHaveBeenCalledTimes(1)
  })

  it('UAC recusado ou falha: nada executa; tentar de novo ou seguir sem ponto', async () => {
    const createRestorePoint = vi
      .fn()
      .mockResolvedValueOnce({ status: 'cancelled', detail: null })
      .mockResolvedValueOnce({ status: 'failed', detail: '1' })
      .mockRejectedValueOnce(new Error('sem resposta'))
    const { wrapper, gateway } = await protectedScreen(fakeGateway({ createRestorePoint }))
    const attempt = async () => {
      await wrapper.get('[data-test="execute"]').trigger('click')
      await wrapper.get('[data-test="confirm-execute"]').trigger('click')
      await flushPromises()
    }
    await attempt()
    expect(gateway.executeTier).not.toHaveBeenCalled()
    expect(wrapper.get('[data-test="restore-point"]').text()).toContain('recusado')
    await wrapper.get('[data-test="restore-retry"]').trigger('click')
    await attempt()
    expect(wrapper.get('[data-test="restore-point"]').text()).toContain('(1)')
    await wrapper.get('[data-test="restore-retry"]').trigger('click')
    await attempt()
    expect(wrapper.get('[data-test="execute-error"]').text()).toContain('sem resposta')
    expect(gateway.executeTier).not.toHaveBeenCalled()

    await wrapper.get('[data-test="restore-skip"]').trigger('click')
    expect(wrapper.get('[data-test="restore-point"]').text()).toContain('Sem ponto de restauração')
    await attempt()
    expect(gateway.executeTier).toHaveBeenCalledWith('A', expect.any(Function))
    expect(createRestorePoint).toHaveBeenCalledTimes(3)
  })

  it('sem aprovação, manda aprovar o plano', async () => {
    const { wrapper } = await mountApp('/execucao')
    expect(wrapper.get('[data-test="execute-empty"]').text()).toContain('Aprove o plano')
  })

  it('mostra o dry-run, exige confirmação e executa tier a tier até o relatório', async () => {
    const { wrapper, gateway } = await executeScreen()
    expect(gateway.previewTier).toHaveBeenCalledWith('A')
    expect(wrapper.findAll('[data-test="stage"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-test="step"]')).toHaveLength(2)
    expect(wrapper.get('[data-test="step"]').text()).toContain('npm cache clean --force')
    // Guia: passo 1 de 2, começando pelo tier A; o tier seguinte aguarda.
    expect(wrapper.get('[data-test="guide"]').text()).toContain('Passo 1 de 2')
    expect(wrapper.get('[data-test="guide"]').text()).toContain('Comece pelo tier A · Cache')
    const stages = wrapper.findAll('[data-test="stage"]')
    expect(stages[0]!.classes()).toContain('current')
    expect(stages[1]!.text()).toContain('Aguardando')

    await wrapper.get('[data-test="execute"]').trigger('click')
    expect(wrapper.get('[data-test="confirm"]').text()).toContain('2 itens')
    expect(wrapper.get('[data-test="guide"]').text()).toContain('Confirmar tier A')
    expect(wrapper.get('[data-test="execute"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-test="cancel"]').trigger('click')
    expect(wrapper.find('[data-test="confirm"]').exists()).toBe(false)
    expect(gateway.executeTier).not.toHaveBeenCalled()

    await wrapper.get('[data-test="execute"]').trigger('click')
    await wrapper.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    expect(gateway.executeTier).toHaveBeenCalledWith('A', expect.any(Function))
    const results = wrapper.findAll('[data-test="result"]')
    expect(results).toHaveLength(2)
    expect(results[1]!.text()).toContain('parcial')
    expect(results[1]!.text()).toContain('dx.bin: em uso')
    expect(gateway.previewTier).toHaveBeenLastCalledWith('C')
    expect(wrapper.find('[data-test="to-report"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="guide"]').text()).toContain('Próximo: tier C')
    // Tier concluído recolhe; o resultado abre com um clique (e o atual não recolhe).
    const done = wrapper.findAll('[data-test="stage"]')[0]!
    expect(done.attributes('data-open')).toBe('false')
    await done.get('button').trigger('click')
    expect(done.attributes('data-open')).toBe('true')
    await wrapper.findAll('[data-test="stage"]')[1]!.get('button').trigger('click')
    expect(wrapper.findAll('[data-test="stage"]')[1]!.attributes('data-open')).toBe('true')

    await wrapper.get('[data-test="execute"]').trigger('click')
    await wrapper.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="total-freed"]').text()).toContain('24,8 GB')
    expect(wrapper.get('[data-test="guide"]').text()).toContain('Execução concluída')
    expect(wrapper.get('[data-test="guide"]').text()).toContain('Passo 2 de 2')
    expect(wrapper.get('[data-test="to-report"]').attributes('href')).toContain('relatorio')
  })

  it('mostra o tier em andamento e erros', async () => {
    const executeTier = vi.fn(() => new Promise<never>(() => {}))
    const { wrapper } = await executeScreen(fakeGateway({ executeTier }))
    await wrapper.get('[data-test="execute"]').trigger('click')
    await wrapper.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="guide"]').text()).toContain('Executando tier A · Cache')
    expect(wrapper.get('[data-test="executing"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-test="running"]').text()).toContain('na fila')

    const failing = await executeScreen(
      fakeGateway({ previewTier: vi.fn(async () => Promise.reject(new Error('nenhum plano aprovado'))) }),
    )
    expect(failing.wrapper.get('[data-test="execute-error"]').text()).toContain('nenhum plano aprovado')
  })

  const pad = (n: number) => String(n).padStart(2, '0')
  const stepsOf = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      ...stepsA[0]!,
      id: `s${pad(i)}`,
      label: { pt: `Item ${pad(i)}`, en: `Item ${pad(i)}` },
    }))
  const resultOf = (i: number, status: ItemResultDto['status']): ItemResultDto => ({
    id: `s${pad(i)}`,
    label: { pt: `Item ${pad(i)}`, en: `Item ${pad(i)}` },
    tier: 'A',
    estimatedBytes: 1024 ** 3,
    freedBytes: 1024 ** 3,
    status,
    cause: null,
    trashedBytes: 0,
  })

  it('EXL-CA02: em execução mostra resumo, item atual e lista compacta; ver todos abre a lista inteira', async () => {
    const ctx = await executeScreen()
    const { wrapper } = ctx
    const exec = useExecutionStore(ctx.pinia)
    exec.previews.A = stepsOf(20)
    exec.running = 'A'
    exec.live = {
      ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${pad(i)}`, resultOf(i, 'ok')])),
      s12: resultOf(12, 'partial'),
      s13: 'running',
    }
    await flushPromises()

    const summary = wrapper.get('[data-test="exec-summary"]').text()
    expect(summary).toContain('ok 12')
    expect(summary).toContain('parcial 1')
    expect(summary).toContain('na fila 6')
    expect(summary).toContain('rodando 1')
    expect(wrapper.get('[data-test="exec-now"]').text()).toBe('Agora: Item 13')
    // Compacta: running, parcial e os 5 ok mais recentes (s07..s11); fila descartada.
    expect(wrapper.findAll('[data-test="running"] li')).toHaveLength(7)
    expect(wrapper.get('[data-test="running"]').text()).not.toContain('Item 14')
    expect(wrapper.get('[data-test="show-all"]').text()).toBe('Ver todos (20)')

    await wrapper.get('[data-test="show-all"]').trigger('click')
    expect(wrapper.findAll('[data-test="running"] li')).toHaveLength(20)
    expect(wrapper.get('[data-test="running"]').text()).toContain('Item 19')
    expect(wrapper.get('[data-test="show-all"]').text()).toBe('Mostrar menos')
    expect(wrapper.find('.exec-scroll').exists()).toBe(true)

    await wrapper.get('[data-test="show-all"]').trigger('click')
    expect(wrapper.findAll('[data-test="running"] li')).toHaveLength(7)
  })

  it('EXL-CA03: tier concluído com 68 itens mostra pendentes e contagem ok oculta; ver todos mostra os 68', async () => {
    const ctx = await executeScreen()
    const { wrapper } = ctx
    const exec = useExecutionStore(ctx.pinia)
    exec.runs.A = {
      ...runA,
      items: Array.from({ length: 68 }, (_, i) => resultOf(i, i < 64 ? 'ok' : 'partial')),
    }
    await flushPromises()
    await wrapper.findAll('[data-test="stage"]')[0]!.get('button').trigger('click')

    expect(wrapper.findAll('[data-test="result"]')).toHaveLength(4)
    expect(wrapper.get('[data-test="ok-hidden"]').text()).toContain('64 itens ok ocultos')
    expect(wrapper.get('[data-test="show-all"]').text()).toBe('Ver todos (68)')

    await wrapper.get('[data-test="show-all"]').trigger('click')
    expect(wrapper.findAll('[data-test="result"]')).toHaveLength(68)
    expect(wrapper.get('[data-test="show-all"]').text()).toBe('Mostrar menos')

    await wrapper.get('[data-test="show-all"]').trigger('click')
    expect(wrapper.findAll('[data-test="result"]')).toHaveLength(4)
  })

  it('EXL-CA04: mais de 8 passos da vez mostram 8 com ver todos; 8 passos não mostram botão', async () => {
    const ctx = await executeScreen()
    const { wrapper } = ctx
    useExecutionStore(ctx.pinia).previews.A = stepsOf(30)
    await flushPromises()
    expect(wrapper.findAll('[data-test="step"]')).toHaveLength(8)
    expect(wrapper.get('[data-test="show-all"]').text()).toBe('Ver todos (30)')

    await wrapper.get('[data-test="show-all"]').trigger('click')
    expect(wrapper.findAll('[data-test="step"]')).toHaveLength(30)
    expect(wrapper.get('[data-test="show-all"]').text()).toBe('Mostrar menos')

    const small = await executeScreen()
    useExecutionStore(small.pinia).previews.A = stepsOf(8)
    await flushPromises()
    expect(small.wrapper.findAll('[data-test="step"]')).toHaveLength(8)
    expect(small.wrapper.find('[data-test="show-all"]').exists()).toBe(false)
  })

  it('EXL-CB01: tier de um único item não mostra resumo nem ver todos', async () => {
    const ctx = await executeScreen()
    const { wrapper } = ctx
    const exec = useExecutionStore(ctx.pinia)
    exec.previews.A = stepsOf(1)
    exec.running = 'A'
    exec.live = { s00: 'running' }
    await flushPromises()
    expect(wrapper.find('[data-test="exec-summary"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="show-all"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-test="running"] li')).toHaveLength(1)

    exec.runs.A = { ...runA, items: [resultOf(0, 'ok')] }
    exec.running = null
    exec.live = {}
    await flushPromises()
    await wrapper.findAll('[data-test="stage"]')[0]!.get('button').trigger('click')
    expect(wrapper.find('[data-test="exec-summary"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="show-all"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-test="result"]')).toHaveLength(1)
  })

  it('EXL-CB02: tier concluído só com itens ok mostra resumo, nenhuma linha e ver todos', async () => {
    const ctx = await executeScreen()
    const { wrapper } = ctx
    useExecutionStore(ctx.pinia).runs.A = {
      ...runA,
      items: Array.from({ length: 68 }, (_, i) => resultOf(i, 'ok')),
    }
    await flushPromises()
    await wrapper.findAll('[data-test="stage"]')[0]!.get('button').trigger('click')

    expect(wrapper.get('[data-test="exec-summary"]').text()).toContain('ok 68')
    expect(wrapper.findAll('[data-test="result"]')).toHaveLength(0)
    expect(wrapper.get('[data-test="ok-hidden"]').text()).toContain('68 itens ok ocultos')
    expect(wrapper.get('[data-test="show-all"]').text()).toBe('Ver todos (68)')
  })

  it('EXL-CB03: ver todos aberto continua aberto quando o tier conclui', async () => {
    const ctx = await executeScreen()
    const { wrapper } = ctx
    const exec = useExecutionStore(ctx.pinia)
    exec.previews.A = stepsOf(20)
    exec.running = 'A'
    exec.live = { s00: 'running' }
    await flushPromises()
    await wrapper.get('[data-test="show-all"]').trigger('click')
    expect(wrapper.findAll('[data-test="running"] li')).toHaveLength(20)

    exec.runs.A = { ...runA, items: Array.from({ length: 20 }, (_, i) => resultOf(i, 'ok')) }
    exec.running = null
    exec.live = {}
    await flushPromises()
    expect(wrapper.get('[data-test="show-all"]').text()).toBe('Mostrar menos')
    expect(wrapper.findAll('[data-test="result"]')).toHaveLength(20)
    expect(wrapper.findAll('[data-test="stage"]')[0]!.attributes('data-open')).toBe('true')
  })
})

describe('Execução com Lixeira', () => {
  it('mostra o destino no dry-run, avisa na confirmação e conta o que foi para a Lixeira', async () => {
    const stepC = { ...stepsA[1]!, id: 'gradle-caches', tier: 'C' as const, target: 'C:\\x\\gradle-caches', disposal: 'trash' as const }
    const previewTier = vi.fn(async (tier: string) => (tier === 'A' ? stepsA : [stepC]))
    const executeTier = vi.fn(async (tier: string, onEvent: (e: never) => void) => {
      const run = tier === 'A' ? runA : runCTrash
      for (const item of run.items) onEvent({ kind: 'finished', id: item.id, result: item } as never)
      return run
    })
    const ctx = await mountApp('/', fakeGateway({ previewTier, executeTier } as never))
    usePlanStore(ctx.pinia).approval = { ...approval, disposals: { A: 'permanent', C: 'trash' } }
    await ctx.router.push('/execucao')
    await flushPromises()
    const w = ctx.wrapper
    expect(w.findAll('[data-test="step"]')[1]!.text()).toContain('definitivo')
    await w.get('[data-test="execute"]').trigger('click')
    expect(w.get('[data-test="confirm"]').text()).toContain('não pode ser desfeita')
    await w.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    expect(w.get('[data-test="step"]').text()).toContain('Lixeira')
    await w.get('[data-test="execute"]').trigger('click')
    expect(w.get('[data-test="confirm"]').text()).toContain('Lixeira')
    await w.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    expect(w.get('[data-test="total-trashed"]').text()).toContain('14,2 GB')
    expect(w.get('[data-test="guide"]').text()).toContain('na Lixeira')
    const stages = w.findAll('[data-test="stage"]')
    await stages[1]!.get('button').trigger('click')
    expect(stages[1]!.text()).toContain('14,2 GB na Lixeira')
    // Tier concluído mostra o medido, não mais o previsto.
    expect(stages[0]!.text()).not.toContain('previsto')
    expect(stages[1]!.text()).not.toContain('previsto')
  })
})

describe('Barra de status na Execução', () => {
  it('conta os itens já concluídos do tier em execução', async () => {
    const executeTier = vi.fn((_tier, onEvent) => {
      onEvent({ kind: 'started', id: 'npm-cache', result: null })
      onEvent({ kind: 'finished', id: 'npm-cache', result: runA.items[0]! })
      onEvent({ kind: 'started', id: 'nvidia-dxcache', result: null })
      return new Promise<never>(() => {})
    })
    const ctx = await mountApp('/', fakeGateway({ executeTier }))
    usePlanStore(ctx.pinia).approval = approval
    await ctx.router.push('/execucao')
    await flushPromises()
    await ctx.wrapper.get('[data-test="execute"]').trigger('click')
    await ctx.wrapper.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    expect(ctx.wrapper.get('[data-test="sb-state"]').text()).toBe('Executando tier A · 1/2')
    expect(ctx.wrapper.get('[data-test="guide"]').text()).toContain('1 de 2 itens')
    const items = ctx.wrapper.findAll('[data-test="running"] .exec-item')
    expect(items[0]!.classes()).toContain('ok')
    expect(items[1]!.classes()).toContain('running')
  })
})

describe('Relatório', () => {
  it('mostra antes/depois, tiers, pendências, divergências e copia o Markdown', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { wrapper, gateway } = await mountApp('/relatorio')
    expect(gateway.report).toHaveBeenCalled()
    expect(wrapper.get('[data-test="report-freed"]').text()).toContain('+24,8 GB')
    expect(wrapper.find('[data-test="report-trashed"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="report-tiers"]').text()).toContain('Regeneráveis')
    expect(wrapper.get('[data-test="report-pending"]').text()).toContain('dx.bin: em uso')
    expect(wrapper.get('[data-test="report-blocked"]').text()).toContain('CUDA_PATH')
    expect(wrapper.get('[data-test="report-untouched"]').text()).toContain('Installer')
    await wrapper.get('[data-test="copy-report"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('# Relatório de limpeza'))
    expect(wrapper.get('[data-test="copy-report-status"]').text()).toBe('Copiado')

    writeText.mockRejectedValueOnce(new Error('negado'))
    await wrapper.get('[data-test="copy-report"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="copy-report-status"]').text()).toContain('negado')
    vi.unstubAllGlobals()
  })

  it('separa o que foi para a Lixeira do que foi liberado', async () => {
    const withTrash = { ...report, trashedBytes: 14.2 * GIB, runs: [runA, runCTrash] }
    const { wrapper } = await mountApp('/relatorio', fakeGateway({ report: vi.fn(async () => withTrash) }))
    expect(wrapper.get('[data-test="report-trashed"]').text()).toContain('14,2 GB')
    expect(wrapper.get('[data-test="report-tiers"]').text()).toContain('14,2 GB na Lixeira')
  })

  it('restaura da Lixeira o que esta limpeza mandou para lá e mostra o resultado de cada item', async () => {
    const withTrash = { ...report, trashedBytes: 14.2 * GIB, runs: [runA, runCTrash] }
    const restoreFromTrash = vi.fn(async (ids: string[]) => ids.map((id) => ({ id, status: 'occupied' as const, detail: null })))
    const { wrapper } = await mountApp('/relatorio', fakeGateway({ report: vi.fn(async () => withTrash), restoreFromTrash }))
    const card = wrapper.get('[data-test="restore"]')
    expect(card.text()).toContain('Rótulo gradle-caches')
    const button = wrapper.get('[data-test="restore-run"]')
    expect(button.attributes('disabled')).toBeDefined()

    await card.get('input[type="checkbox"]').setValue(true)
    expect(wrapper.get('[data-test="restore-run"]').text()).toContain('Restaurar 1 item')
    await wrapper.get('[data-test="restore-run"]').trigger('click')
    await flushPromises()
    expect(restoreFromTrash).toHaveBeenCalledWith(['gradle-caches'])
    expect(card.text()).toContain('já existe algo no lugar')
  })

  it('sem nada na Lixeira, não oferece restaurar', async () => {
    const { wrapper } = await mountApp('/relatorio')
    expect(wrapper.find('[data-test="restore"]').exists()).toBe(false)
  })

  it('sem execução, explica e aponta para a Execução', async () => {
    const { wrapper } = await mountApp(
      '/relatorio',
      fakeGateway({ report: vi.fn(async () => Promise.reject(new Error('nenhuma execução nesta sessão'))) }),
    )
    expect(wrapper.get('[data-test="report-error"]').text()).toContain('nenhuma execução')
  })

  it('seções vazias dizem que não há nada', async () => {
    const empty = { ...report, pending: [], blocked: [] }
    const { wrapper } = await mountApp('/relatorio', fakeGateway({ report: vi.fn(async () => empty) }))
    expect(wrapper.get('[data-test="report-pending"]').text()).toContain('Nenhuma pendência')
    expect(wrapper.get('[data-test="report-blocked"]').text()).toContain('Nenhuma divergência')
  })
})

function seeded(): ScanSnapshot[] {
  const base = { volumeRoot: 'C:\\', profilePath: 'C:\\Users\\u', depth: 2 as const }
  const a = toSnapshot(survey, { ...base, id: 'a', at: new Date('2026-11-20T10:00:00Z') })
  const b = toSnapshot(
    { ...survey, volume: { ...survey.volume, usedBytes: survey.volume.usedBytes + 5 * GIB, freeBytes: survey.volume.freeBytes - 5 * GIB } },
    { ...base, id: 'b', at: new Date('2026-11-23T10:00:00Z') },
  )
  b.files = a.files + 1_000
  b.roots = b.roots.map((r) => (r.name === 'Windows' ? { ...r, bytes: r.bytes + 4 * GIB } : r))
  b.profile = [...b.profile.filter((p) => p.name !== 'AppData'), { key: 'Downloads', name: 'Downloads', bytes: 2 * GIB }]
  return [a, b]
}

/** Três varreduras em ordem cronológica (a, b, c) com valores distintos em cada coluna ordenável. */
function threeScans(): ScanSnapshot[] {
  const base = { volumeRoot: 'C:\\', profilePath: null, depth: 2 as const }
  const scan = (id: string, at: string, usedGb: number, freeGb: number, files: number, elapsedMs: number): ScanSnapshot => ({
    ...toSnapshot(survey, { ...base, id, at: new Date(at) }),
    usedBytes: usedGb * GIB,
    freeBytes: freeGb * GIB,
    files,
    elapsedMs,
  })
  return [
    scan('a', '2026-11-10T10:00:00Z', 30, 70, 100, 5_000),
    scan('b', '2026-11-15T10:00:00Z', 10, 90, 300, 9_000),
    scan('c', '2026-11-20T10:00:00Z', 20, 80, 200, 1_000),
  ]
}

/** `n` varreduras em ordem cronológica; `files` = 1..n, para identificar cada linha na tabela. */
function scans(n: number): ScanSnapshot[] {
  const base = { volumeRoot: 'C:\\', profilePath: null, depth: 2 as const }
  return Array.from({ length: n }, (_, i) => ({
    ...toSnapshot(survey, { ...base, id: `v${i}`, at: new Date(Date.UTC(2026, 9, 1) + i * 86_400_000) }),
    files: i + 1,
  }))
}

describe('Backup das configurações', () => {
  const file = (settings: Record<string, unknown>) =>
    JSON.stringify({ app: 'disk-cleanup', kind: 'settings', version: 1, appVersion: '0.1.0-beta.6', exportedAt: '2026-11-02T10:00:00Z', settings })

  it('exporta para o arquivo escolhido sem a versão vista deste computador', async () => {
    const exporter = fakeExporter()
    const { wrapper } = await mountApp('/configuracoes/geral', fakeGateway(), { exporter, saved: { seenVersion: '0.1.0-beta.8' } })
    await wrapper.get('[data-test="backup-export"]').trigger('click')
    await flushPromises()
    const [format, content, name] = (exporter.saveText as ReturnType<typeof vi.fn>).mock.calls[0]!
    expect(format).toBe('json')
    expect(name).toMatch(/^disk-cleanup-config-\d{4}-\d{2}-\d{2}\.json$/)
    expect(JSON.parse(content as string).settings.seenVersion).toBeUndefined()
    expect(wrapper.get('[data-test="backup-saved"]').text()).toContain('disk-cleanup-config-')
  })

  it('importa mostrando o que muda, recusa regra em pasta protegida e só aplica com confirmação', async () => {
    const exporter = fakeExporter({
      openJson: vi.fn(async () =>
        file({
          language: 'en',
          projectRoots: ['E:\\trabalho'],
          userRules: [
            { label: 'Render', path: 'D:\\render\\cache', tier: 'C' },
            { label: 'Win', path: 'C:\\Windows\\Installer', tier: 'C' },
          ],
        }),
      ),
    })
    const checkRule = vi.fn(async (_e: string[], path: string) =>
      path.includes('Installer') ? { code: 'protected' as const, detail: path, reason: null } : { code: 'ok' as const, detail: path, reason: null },
    )
    const { wrapper, saved } = await mountApp('/configuracoes/geral', fakeGateway({ checkRule }), { exporter })
    await wrapper.get('[data-test="backup-import"]').trigger('click')
    await flushPromises()
    const preview = wrapper.get('[data-test="backup-preview"]')
    expect(preview.text()).toContain('versão 0.1.0-beta.6')
    expect(wrapper.findAll('[data-test="backup-change"]').map((c) => c.text())).toEqual([
      '+Pasta de projetos · E:\\trabalho',
      '+Regra própria · D:\\render\\cache',
      '~Preferência · idioma',
    ])
    expect(wrapper.get('[data-test="backup-refused"]').text()).toContain('pasta protegida')
    expect(wrapper.get('[data-test="backup-apply"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-test="backup-ack"]').setValue(true)
    await wrapper.get('[data-test="backup-apply"]').trigger('click')
    await flushPromises()
    const last = saved.at(-1)!
    expect(last.language).toBe('en')
    expect(last.userRules.map((r) => r.path)).toEqual(['D:\\render\\cache'])
    expect(last.projectRoots).toEqual(['E:\\trabalho'])
    expect(wrapper.find('[data-test="backup-applied"]').exists()).toBe(true)
  })

  it('falha ao gravar ou ao ler aparece no cartão', async () => {
    const exporter = fakeExporter({
      saveText: vi.fn(async () => Promise.reject({ code: 'export_write', params: { detail: 'negado' } })),
      openJson: vi.fn(async () => Promise.reject({ code: 'import_too_large', params: {} })),
    })
    const { wrapper } = await mountApp('/configuracoes/geral', fakeGateway(), { exporter })
    await wrapper.get('[data-test="backup-export"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="backup-error"]').text()).toContain('negado')
    await wrapper.get('[data-test="backup-import"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="backup-error"]').text()).toContain('grande demais')
  })

  it('arquivo que não é backup aparece como erro; cancelar descarta a prévia', async () => {
    const openJson = vi.fn().mockResolvedValueOnce('{"app":"outro"}').mockResolvedValueOnce(file({})).mockResolvedValueOnce(null)
    const { wrapper } = await mountApp('/configuracoes/geral', fakeGateway(), { exporter: fakeExporter({ openJson }) })
    await wrapper.get('[data-test="backup-import"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="backup-error"]').text()).toContain('não é um backup do Disk Cleanup')
    await wrapper.get('[data-test="backup-import"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="backup-nothing"]').text()).toContain('não muda nada')
    await wrapper.get('[data-test="backup-cancel"]').trigger('click')
    expect(wrapper.find('[data-test="backup-preview"]').exists()).toBe(false)
    await wrapper.get('[data-test="backup-import"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="backup-preview"]').exists()).toBe(false)
  })
})

describe('Histórico', () => {
  it('a coluna Profundidade continua "2 níveis"/"1 nível" (rótulos curtos, sem a ajuda nova)', async () => {
    const d1 = toSnapshot(survey, { volumeRoot: 'C:\\', profilePath: null, depth: 1, id: 'c', at: new Date('2026-11-25T10:00:00Z') })
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage([...seeded(), d1]) })
    const depths = wrapper.findAll('[data-test="history-row"]').map((r) => r.findAll('td')[1]!.text())
    expect(depths.sort()).toEqual(['1 nível', '2 níveis', '2 níveis'])
  })

  it('prevê quando o volume enche só com varreduras suficientes', async () => {
    const few = memoryHistoryStorage(seeded())
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: few })
    expect(wrapper.get('[data-test="kpi-forecast"]').text()).toContain('Sem previsão')
    expect(wrapper.get('[data-test="kpi-forecast"]').text()).toContain('4+ varreduras em 14+ dias')

    const base = { volumeRoot: 'C:\\', profilePath: null, depth: 2 as const }
    const growing = [0, 14, 28, 42].map((d) =>
      toSnapshot(
        { ...survey, volume: { ...survey.volume, usedBytes: survey.volume.usedBytes + d * GIB, freeBytes: survey.volume.freeBytes - d * GIB } },
        { ...base, id: `g${d}`, at: new Date(Date.UTC(2026, 9, 1) + d * 86_400_000) },
      ),
    )
    const ctx = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(growing) })
    const kpi = ctx.wrapper.get('[data-test="kpi-forecast"]')
    expect(kpi.text()).toContain('C:\\ fica cheio em')
    expect(kpi.text()).toMatch(/~\d+ dias/)
    expect(kpi.text()).toContain('+7,0 GB/semana')
  })

  it('fica nas seções da barra lateral, sem as abas do fluxo', async () => {
    const { wrapper, router } = await mountApp('/historico')
    await flushPromises()
    expect(wrapper.find('[data-test="nav"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="nav-history"]').attributes('aria-current')).toBe('page')
    expect(wrapper.get('[data-test="history-empty"]').text()).toContain('Nenhuma varredura salva')

    await router.push('/plano')
    await flushPromises()
    expect(wrapper.get('[data-test="nav-cleanup"]').attributes('aria-current')).toBe('page')
    await router.push('/historico')
    await flushPromises()
    // "Limpeza" volta para a última etapa visitada.
    expect(wrapper.get('[data-test="nav-cleanup"]').attributes('href')).toContain('plano')
  })

  it('mostra KPIs, gráfico, comparação e tabela', async () => {
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(seeded()) })
    await flushPromises()
    expect(wrapper.get('[data-test="kpi-count"]').text()).toContain('2')
    expect(wrapper.get('[data-test="kpi-previous"]').text()).toContain('+5,0 GB')
    expect(wrapper.findAll('[data-test="usage-chart"] circle')).toHaveLength(2)
    expect(wrapper.get('[data-test="cmp-summary"]').text()).toContain('3 dias')
    expect(wrapper.get('[data-test="diff-roots"]').text()).toContain('Windows')
    const profile = wrapper.get('[data-test="diff-profile"]').text()
    expect(profile).toContain('AppData')
    expect(profile).toContain('sumiu')
    expect(profile).toContain('nova')
    const rows = wrapper.findAll('[data-test="history-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('para')
    expect(rows[1]!.text()).toContain('de')

    await wrapper.get('[data-test="chart-hit"]').trigger('focus')
    expect(wrapper.get('[data-test="chart-tip"]').text()).toContain('+5,0 GB vs anterior')
    await wrapper.get('[data-test="chart-hit"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.get('[data-test="chart-tip"]').text()).not.toContain('vs anterior')
  })

  it('troca a comparação, exclui e limpa com confirmação', async () => {
    const storage = memoryHistoryStorage(seeded())
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: storage })
    await flushPromises()
    await wrapper.get('[data-test="cmp-from"]').setValue('b')
    expect(wrapper.find('[data-test="cmp-summary"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="same-scan"]').text()).toContain('diferentes')
    await wrapper.get('[data-test="cmp-from"]').setValue('a')
    expect(wrapper.get('[data-test="cmp-summary"]').text()).toContain('+5,0 GB')
    expect(wrapper.get('[data-test="cmp-summary"]').text()).toContain('+1.000')
    // Ordem invertida (para = a mais antiga): variação negativa.
    await wrapper.get('[data-test="cmp-from"]').setValue('b')
    await wrapper.get('[data-test="cmp-to"]').setValue('a')
    expect(wrapper.get('[data-test="cmp-summary"]').text()).toContain('-1.000')
    await wrapper.get('[data-test="cmp-from"]').setValue('a')
    await wrapper.get('[data-test="cmp-to"]').setValue('b')

    await wrapper.findAll('[data-test="remove-scan"]')[0]!.trigger('click')
    expect(wrapper.findAll('[data-test="history-row"]')).toHaveLength(1)
    expect(wrapper.find('[data-test="need-two"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="cmp-from"]').exists()).toBe(false)
    expect(storage.saved.at(-1)).toHaveLength(1)

    await wrapper.get('[data-test="clear-history"]').trigger('click')
    await wrapper.get('[data-test="clear-cancel"]').trigger('click')
    expect(wrapper.find('[data-test="clear-confirm"]').exists()).toBe(false)
    await wrapper.get('[data-test="clear-history"]').trigger('click')
    expect(wrapper.get('[data-test="clear-confirm"]').text()).toContain('Apagar as 1 varreduras')
    await wrapper.get('[data-test="clear-ok"]').trigger('click')
    expect(wrapper.find('[data-test="history-empty"]').exists()).toBe(true)
    expect(storage.saved.at(-1)).toEqual([])
  })

  it('avisa quando o perfil difere e quando não consegue gravar', async () => {
    const [a, b] = seeded()
    b!.profilePath = 'C:\\Users\\outro'
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: { load: () => [a, b], save: () => false } })
    await flushPromises()
    expect(wrapper.find('[data-test="profile-differs"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="diff-profile"]').exists()).toBe(false)
    await wrapper.findAll('[data-test="remove-scan"]')[0]!.trigger('click')
    expect(wrapper.find('[data-test="history-save-failed"]').exists()).toBe(true)
  })

  it('detalha uma varredura escolhida pela tabela, pelo seletor ou pelo gráfico', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    try {
      const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(seeded()) })
      await flushPromises()
      // Padrão: a última, com a variação desde a anterior e as maiores pastas.
      const summary = () => wrapper.get('[data-test="detail-summary"]').text()
      expect(summary()).toContain('+5,0 GB')
      expect(wrapper.get('[data-test="detail-roots"]').text()).toContain('Windows')
      expect(wrapper.get('[data-test="detail-profile"]').text()).toContain('Downloads')
      expect(wrapper.findAll('[data-test="history-row"]')[0]!.text()).toContain('em detalhe')
      expect(wrapper.find('circle.cur').exists()).toBe(true)

      // Tabela: "Ver" na mais antiga leva o detalhe até ela.
      await wrapper.findAll('[data-test="view-scan"]')[1]!.trigger('click')
      expect((wrapper.get('[data-test="detail-pick"]').element as HTMLSelectElement).value).toBe('a')
      expect(summary()).toContain('primeira')
      expect(wrapper.get('[data-test="detail-profile"]').text()).toContain('AppData')
      expect(wrapper.find('[data-test="detail-compare"]').exists()).toBe(false)
      expect(wrapper.findAll('[data-test="history-row"]')[1]!.classes()).toContain('current')
      expect(scroll).toHaveBeenCalledTimes(1)

      // Seletor + atalho de comparação com a anterior.
      await wrapper.get('[data-test="cmp-from"]').setValue('b')
      await wrapper.get('[data-test="detail-pick"]').setValue('b')
      await wrapper.get('[data-test="detail-compare"]').trigger('click')
      expect(wrapper.get('[data-test="cmp-summary"]').text()).toContain('+5,0 GB')
      expect(scroll).toHaveBeenCalledTimes(2)

      // Gráfico: ← e Enter escolhem a anterior, sem rolar a página.
      const hit = wrapper.get('[data-test="chart-hit"]')
      await hit.trigger('focus')
      await hit.trigger('keydown', { key: 'ArrowLeft' })
      await hit.trigger('keydown', { key: 'Enter' })
      expect((wrapper.get('[data-test="detail-pick"]').element as HTMLSelectElement).value).toBe('a')
      expect(scroll).toHaveBeenCalledTimes(2)
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('pagina a tabela de 10 em 10, da mais recente para a mais antiga', async () => {
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(scans(25)) })
    await flushPromises()
    // Coluna 5 = arquivos: identifica a varredura de cada linha.
    const files = () => wrapper.findAll('[data-test="history-row"]').map((r) => r.findAll('td')[5]!.text())
    const range = () => wrapper.get('[data-test="history-range"]').text()
    const page = () => wrapper.get('[data-test="history-page"]').text()
    expect(files()).toEqual(['25', '24', '23', '22', '21', '20', '19', '18', '17', '16'])
    expect(wrapper.get('[data-test="history-pager"]').attributes('aria-label')).toBe('Páginas das varreduras')
    expect(range()).toBe('1–10 de 25')
    expect(page()).toBe('Página 1 de 3')
    expect(wrapper.get('[data-test="history-prev"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-test="history-next"]').attributes('disabled')).toBeUndefined()

    await wrapper.get('[data-test="history-next"]').trigger('click')
    expect(files()).toEqual(['15', '14', '13', '12', '11', '10', '9', '8', '7', '6'])
    expect(range()).toBe('11–20 de 25')
    expect(page()).toBe('Página 2 de 3')
    expect(wrapper.get('[data-test="history-prev"]').attributes('disabled')).toBeUndefined()

    await wrapper.get('[data-test="history-next"]').trigger('click')
    expect(files()).toEqual(['5', '4', '3', '2', '1'])
    expect(range()).toBe('21–25 de 25')
    expect(page()).toBe('Página 3 de 3')
    expect(wrapper.get('[data-test="history-next"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-test="history-prev"]').trigger('click')
    expect(files()).toEqual(['15', '14', '13', '12', '11', '10', '9', '8', '7', '6'])
    expect(range()).toBe('11–20 de 25')
    expect(page()).toBe('Página 2 de 3')

    await wrapper.get('[data-test="history-prev"]').trigger('click')
    expect(files()).toEqual(['25', '24', '23', '22', '21', '20', '19', '18', '17', '16'])
    expect(range()).toBe('1–10 de 25')
    expect(page()).toBe('Página 1 de 3')
    expect(wrapper.get('[data-test="history-prev"]').attributes('disabled')).toBeDefined()
  })

  it('com 10 varreduras mostra uma página e nenhum pager', async () => {
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(scans(10)) })
    await flushPromises()
    expect(wrapper.findAll('[data-test="history-row"]')).toHaveLength(10)
    expect(wrapper.find('[data-test="history-pager"]').exists()).toBe(false)
  })

  it('excluir a única linha da última página leva à página anterior', async () => {
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(scans(21)) })
    await flushPromises()
    expect(wrapper.findAll('[data-test="history-row"]')).toHaveLength(10)
    await wrapper.get('[data-test="history-next"]').trigger('click')
    await wrapper.get('[data-test="history-next"]').trigger('click')
    expect(wrapper.get('[data-test="history-page"]').text()).toBe('Página 3 de 3')
    expect(wrapper.findAll('[data-test="history-row"]')).toHaveLength(1)

    await wrapper.get('[data-test="remove-scan"]').trigger('click')
    expect(wrapper.get('[data-test="history-page"]').text()).toBe('Página 2 de 2')
    expect(wrapper.get('[data-test="history-range"]').text()).toBe('11–20 de 20')
    const files = wrapper.findAll('[data-test="history-row"]').map((r) => r.findAll('td')[5]!.text())
    expect(files).toEqual(['11', '10', '9', '8', '7', '6', '5', '4', '3', '2'])
  })

  it('textos do pager existem em pt e en', async () => {
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(scans(25)), saved: { language: 'en' } })
    await flushPromises()
    expect(wrapper.findAll('[data-test="history-row"]')).toHaveLength(10)
    expect(wrapper.get('[data-test="history-pager"]').attributes('aria-label')).toBe('Scan pages')
    expect(wrapper.get('[data-test="history-range"]').text()).toBe('1–10 of 25')
    expect(wrapper.get('[data-test="history-page"]').text()).toBe('Page 1 of 3')
    expect(wrapper.get('[data-test="history-prev"]').text()).toBe('Previous')
    expect(wrapper.get('[data-test="history-next"]').text()).toBe('Next')
  })

  it('ordena antes de paginar: volta à página 1 com as 10 de maior Usado entre as 25 (ORD-CA08)', async () => {
    // Usado em GB de 25 varreduras, da mais antiga para a mais recente: distinto e fora de ordem na data.
    const usedGb = [12, 3, 25, 7, 18, 1, 22, 9, 16, 5, 24, 11, 2, 20, 14, 8, 23, 4, 17, 10, 21, 6, 15, 13, 19]
    const base = { volumeRoot: 'C:\\', profilePath: null, depth: 2 as const }
    const rows25: ScanSnapshot[] = usedGb.map((gb, i) => ({
      ...toSnapshot(survey, { ...base, id: `u${i}`, at: new Date(Date.UTC(2026, 9, 1) + i * 86_400_000) }),
      usedBytes: gb * GIB,
      files: i + 1,
    }))
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(rows25) })
    await flushPromises()
    // Coluna 5 = arquivos: identifica a varredura de cada linha.
    const files = () => wrapper.findAll('[data-test="history-row"]').map((r) => r.findAll('td')[5]!.text())
    const page = () => wrapper.get('[data-test="history-page"]').text()

    await wrapper.get('[data-test="history-next"]').trigger('click')
    expect(page()).toBe('Página 2 de 3')

    await wrapper.get('[data-test="sort-used"] button').trigger('click')
    expect(page()).toBe('Página 1 de 3')
    expect(wrapper.get('[data-test="sort-used"]').attributes('aria-sort')).toBe('descending')
    // Usado 25, 24, ..., 16 GB: varreduras 3, 11, 17, 7, 21, 14, 25, 5, 19, 9.
    expect(files()).toEqual(['3', '11', '17', '7', '21', '14', '25', '5', '19', '9'])
    expect(wrapper.findAll('[data-test="history-row"]')[0]!.findAll('td')[2]!.text()).toBe('25,0')
  })

  it('detalhe sem perfil avisa em vez de lista vazia', async () => {
    const [a] = seeded()
    const solo = { ...a!, profilePath: null, profile: [] }
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage([solo]) })
    await flushPromises()
    expect(wrapper.find('[data-test="detail-no-profile"]').exists()).toBe(true)
    expect(wrapper.get('[data-test="detail-roots"]').text()).toContain('Windows')
  })

  it('ordena a tabela por Usado, Livre, Arquivos e Duração em ciclo, a partir da ordem padrão (ORD-CA05)', async () => {
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(threeScans()) })
    await flushPromises()
    // Coluna Usado identifica a linha: 30 (a), 10 (b), 20 (c) GB.
    const usedOrder = () => wrapper.findAll('[data-test="history-row"]').map((r) => r.findAll('td')[2]!.text())
    const click = (key: string) => wrapper.get(`[data-test="sort-${key}"] button`).trigger('click')
    expect(usedOrder()).toEqual(['20,0', '10,0', '30,0'])

    await click('used')
    expect(usedOrder()).toEqual(['30,0', '20,0', '10,0'])
    expect(wrapper.get('[data-test="sort-used"]').attributes('aria-sort')).toBe('descending')
    await click('used')
    expect(usedOrder()).toEqual(['10,0', '20,0', '30,0'])
    expect(wrapper.get('[data-test="sort-used"]').attributes('aria-sort')).toBe('ascending')
    await click('used')
    expect(usedOrder()).toEqual(['20,0', '10,0', '30,0'])
    expect(wrapper.get('[data-test="sort-used"]').attributes('aria-sort')).toBe('none')

    // Livre: 70 (a), 90 (b), 80 (c). Decrescente: b, c, a.
    await click('free')
    expect(usedOrder()).toEqual(['10,0', '20,0', '30,0'])
    await click('free')
    expect(usedOrder()).toEqual(['30,0', '20,0', '10,0'])

    // Arquivos: 100 (a), 300 (b), 200 (c). Decrescente: b, c, a.
    await click('files')
    expect(usedOrder()).toEqual(['10,0', '20,0', '30,0'])
    await click('files')
    expect(usedOrder()).toEqual(['30,0', '20,0', '10,0'])

    // Duração: 5 s (a), 9 s (b), 1 s (c). Decrescente: b, a, c.
    await click('duration')
    expect(usedOrder()).toEqual(['10,0', '30,0', '20,0'])
    await click('duration')
    expect(usedOrder()).toEqual(['20,0', '30,0', '10,0'])
  })

  it('Δ usado com a primeira varredura (Δ null) por último nas duas direções (ORD-CA05)', async () => {
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(threeScans()) })
    await flushPromises()
    const usedOrder = () => wrapper.findAll('[data-test="history-row"]').map((r) => r.findAll('td')[2]!.text())
    // Δ: a null (30), b -20 (10), c +10 (20).
    await wrapper.get('[data-test="sort-delta"] button').trigger('click')
    expect(usedOrder()).toEqual(['20,0', '10,0', '30,0'])
    await wrapper.get('[data-test="sort-delta"] button').trigger('click')
    expect(usedOrder()).toEqual(['10,0', '20,0', '30,0'])
  })

  it('Data crescente mostra a varredura mais antiga primeiro (ORD-CA05)', async () => {
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage(threeScans()) })
    await flushPromises()
    const usedOrder = () => wrapper.findAll('[data-test="history-row"]').map((r) => r.findAll('td')[2]!.text())
    const dateHeader = () => wrapper.get('[data-test="sort-at"] button')
    await dateHeader().trigger('click')
    expect(usedOrder()).toEqual(['20,0', '10,0', '30,0'])
    await dateHeader().trigger('click')
    expect(usedOrder()).toEqual(['30,0', '10,0', '20,0'])
  })

  it('histórico com uma varredura: ordenar por Δ não falha e mantém Δ como — (ORD-CB02)', async () => {
    const [only] = threeScans()
    const { wrapper } = await mountApp('/historico', fakeGateway(), { history: memoryHistoryStorage([only!]) })
    await flushPromises()
    const deltaHeader = () => wrapper.get('[data-test="sort-delta"] button')
    await deltaHeader().trigger('click')
    expect(wrapper.get('[data-test="sort-delta"]').attributes('aria-sort')).toBe('descending')
    let rows = wrapper.findAll('[data-test="history-row"]')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.findAll('td')[4]!.text()).toBe('—')
    await deltaHeader().trigger('click')
    expect(wrapper.get('[data-test="sort-delta"]').attributes('aria-sort')).toBe('ascending')
    rows = wrapper.findAll('[data-test="history-row"]')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.findAll('td')[4]!.text()).toBe('—')
  })

  it('o Survey mostra a variação desde a varredura anterior', async () => {
    const { wrapper } = await mountApp('/', fakeGateway(), { history: memoryHistoryStorage(seeded()) })
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    const link = wrapper.get('[data-test="since-last"]')
    expect(link.text()).toContain('-5,0 GB desde')
    expect(link.attributes('href')).toContain('historico')
  })
})

describe('Exportação do relatório', () => {
  it('PDF abre a impressão; imagem gera o cartão e mostra onde gravou', async () => {
    const exporter = fakeExporter()
    const { wrapper } = await mountApp('/relatorio', fakeGateway(), { exporter })
    await flushPromises()
    await wrapper.get('[data-test="export-pdf"]').trigger('click')
    expect(exporter.print).toHaveBeenCalled()

    await wrapper.get('[data-test="export-image"]').trigger('click')
    await flushPromises()
    const [svg, width] = vi.mocked(exporter.renderPng).mock.calls[0]!
    expect(svg).toContain('Relatório da limpeza')
    expect(svg).toContain('C:\\')
    expect(width).toBe(1200)
    expect(vi.mocked(exporter.savePng).mock.calls[0]![1]).toMatch(/^disk-cleanup-relatorio-\d{4}-\d{2}-\d{2}\.png$/)
    expect(wrapper.get('[data-test="export-saved"]').text()).toContain('C:\\Users\\u\\r.png')
  })

  it('imagem segue o tema ativo no clique: escuro no modo sistema e claro após trocar', async () => {
    const exporter = fakeExporter()
    const { wrapper, theme } = await mountApp('/relatorio', fakeGateway(), { exporter })
    await flushPromises()

    // Modo sistema com preferência escura (prefersDark = () => true) resolve para o tema escuro.
    theme.setMode('system')
    await wrapper.get('[data-test="export-image"]').trigger('click')
    await flushPromises()
    const dark = vi.mocked(exporter.renderPng).mock.calls[0]![0]
    expect(dark).toContain('#0E0F11')
    expect(dark).not.toContain('#FFFFFF')

    theme.setMode('light')
    await wrapper.get('[data-test="export-image"]').trigger('click')
    await flushPromises()
    const light = vi.mocked(exporter.renderPng).mock.calls[1]![0]
    expect(light).toContain('#FFFFFF')
    expect(light).not.toContain('#0E0F11')
  })

  it('cancelar e falhar aparecem como avisos distintos', async () => {
    const cancelled = await mountApp('/relatorio', fakeGateway(), { exporter: fakeExporter({ savePng: vi.fn(async () => null) }) })
    await flushPromises()
    await cancelled.wrapper.get('[data-test="export-image"]').trigger('click')
    await flushPromises()
    expect(cancelled.wrapper.get('[data-test="export-cancelled"]').text()).toContain('cancelada')

    const failing = fakeExporter({ savePng: vi.fn(async () => Promise.reject({ code: 'export_write', params: { detail: 'disco cheio' } })) })
    const failed = await mountApp('/relatorio', fakeGateway(), { exporter: failing })
    await flushPromises()
    await failed.wrapper.get('[data-test="export-image"]').trigger('click')
    await flushPromises()
    expect(failed.wrapper.get('[data-test="export-error"]').text()).toContain('não foi possível gravar o arquivo: disco cheio')
  })

  it('desabilita os botões enquanto gera', async () => {
    let release: (b: Uint8Array) => void = () => {}
    const exporter = fakeExporter({ renderPng: vi.fn(() => new Promise<Uint8Array>((r) => (release = r))) })
    const { wrapper } = await mountApp('/relatorio', fakeGateway(), { exporter })
    await flushPromises()
    await wrapper.get('[data-test="export-image"]').trigger('click')
    expect(wrapper.get('[data-test="export-image"]').text()).toContain('Gerando')
    expect(wrapper.get('[data-test="export-pdf"]').attributes('disabled')).toBeDefined()
    release(new Uint8Array([137]))
    await flushPromises()
    expect(wrapper.get('[data-test="export-pdf"]').attributes('disabled')).toBeUndefined()
  })
})

describe('Nova análise', () => {
  it('do Relatório volta ao Survey vazio, tranca as abas e mantém o histórico', async () => {
    const { wrapper, router, pinia } = await mountApp('/')
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    usePlanStore(pinia).approval = approval
    await router.push('/relatorio')
    await flushPromises()
    expect(wrapper.get('[data-test="step-classify"]').element.tagName).toBe('A')

    await wrapper.get('[data-test="new-analysis"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
    expect(wrapper.find('[data-test="kpi-used"]').exists()).toBe(false)
    for (const step of ['classify', 'plan', 'execute', 'report']) {
      expect(wrapper.get(`[data-test="step-${step}"]`).attributes('aria-disabled')).toBe('true')
    }
    expect(usePlanStore(pinia).approval).toBeNull()
    await router.push('/historico')
    await flushPromises()
    expect(wrapper.get('[data-test="kpi-count"]').text()).toContain('1')
  })
})

describe('Configurações', () => {
  it('troca idioma, tema e profundidade e salva cada mudança', async () => {
    const { wrapper, saved, theme } = await mountApp('/configuracoes')
    expect(wrapper.get('h1').text()).toBe('Configurações')
    expect(wrapper.get('[data-test="language"]').text()).toContain('Automático (sistema: Português)')
    await wrapper.get('[data-test="language"]').setValue('en')
    expect(wrapper.get('h1').text()).toBe('Settings')
    expect(document.documentElement.getAttribute('lang')).toBe('en')
    await wrapper.get('[data-test="theme-light"]').setValue(true)
    expect(theme.current.value).toBe('light')
    await wrapper.get('[data-test="default-depth"]').setValue('1')
    expect(saved.at(-1)).toEqual({
      language: 'en',
      theme: 'light',
      extraExclusions: [],
      defaultDepth: 1,
      autoUpdate: true,
      betaUpdates: false,
      projectRoots: [],
      minIdleDays: 90,
      userRules: [],
      disabledProfiles: [],
      findOrphans: false,
      trashMinAgeDays: 30,
      selectionPresets: [],
      backgroundEnabled: false,
      lowSpaceGb: 15,
      schedule: 'off',
      releaseNotes: true,
      // Instalação nova (sem preferências nem histórico): a versão já conta como vista.
      seenVersion: '0.1.0',
    })
  })

  it('regra própria passa pela validação do núcleo antes de salvar; perfis ligam e desligam', async () => {
    const checkRule = vi
      .fn()
      .mockResolvedValueOnce({ code: 'excluded', detail: 'C:\\Windows\\Installer', reason: { pt: 'cache do MSI', en: 'MSI cache' } })
      .mockResolvedValueOnce({ code: 'ok', detail: 'C:\\Users\\u\\Teams\\Cache', reason: null })
    const { wrapper, gateway, router, saved } = await mountApp('/configuracoes/regras', fakeGateway({ checkRule }))
    expect(wrapper.find('[data-test="no-user-rules"]').exists()).toBe(true)
    await wrapper.get('[data-test="rule-path"]').setValue('C:\\Windows')
    await wrapper.get('[data-test="user-rule-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-test="rule-error"]').text()).toContain('C:\\Windows\\Installer')
    expect(wrapper.get('[data-test="rule-error"]').text()).toContain('cache do MSI')
    expect(wrapper.findAll('[data-test="user-rule"]')).toHaveLength(0)
    await wrapper.get('[data-test="rule-label"]').setValue('Teams')
    await wrapper.get('[data-test="rule-tier"]').setValue('C')
    await wrapper.get('[data-test="rule-path"]').setValue('C:\\Users\\u\\Teams\\Cache')
    await wrapper.get('[data-test="user-rule-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[data-test="rule-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="user-rule"]').text()).toContain('Teams')
    expect(saved.at(-1)!.userRules).toEqual([{ label: 'Teams', path: 'C:\\Users\\u\\Teams\\Cache', tier: 'C' }])
    expect((wrapper.get('[data-test="find-orphans"] input').element as HTMLInputElement).checked).toBe(false)
    await wrapper.get('[data-test="find-orphans"] input').setValue(true)
    expect(saved.at(-1)!.findOrphans).toBe(true)
    await wrapper.get('[data-test="tab-projetos"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="profiles-active"]').text()).toBe('2 de 2 ativos')
    await wrapper.get('[data-test="profile-node"] input').setValue(false)
    expect(saved.at(-1)!.disabledProfiles).toEqual(['node'])
    expect(wrapper.get('[data-test="profiles-active"]').text()).toBe('1 de 2 ativos')
    await router.push('/classificacao')
    await flushPromises()
    expect(gateway.classify).toHaveBeenCalledWith(
      expect.objectContaining({ disabledProfiles: ['node'], findOrphans: true, userRules: [expect.objectContaining({ label: 'Teams' })] }),
    )
    await router.push('/configuracoes/regras')
    await flushPromises()
    await wrapper.get('[data-test="user-rule"] button').trigger('click')
    expect(wrapper.find('[data-test="no-user-rules"]').exists()).toBe(true)
  })

  it('adiciona e remove pastas de projetos, que vão para a classificação', async () => {
    const { wrapper, gateway, router } = await mountApp('/configuracoes/projetos')
    expect(wrapper.find('[data-test="no-project-roots"]').exists()).toBe(true)
    await wrapper.get('[data-test="new-project-root"]').setValue('D:\\dev')
    await wrapper.get('[data-test="project-roots-form"]').trigger('submit')
    expect(wrapper.findAll('[data-test="project-root"]')).toHaveLength(1)
    expect((wrapper.get('[data-test="new-project-root"]').element as HTMLInputElement).value).toBe('')
    // Repetida não entra e o campo fica para corrigir.
    await wrapper.get('[data-test="new-project-root"]').setValue('D:\\dev')
    await wrapper.get('[data-test="project-roots-form"]').trigger('submit')
    expect(wrapper.findAll('[data-test="project-root"]')).toHaveLength(1)
    expect((wrapper.get('[data-test="new-project-root"]').element as HTMLInputElement).value).toBe('D:\\dev')
    await router.push('/classificacao')
    await flushPromises()
    expect(gateway.classify).toHaveBeenCalledWith(expect.objectContaining({ projectRoots: ['D:\\dev'] }))
    await router.push('/configuracoes/projetos')
    await flushPromises()
    expect(wrapper.get('[data-test="tab-projetos"] .count').text()).toBe('1')
    await wrapper.get('[data-test="project-root"] button').trigger('click')
    expect(wrapper.find('[data-test="no-project-roots"]').exists()).toBe(true)
  })

  it('adiciona e remove pastas extras, que vão para a classificação', async () => {
    const { wrapper, gateway, router } = await mountApp('/configuracoes/regras')
    expect(wrapper.find('[data-test="no-exclusions"]').exists()).toBe(true)
    await wrapper.get('[data-test="new-exclusion"]').setValue('C:\\Projetos')
    await wrapper.get('[data-test="exclusions-form"]').trigger('submit')
    await wrapper.get('[data-test="new-exclusion"]').setValue('c:\\projetos')
    await wrapper.get('[data-test="exclusions-form"]').trigger('submit')
    expect(wrapper.findAll('[data-test="exclusion"]')).toHaveLength(1)
    expect((wrapper.get('[data-test="new-exclusion"]').element as HTMLInputElement).value).toBe('c:\\projetos')
    await router.push('/classificacao')
    await flushPromises()
    expect(gateway.classify).toHaveBeenCalledWith(expect.objectContaining({ extraExclusions: ['C:\\Projetos'] }))
    await router.push('/configuracoes/regras')
    await flushPromises()
    await wrapper.get('[data-test="exclusion"] button').trigger('click')
    expect(wrapper.find('[data-test="no-exclusions"]').exists()).toBe(true)
  })

  it('abas: Geral por padrão, rota por aba, contador do que foi personalizado e teclado', async () => {
    const { wrapper, router } = await mountApp('/configuracoes', fakeGateway(), {
      saved: { extraExclusions: ['D:\\x'], userRules: [{ label: '', path: 'D:\\y', tier: 'A' }] },
    })
    const tab = (id: string) => wrapper.get(`[data-test="tab-${id}"]`)
    const selected = () => wrapper.get('[role="tab"][aria-selected="true"]').attributes('data-test')
    expect(selected()).toBe('tab-geral')
    expect(tab('geral').attributes('tabindex')).toBe('0')
    expect(tab('regras').attributes('tabindex')).toBe('-1')
    expect(tab('regras').get('.count').text()).toBe('2')
    expect(tab('projetos').find('.count').exists()).toBe(false)
    expect(wrapper.get('[role="tabpanel"]').attributes('aria-labelledby')).toBe('tab-geral')
    expect(wrapper.find('[data-test="language"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="update-settings"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="nav-settings"]').attributes('aria-current')).toBe('page')

    await tab('regras').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/configuracoes/regras')
    expect(wrapper.find('[data-test="language"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="user-rules-settings"]').exists()).toBe(true)

    const press = async (key: string) => {
      await wrapper.get('[role="tab"][aria-selected="true"]').trigger('keydown', { key })
      await flushPromises()
    }
    await press('ArrowRight')
    expect(selected()).toBe('tab-monitoramento')
    await press('ArrowLeft')
    expect(selected()).toBe('tab-regras')
    await press('End')
    expect(selected()).toBe('tab-atualizacoes')
    await press('ArrowRight')
    expect(selected()).toBe('tab-geral')
    await press('ArrowLeft')
    expect(selected()).toBe('tab-atualizacoes')
    await press('Home')
    expect(selected()).toBe('tab-geral')
    await press('Enter')
    expect(selected()).toBe('tab-geral')

    await router.push('/configuracoes/nao-existe')
    await flushPromises()
    expect(selected()).toBe('tab-geral')
  })

  it('cada alteração salva acende o aviso de salvo', async () => {
    const { wrapper } = await mountApp('/configuracoes')
    expect(wrapper.get('[data-test="saved"]').classes()).not.toContain('flash')
    await wrapper.get('[data-test="default-depth"]').setValue('1')
    expect(wrapper.get('[data-test="saved"]').classes()).toContain('flash')
  })

  it('padrão de profundidade mostra os rótulos e a ajuda do valor salvo', async () => {
    const { wrapper } = await mountApp('/configuracoes', fakeGateway(), { saved: { defaultDepth: 1 } })
    const select = wrapper.get('[data-test="default-depth"]')
    expect(select.findAll('option').map((o) => o.text())).toEqual(['2 níveis · raiz e subpastas', '1 nível · pastas da raiz'])
    expect(select.attributes('aria-describedby')).toBe('default-depth-hint')
    expect(wrapper.get('[data-test="default-depth-hint"]').text()).toBe(
      'Mede cada pasta direto em C:\\. O disco inteiro é lido nos dois casos; muda só o detalhe. A pasta do usuário é sempre detalhada.',
    )
  })

  it('usa a profundidade padrão salva na varredura', async () => {
    const { wrapper, gateway } = await mountApp('/', fakeGateway(), { saved: { defaultDepth: 1 } })
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(gateway.runSurvey).toHaveBeenCalledWith(expect.objectContaining({ depth: 1 }), expect.any(Function))
  })
})

describe('Idioma', () => {
  it('sistema em inglês abre em inglês, com números e textos do núcleo em inglês', async () => {
    const { wrapper, router } = await mountApp('/', fakeGateway(), { languages: ['en-US'] })
    expect(wrapper.get('h1').text()).toBe('Volume survey')
    await wrapper.get('[data-test="start-survey"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="kpi-used"]').text()).toContain('891.4 GB')
    expect(wrapper.get('[data-test="health"]').text()).toContain('Critical')
    await router.push('/classificacao')
    await flushPromises()
    expect(wrapper.get('[data-test="row"]').text()).toContain('Label npm-cache')
    expect(wrapper.get('[data-test="row"]').text()).toContain('official command')
    await wrapper.get('[data-test="tab-C"]').trigger('click')
    expect(wrapper.findAll('[data-test="row"]')[1]!.text()).toContain('blocked: variable CUDA_PATH points to this path')
    expect(wrapper.get('[data-test="skipped"]').text()).toContain('excluded: excluded in Settings')
    await wrapper.get('[data-test="tab-X"]').trigger('click')
    expect(wrapper.get('[data-test="exclusions"]').text()).toContain('MSI cache')
  })

  it('escolha explícita vence o sistema', async () => {
    const { wrapper } = await mountApp('/', fakeGateway(), { languages: ['en-US'], saved: { language: 'pt' } })
    expect(wrapper.get('h1').text()).toBe('Varredura do volume')
  })

  it('ajuda da profundidade sai em inglês na varredura', async () => {
    const { wrapper } = await mountApp('/', fakeGateway(), { languages: ['en-US'] })
    expect(wrapper.get('[data-test="depth"]').findAll('option').map((o) => o.text())).toEqual(['2 levels · root and subfolders', '1 level · root folders'])
    expect(wrapper.get('[data-test="depth-hint"]').text()).toBe(
      "Measures each folder under C:\\ and also each one's subfolders. The whole disk is read either way; only the detail changes. Your user folder is always detailed.",
    )
  })

  it('trocar o idioma nas Configurações atualiza rótulos e ajuda da profundidade sem recarregar', async () => {
    const { wrapper } = await mountApp('/configuracoes')
    expect(wrapper.get('[data-test="default-depth-hint"]').text()).toBe(
      'Mede cada pasta em C:\\ e também as subpastas de cada uma. O disco inteiro é lido nos dois casos; muda só o detalhe. A pasta do usuário é sempre detalhada.',
    )
    await wrapper.get('[data-test="language"]').setValue('en')
    expect(wrapper.get('[data-test="default-depth"]').findAll('option').map((o) => o.text())).toEqual(['2 levels · root and subfolders', '1 level · root folders'])
    expect(wrapper.get('[data-test="default-depth-hint"]').text()).toBe(
      "Measures each folder under C:\\ and also each one's subfolders. The whole disk is read either way; only the detail changes. Your user folder is always detailed.",
    )
  })

  it('erro do núcleo chega como código e é traduzido', async () => {
    const reportFails = vi.fn(async () => Promise.reject({ code: 'no_execution', params: {} }))
    const pt = await mountApp('/relatorio', fakeGateway({ report: reportFails }))
    expect(pt.wrapper.get('[data-test="report-error"]').text()).toContain('Nenhuma execução nesta sessão.')
    const en = await mountApp('/relatorio', fakeGateway({ report: reportFails }), { languages: ['en'] })
    expect(en.wrapper.get('[data-test="report-error"]').text()).toContain('No run in this session.')
  })
})

describe('vueErrorHandler', () => {
  it('registra erro com a origem', async () => {
    const { vueErrorHandler } = await import('./errorHandler')
    const log = vi.fn()
    const error = new Error('falhou')
    vueErrorHandler(log)(error, null, 'render function')
    expect(log).toHaveBeenCalledWith('[disk-cleanup]', 'render function', error)
    expect(() => vueErrorHandler()(error, null, 'x')).not.toThrow()
  })
})

describe('ramos de apresentação', () => {
  it('sem idiomas injetados usa o navigator; lista vazia cai em navigator.language', async () => {
    const { useI18n } = await import('./i18n')
    const pinia = createPinia()
    pinia.use(gatewayPlugin(fakeGateway()))
    pinia.use(settingsPlugin({ load: () => null, save: () => {} }))
    pinia.use(backgroundPlugin(fakeBackground()))
    const Probe = defineComponent({ setup: () => ({ i18n: useI18n() }), render: () => null })
    vi.stubGlobal('navigator', { languages: [], language: 'pt-BR' })
    expect(mount(Probe, { global: { plugins: [pinia] } }).vm.i18n.locale.value).toBe('pt')
    vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' })
    expect(mount(Probe, { global: { plugins: [pinia] } }).vm.i18n.locale.value).toBe('en')
    vi.unstubAllGlobals()
  })

  it('Configurações com sistema em inglês mostram o nome do idioma do sistema', async () => {
    const { wrapper } = await mountApp('/configuracoes', fakeGateway(), { languages: ['en-US'] })
    expect(wrapper.get('[data-test="language"]').text()).toContain('Automatic (system: English)')
  })

  it('causas sem detalhe ou sem código de saída, item na fila e reabertura da Execução', async () => {
    const run = {
      ...runA,
      items: [
        { ...runA.items[0]!, status: 'failed' as const, cause: { code: 'exit' as const, detail: null, exitCode: null } },
        { ...runA.items[1]!, status: 'ok' as const, cause: null },
      ],
    }
    let finish: (value: typeof run) => void = () => {}
    const executeTier = vi.fn((_tier, onEvent) => {
      onEvent({ kind: 'started', id: 'npm-cache', result: null })
      return new Promise<typeof run>((resolve) => (finish = resolve))
    })
    const ctx = await mountApp('/', fakeGateway({ executeTier }))
    usePlanStore(ctx.pinia).approval = approval
    await ctx.router.push('/execucao')
    await flushPromises()
    await ctx.wrapper.get('[data-test="execute"]').trigger('click')
    await ctx.wrapper.get('[data-test="confirm-execute"]').trigger('click')
    await flushPromises()
    const running = ctx.wrapper.get('[data-test="running"]').text()
    expect(ctx.wrapper.get('[data-test="sb-state"]').text()).toBe('Executando tier A · 0/2')
    expect(running).toContain('rodando')
    expect(running).toContain('na fila')
    finish(run)
    await flushPromises()
    expect(ctx.wrapper.findAll('[data-test="result"]')[0]!.text()).toContain('saída ?:')
    await ctx.router.push('/')
    await flushPromises()
    await ctx.router.push('/execucao')
    await vi.waitFor(() => expect(ctx.wrapper.findAll('[data-test="stage"]')).toHaveLength(2))
    expect(ctx.wrapper.findAll('[data-test="result"]')).toHaveLength(2)
  })

  it('relatório com pendência sem causa e divergência sem motivo; cópia que falha sem Error', async () => {
    const odd = {
      ...report,
      pending: [{ ...report.pending[0]!, cause: null }],
      blocked: [{ ...report.blocked[0]!, blocked: null }],
    }
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => Promise.reject('negado')) }, languages: ['pt-BR'], language: 'pt-BR' })
    const { wrapper } = await mountApp('/relatorio', fakeGateway({ report: vi.fn(async () => odd) }))
    expect(wrapper.get('[data-test="report-pending"]').text()).toContain('parcial:')
    expect(wrapper.get('[data-test="report-blocked"]').text()).toContain('mantido:')
    await wrapper.get('[data-test="copy-report"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="copy-report-status"]').text()).toBe('Falha ao copiar: negado')
    vi.unstubAllGlobals()
  })

  it('markdown com causa sem detalhe nem código', async () => {
    const { reportMarkdown } = await import('../domain/report')
    const { translate } = await import('../i18n/i18n')
    const { pt } = await import('../i18n/messages')
    const pending = [{ ...report.pending[0]!, cause: { code: 'exit' as const, detail: null, exitCode: null } }]
    expect(reportMarkdown({ ...report, pending }, (k, p) => translate(pt, k, p), 'pt')).toContain('(parcial): saída ?: ')
  })
})

describe('Atualizações', () => {
  it('na instalação padrão verifica o canal estável ao abrir e mostra a versão instalada', async () => {
    const { wrapper, updater, router } = await mountApp('/')
    expect(updater.check).toHaveBeenCalledWith(false)
    expect(wrapper.get('[data-test="app-version"]').text()).toBe('v0.1.0')
    expect(wrapper.find('[data-test="update-notice"]').exists()).toBe(false)
    await router.push('/configuracoes/atualizacoes')
    await flushPromises()
    expect(wrapper.get('[data-test="update-settings"]').text()).toContain('Versão instalada: 0.1.0')
    expect(wrapper.get('[data-test="update-status"]').text()).toBe('Você está na versão mais recente.')
    expect((wrapper.get('[data-test="auto-update"]').element as HTMLInputElement).checked).toBe(true)
    expect((wrapper.get('[data-test="beta-updates"]').element as HTMLInputElement).checked).toBe(false)
  })

  it('baixa em segundo plano e reinicia para atualizar pelo aviso da barra lateral', async () => {
    const updater = fakeUpdater({ check: vi.fn(async () => updateInfo) })
    const { wrapper } = await mountApp('/', fakeGateway(), { updater })
    const notice = wrapper.get('[data-test="update-notice"]')
    expect(notice.text()).toContain('Versão 0.2.0 pronta para instalar')
    await wrapper.get('[data-test="update-restart"]').trigger('click')
    await flushPromises()
    expect(updater.install).toHaveBeenCalledTimes(1)
  })

  it('com atualização automática desligada: verificar agora no canal beta e baixar manualmente', async () => {
    const updater = fakeUpdater({ check: vi.fn(async () => updateInfo) })
    const { wrapper, saved } = await mountApp('/configuracoes/atualizacoes', fakeGateway(), { updater, saved: { autoUpdate: false } })
    expect(updater.check).not.toHaveBeenCalled()
    expect(wrapper.find('[data-test="update-status"]').exists()).toBe(false)
    await wrapper.get('[data-test="beta-updates"]').setValue(true)
    await wrapper.get('[data-test="auto-update"]').setValue(true)
    expect(saved.at(-1)).toMatchObject({ autoUpdate: true, betaUpdates: true })
    await wrapper.get('[data-test="update-check"]').trigger('click')
    await flushPromises()
    expect(updater.check).toHaveBeenCalledWith(true)
    expect(wrapper.get('[data-test="update-notice"]').text()).toContain('Versão 0.2.0 disponível')
    await wrapper.get('[data-test="update-download"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="update-notice"]').text()).toContain('pronta para instalar')
    await wrapper.get('[data-test="auto-update"]').setValue(false)
    expect(saved.at(-1)).toMatchObject({ autoUpdate: false })
  })

  it('mostra progresso do download, instalação em curso e erro traduzido', async () => {
    let finish: () => void = () => {}
    let report: (p: { downloaded: number; total: number | null; percent: number | null }) => void = () => {}
    const download = vi.fn((onProgress: typeof report) => {
      report = onProgress
      return new Promise<void>((resolve) => (finish = resolve))
    })
    let installed: () => void = () => {}
    const install = vi.fn(() => new Promise<void>((resolve) => (installed = resolve)))
    const updater = fakeUpdater({ check: vi.fn(async () => updateInfo), download, install })
    const { wrapper } = await mountApp('/', fakeGateway(), { updater })
    const text = () => wrapper.get('[data-test="update-notice"]').text()
    expect(text()).toContain('Baixando 0.2.0…')
    report({ downloaded: 42, total: 100, percent: 42 })
    await flushPromises()
    expect(text()).toContain('Baixando 0.2.0… 42%')
    finish()
    await flushPromises()
    await wrapper.get('[data-test="update-restart"]').trigger('click')
    expect(text()).toContain('Instalando…')
    installed()
    await flushPromises()

    const failing = fakeUpdater({ check: vi.fn(async () => Promise.reject({ code: 'update_feed', params: { detail: 'offline' } })) })
    const ctx = await mountApp('/configuracoes/atualizacoes', fakeGateway(), { updater: failing })
    expect(ctx.wrapper.get('[data-test="update-status"]').text()).toBe(
      'Falha na atualização: não foi possível ler as releases: offline',
    )
    expect(ctx.wrapper.find('[data-test="update-notice"]').exists()).toBe(false)
  })

  it('sem versão legível mostra traço; em inglês o aviso é traduzido', async () => {
    const updater = fakeUpdater({
      appVersion: vi.fn(async () => Promise.reject(new Error('sem IPC'))),
      check: vi.fn(async () => updateInfo),
    })
    const { wrapper } = await mountApp('/configuracoes/atualizacoes', fakeGateway(), { updater, saved: { language: 'en' } })
    expect(wrapper.get('[data-test="app-version"]').text()).toBe('—')
    expect(wrapper.get('[data-test="update-settings"]').text()).toContain('Installed version: —')
    expect(wrapper.get('[data-test="update-notice"]').text()).toContain('Version 0.2.0 ready to install')
    expect(wrapper.get('[data-test="update-restart"]').text()).toBe('Restart and update')
  })
})

describe('Notas de versão', () => {
  // Atualizou da beta.5 direto para a beta.7: as notas das duas versões entram.
  const updated = () => ({ updater: fakeUpdater({ appVersion: vi.fn(async () => '0.1.0-beta.7') }), saved: { seenVersion: '0.1.0-beta.5' } })

  it('aviso não bloqueante com contagens; dispensar grava a versão e mantém o selo na barra de status', async () => {
    const { wrapper, saved } = await mountApp('/', fakeGateway(), updated())
    const notice = wrapper.get('[data-test="rn-notice"]')
    expect(notice.text()).toContain('Atualizado para v0.1.0-beta.7')
    expect(notice.text()).toContain('Lixeira, mapa do volume e duplicados · inclui v0.1.0-beta.6')
    expect(notice.get('[data-test="rn-count-new"]').text()).toBe('13 Novidades')
    expect(notice.get('[data-test="rn-count-fixed"]').text()).toBe('2 Correções')
    expect(notice.get('[data-test="rn-count-known"]').text()).toBe('3 Problemas conhecidos')
    expect(wrapper.get('[data-test="rn-chip"]').text()).toBe('Novidades da v0.1.0-beta.7')
    // Nada é gravado enquanto a pessoa não interage.
    expect(saved.some((s) => s.seenVersion === '0.1.0-beta.7')).toBe(false)
    await wrapper.get('[data-test="rn-dismiss"]').trigger('click')
    expect(wrapper.find('[data-test="rn-notice"]').exists()).toBe(false)
    expect(saved.at(-1)).toMatchObject({ seenVersion: '0.1.0-beta.7' })
    await wrapper.get('[data-test="rn-chip"]').trigger('click')
    expect(wrapper.find('[data-test="rn-drawer"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="rn-chip"]').exists()).toBe(false)
  })

  it('gaveta: abas por versão, filtros, item recolhido com antes/agora, Esc fecha', async () => {
    const { wrapper, saved } = await mountApp('/', fakeGateway(), updated())
    await wrapper.get('[data-test="rn-open"]').trigger('click')
    const drawer = wrapper.get('[data-test="rn-drawer"]')
    expect(saved.at(-1)).toMatchObject({ seenVersion: '0.1.0-beta.7' })
    expect(drawer.text()).toContain('Atualizado para v0.1.0-beta.7')
    expect(drawer.text()).toContain('27 de nov. de 2026')
    expect(drawer.get('[data-test="rn-tab-0.1.0-beta.7"]').attributes('aria-selected')).toBe('true')
    expect(drawer.get('[data-test="rn-tab-0.1.0-beta.7"]').text()).toContain('instalada')
    // Só o primeiro item abre: um GIF/detalhe por vez.
    expect(drawer.findAll('[data-test="rn-item"]')).toHaveLength(13)
    expect(drawer.findAll('[data-test="rn-detail"]')).toHaveLength(1)
    expect(drawer.get('[data-test="rn-detail"]').text()).toContain('Definitivo ou Lixeira')
    // Versão antiga: só texto (o pacote leva GIF apenas da mais recente).
    expect(drawer.find('[data-test="rn-media"]').exists()).toBe(false)
    await drawer.get('[data-test="rn-filter-fixed"]').trigger('click')
    expect(drawer.findAll('[data-test="rn-item"]')).toHaveLength(2)
    const fix = drawer.get('[data-test="rn-fix"]')
    expect(fix.text()).toContain('Antes')
    expect(fix.text()).toContain('Agora · v0.1.0-beta.7')
    expect(fix.text()).toContain(String.raw`C:\Windows\Installer`)
    // Abrir o segundo e recolher o primeiro.
    const items = drawer.findAll('[data-test="rn-item"] > button')
    await items[1]!.trigger('click')
    await items[0]!.trigger('click')
    expect(items[0]!.attributes('aria-expanded')).toBe('false')
    expect(items[1]!.attributes('aria-expanded')).toBe('true')
    await drawer.get('[data-test="rn-expand"]').trigger('click')
    expect(drawer.findAll('[data-test="rn-detail"]')).toHaveLength(2)
    expect(drawer.find('[data-test="rn-expand"]').exists()).toBe(false)
    // Versão pulada na própria aba, sem filtro de correções (não teve).
    await drawer.get('[data-test="rn-tab-0.1.0-beta.6"]').trigger('click')
    expect(drawer.text()).toContain('Barra de status e fluxo passo a passo')
    // O rótulo cita a versão instalada, não a aba aberta.
    expect(drawer.text()).toContain('Atualizado para v0.1.0-beta.7')
    expect(drawer.text()).not.toContain('Atualizado para v0.1.0-beta.6')
    expect(drawer.find('[data-test="rn-filter-fixed"]').exists()).toBe(false)
    expect(drawer.findAll('[data-test="rn-item"]')).toHaveLength(5)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await flushPromises()
    expect(wrapper.find('[data-test="rn-drawer"]').exists()).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.find('[data-test="rn-drawer"]').exists()).toBe(false)
    // Esc com a gaveta fechada não faz nada.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  })

  it('versão mais recente: GIF no item aberto, com texto alternativo; sem correções, sem atalho para elas', async () => {
    const { wrapper, pinia } = await mountApp('/', fakeGateway(), {
      updater: fakeUpdater({ appVersion: vi.fn(async () => '0.1.0-beta.10') }),
      saved: { seenVersion: '0.1.0-beta.9' },
    })
    // GIF só existe quando gravado para a versão: aqui, injetado no item aberto.
    const [newest, ...rest] = useReleaseNotesStore(pinia).catalog
    const [first, ...items] = newest!.items.filter((i) => i.kind !== 'fixed')
    const gif = { src: 'rn-release-notes.gif', alt: { pt: 'O aviso acima da barra de status abre a gaveta.', en: 'The notice above the status bar opens the drawer.' } }
    const patched = { ...newest!, items: [{ ...first!, media: gif }, ...items] }
    useReleaseNotesStore(pinia).catalog = [patched, ...rest]
    useReleaseNotesStore(pinia).pending = [patched]
    await flushPromises()
    expect(wrapper.find('[data-test="rn-open-fixes"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="rn-count-fixed"]').exists()).toBe(false)
    await wrapper.get('[data-test="rn-open"]').trigger('click')
    expect(wrapper.find('[role="tablist"]').exists()).toBe(false)
    const media = wrapper.get('[data-test="rn-media"]')
    expect(media.attributes('src')).toContain('rn-release-notes')
    expect(media.attributes('loading')).toBe('lazy')
    expect(media.attributes('alt')).toContain('barra de status')
  })

  it('histórico com várias séries: estável recolhe as betas, filtro por tipo e séries anteriores', async () => {
    const { wrapper, pinia } = await mountApp('/configuracoes/atualizacoes', fakeGateway(), {
      updater: fakeUpdater({ appVersion: vi.fn(async () => '0.4.0') }),
    })
    const text = (s: string) => ({ pt: s, en: s })
    const mk = (version: string, date: string, kinds: ('new' | 'fixed' | 'known')[]) => ({
      version,
      date,
      headline: text(`H ${version}`),
      summary: text('s'),
      items: kinds.map((kind, i) => ({ id: `${version}-${i}`, kind, area: text('a'), title: text('t'), body: text('b') })),
    })
    useReleaseNotesStore(pinia).catalog = [
      mk('0.4.0', '2027-03-01', ['new']),
      mk('0.4.0-beta.1', '2027-02-20', ['fixed', 'known']),
      mk('0.3.0', '2027-02-01', ['new', 'new']),
      mk('0.2.0-beta.2', '2027-01-10', ['known']),
      mk('0.2.0-beta.1', '2027-01-05', ['new']),
      mk('0.1.0', '2026-12-01', ['new']),
    ]
    await flushPromises()
    const vh = () => wrapper.get('[data-test="rn-versions"]')
    expect(vh().get('[data-test="series-0.4.0"]').attributes('data-open')).toBe('true')
    expect(vh().get('[data-test="series-0.4.0"] .grp-head').text()).toContain('estável')
    expect(vh().get('[data-test="series-0.3.0"]').attributes('data-open')).toBe('false')
    expect(vh().get('[data-test="series-0.3.0"] .grp-head').text()).toContain('1 versão')
    expect(vh().get('[data-test="rn-see-0.4.0"]').text()).toContain('1 novidade')
    // A beta da série com estável fica recolhida.
    expect(vh().find('[data-test="rn-see-0.4.0-beta.1"]').exists()).toBe(false)
    expect(vh().get('[data-test="unfold-0.4.0"]').text()).toBe('1 beta desta série')
    await vh().get('[data-test="unfold-0.4.0"]').trigger('click')
    expect(vh().get('[data-test="rn-see-0.4.0-beta.1"]').text()).toContain('1 correção')
    expect(vh().get('[data-test="rn-see-0.4.0-beta.1"]').text()).toContain('1 conhecido')
    expect(vh().get('[data-test="unfold-0.4.0"]').text()).toBe('Recolher betas')
    await vh().get('[data-test="unfold-0.4.0"]').trigger('click')
    expect(vh().find('[data-test="rn-see-0.4.0-beta.1"]').exists()).toBe(false)
    // Só as 3 séries mais novas; a mais antiga (e a linha de anteriores) atrás do botão.
    expect(vh().find('[data-test="series-0.1.0"]').exists()).toBe(false)
    expect(vh().find('[data-test="vh-before"]').exists()).toBe(false)
    expect(vh().get('[data-test="vh-more"]').text()).toContain('Mostrar séries anteriores')
    await vh().get('[data-test="vh-more"]').trigger('click')
    expect(vh().find('[data-test="series-0.1.0"]').exists()).toBe(true)
    expect(vh().get('[data-test="vh-before"]').text()).toContain('v0.1.0')
    expect(vh().get('[data-test="vh-more"]').text()).toBe('Mostrar só as recentes')
    // Filtro: estáveis e betas, com contagem.
    expect(vh().get('[data-test="vh-filter"]').text()).toContain('Todas 6')
    expect(vh().get('[data-test="vh-filter"]').text()).toContain('Estáveis 3')
    expect(vh().get('[data-test="vh-filter"]').text()).toContain('Beta 3')
    await vh().get('[data-test="vh-filter-stable"]').setValue(true)
    expect(vh().find('[data-test="series-0.2.0"]').exists()).toBe(false)
    expect(vh().find('[data-test="unfold-0.4.0"]').exists()).toBe(false)
    expect(vh().find('[data-test="vh-more"]').exists()).toBe(false)
    await vh().get('[data-test="vh-filter-beta"]').setValue(true)
    expect(vh().find('[data-test="series-0.3.0"]').exists()).toBe(false)
    expect(vh().get('[data-test="series-0.2.0"]').attributes('data-open')).toBe('false')
    // Beta da série com estável, sem a estável na lista: aparece direto.
    expect(vh().find('[data-test="rn-see-0.4.0-beta.1"]').exists()).toBe(true)
    await vh().get('[data-test="vh-filter-all"]').setValue(true)
    expect(vh().find('[data-test="series-0.3.0"]').exists()).toBe(true)
  })

  it('“Correções” no aviso abre filtrado; “Abrir” leva à tela e fecha a gaveta', async () => {
    const { wrapper, router } = await mountApp('/', fakeGateway(), updated())
    await wrapper.get('[data-test="rn-open-fixes"]').trigger('click')
    expect(wrapper.get('[data-test="rn-filter-fixed"]').attributes('aria-pressed')).toBe('true')
    await wrapper.get('[data-test="rn-filter-new"]').trigger('click')
    await wrapper.get('[data-test="rn-expand"]').trigger('click')
    await wrapper.get('[data-test="rn-go-b7-rules"]').trigger('click')
    // Configurações é carregada sob demanda: espera o import dinâmico.
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/configuracoes/regras'))
    expect(wrapper.find('[data-test="rn-drawer"]').exists()).toBe(false)
  })

  it('Configurações: liga/desliga e histórico de versões abre só a escolhida', async () => {
    const { wrapper, saved } = await mountApp('/configuracoes/atualizacoes', fakeGateway(), {
      updater: fakeUpdater({ appVersion: vi.fn(async () => '0.1.0-beta.7') }),
      saved: { seenVersion: '0.1.0-beta.7' },
    })
    expect(wrapper.find('[data-test="rn-notice"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="rn-chip"]').exists()).toBe(false)
    const versions = wrapper.get('[data-test="rn-versions"]')
    expect(versions.text()).toContain('5 versões')
    // Série da instalada aberta; só betas: sem filtro e sem "séries anteriores".
    const series = versions.get('[data-test="series-0.1.0"]')
    expect(series.attributes('data-open')).toBe('true')
    expect(series.get('.grp-head').text()).toContain('em beta')
    expect(series.get('.grp-head').text()).toContain('instalada')
    expect(series.get('.grp-head').text()).toContain('5 versões · 26 de nov. – 5 de dez.')
    expect(versions.find('[data-test="vh-filter"]').exists()).toBe(false)
    expect(versions.find('[data-test="vh-more"]').exists()).toBe(false)
    const b7 = versions.get('[data-test="rn-see-0.1.0-beta.7"]')
    expect(b7.text()).toContain('v0.1.0-beta.7')
    expect(b7.text()).toContain('instalada')
    expect(b7.text()).toContain('Lixeira, mapa do volume e duplicados')
    expect(b7.text()).toContain('27 de nov. de 2026')
    expect(b7.text()).toContain('8 novidades')
    expect(b7.text()).toContain('2 correções')
    expect(b7.text()).toContain('3 conhecidos')
    expect(versions.get('[data-test="rn-see-0.1.0-beta.6"]').text()).not.toContain('correç')
    expect(versions.get('[data-test="rn-see-0.1.0-beta.6"]').text()).not.toContain('instalada')
    // Versões anteriores ao catálogo: uma linha só, sem botão.
    expect(versions.get('[data-test="vh-before"]').text()).toBe('Versões anteriores à v0.1.0-beta.6: sem notas no app.')
    await series.get('.grp-head').trigger('click')
    expect(series.attributes('data-open')).toBe('false')
    await series.get('.grp-head').trigger('click')
    await wrapper.get('[data-test="release-notes"]').setValue(false)
    expect(saved.at(-1)).toMatchObject({ releaseNotes: false })
    await wrapper.get('[data-test="rn-see-0.1.0-beta.6"]').trigger('click')
    const drawer = wrapper.get('[data-test="rn-drawer"]')
    expect(drawer.text()).toContain('Histórico de versões')
    expect(drawer.find('[role="tablist"]').exists()).toBe(false)
    await drawer.get('.drawer-scrim').trigger('click')
    expect(wrapper.find('[data-test="rn-drawer"]').exists()).toBe(false)
    await wrapper.get('[data-test="rn-see-0.1.0-beta.7"]').trigger('click')
    await wrapper.get('[data-test="rn-close"]').trigger('click')
    expect(wrapper.find('[data-test="rn-drawer"]').exists()).toBe(false)
  })
})
