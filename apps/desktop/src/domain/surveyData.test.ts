import { describe, expect, it } from 'vitest'
import { exportRows, searchFiles, toCsv, toJson } from './surveyData'
import type { FileDto, SurveyDto } from './models'
import { survey } from '../test/fixtures'

const DAY = 86_400
const NOW = 1_800_000_000

const files: FileDto[] = [
  { path: 'C:\\Users\\u\\Downloads\\Win11.iso', bytes: 5_800, modified: NOW - 150 * DAY },
  { path: 'C:\\Users\\u\\Videos\\aula.mp4', bytes: 1_200, modified: NOW - 31 * DAY },
  { path: 'D:\\backups\\celular.tar', bytes: 2_200, modified: null },
]

describe('busca na varredura', () => {
  it('filtra por nome ou caminho sem diferenciar maiúsculas, tamanho e idade', () => {
    const find = (f: Parameters<typeof searchFiles>[1]) => searchFiles(files, f, NOW).map((x) => x.path.split('\\').pop())
    expect(find({ query: '', minBytes: 0, minAgeDays: 0 })).toEqual(['Win11.iso', 'celular.tar', 'aula.mp4'])
    expect(find({ query: 'DOWNLOADS', minBytes: 0, minAgeDays: 0 })).toEqual(['Win11.iso'])
    expect(find({ query: '.mp4', minBytes: 0, minAgeDays: 0 })).toEqual(['aula.mp4'])
    expect(find({ query: '', minBytes: 2_000, minAgeDays: 0 })).toEqual(['Win11.iso', 'celular.tar'])
    // Idade desconhecida não passa no filtro de idade.
    expect(find({ query: '', minBytes: 0, minAgeDays: 90 })).toEqual(['Win11.iso'])
  })
})

describe('exportar a varredura', () => {
  const dto: SurveyDto = { ...survey, topFiles: files }

  it('pastas do 1º nível, até o 2º nível ou os maiores arquivos', () => {
    expect(exportRows(dto, 'level1', 'C:\\').map((r) => r.path)).toEqual(['C:\\Users', 'C:\\Windows'])
    expect(exportRows(dto, 'level2', 'C:\\').map((r) => r.path)).toEqual(['C:\\Users', 'C:\\Windows', 'C:\\Users\\u'])
    const top = exportRows(dto, 'files', 'C:\\')
    expect(top[0]).toEqual({ path: 'C:\\Users\\u\\Downloads\\Win11.iso', bytes: 5_800, modified: NOW - 150 * DAY })
    expect(exportRows(dto, 'level1', '/').map((r) => r.path)).toEqual(['/Users', '/Windows'])
  })

  it('CSV com ponto e vírgula, caminho entre aspas e data ISO; JSON com os mesmos campos', () => {
    const rows = [
      { path: 'C:\\a "b"', bytes: 10, modified: 0 },
      { path: 'C:\\c', bytes: 5, modified: null },
    ]
    expect(toCsv(rows, ['caminho', 'bytes', 'modificado'])).toBe(
      'caminho;bytes;modificado\r\n"C:\\a ""b""";10;1970-01-01T00:00:00.000Z\r\n"C:\\c";5;\r\n',
    )
    const json = JSON.parse(toJson(rows, { volume: 'C:\\', scannedAt: '2026-11-28T10:00:00.000Z' }))
    expect(json).toEqual({
      volume: 'C:\\',
      scannedAt: '2026-11-28T10:00:00.000Z',
      items: [
        { path: 'C:\\a "b"', bytes: 10, modified: '1970-01-01T00:00:00.000Z' },
        { path: 'C:\\c', bytes: 5, modified: null },
      ],
    })
  })
})
