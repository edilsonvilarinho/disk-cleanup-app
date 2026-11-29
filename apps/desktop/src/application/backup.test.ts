import { createPinia, setActivePinia } from 'pinia'
import { createApp } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { fakeGateway } from '../test/fakeGateway'
import { fakeUpdater } from '../test/fakeUpdater'
import { exporterPlugin, type ReportExporter } from './exporter'
import { gatewayPlugin } from './gatewayPlugin'
import { settingsPlugin } from './settings'
import { useBackupStore } from './stores/backup'
import { useSettingsStore } from './stores/settings'
import { useUpdateStore } from './stores/update'
import { updaterPlugin } from './updater'

function setup(exporter: Partial<ReportExporter> = {}) {
  const saved: unknown[] = []
  const pinia = createPinia()
  pinia.use(gatewayPlugin(fakeGateway()))
  pinia.use(settingsPlugin({ load: () => null, save: (s) => saved.push(structuredClone(s)) }))
  pinia.use(updaterPlugin(fakeUpdater()))
  pinia.use(
    exporterPlugin({
      print: vi.fn(),
      renderPng: vi.fn(),
      savePng: vi.fn(),
      saveText: vi.fn(async () => 'c.json'),
      openJson: vi.fn(async () => null),
      ...exporter,
    } as ReportExporter),
  )
  createApp({}).use(pinia)
  setActivePinia(pinia)
  return { store: useBackupStore(), saved }
}

describe('backup store', () => {
  it('grava a versão do app no arquivo quando ela é conhecida', async () => {
    const saveText = vi.fn(async (_f: 'json' | 'csv', _c: string, _n: string): Promise<string | null> => 'c.json')
    const { store } = setup({ saveText })
    useUpdateStore().version = '0.1.0-beta.9'
    await store.exportFile(new Date('2026-11-28T00:00:00Z'))
    const content = saveText.mock.calls[0]![1]
    expect(JSON.parse(content).appVersion).toBe('0.1.0-beta.9')
    expect(saveText.mock.calls[0]![2]).toBe('disk-cleanup-config-2026-11-28.json')
  })

  it('aplicar sem prévia ou sem confirmação não muda nada', async () => {
    const file = JSON.stringify({ app: 'disk-cleanup', kind: 'settings', version: 1, settings: { language: 'en' } })
    const { store, saved } = setup({ openJson: vi.fn(async () => file) })
    store.apply()
    expect(saved).toHaveLength(0)
    await store.importFile()
    expect(store.status).toBe('preview')
    store.apply()
    expect(saved).toHaveLength(0)
    store.acknowledged = true
    store.apply()
    expect(useSettingsStore().language).toBe('en')
    expect(store.status).toBe('applied')
  })
})
