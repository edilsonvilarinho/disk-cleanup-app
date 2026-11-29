import { describe, expect, it } from 'vitest'
import { forecastFull, FORECAST_MIN_SCANS } from './forecast'
import type { ScanSnapshot } from './history'

const GIB = 1024 ** 3
const DAY = 86_400_000

function snap(day: number, usedGb: number, volumeRoot = 'C:\\', totalGb = 476): ScanSnapshot {
  return {
    id: `s${day}-${volumeRoot}`,
    at: new Date(Date.UTC(2026, 7, 3) + day * DAY).toISOString(),
    volumeRoot,
    profilePath: null,
    depth: 2,
    totalBytes: totalGb * GIB,
    usedBytes: usedGb * GIB,
    freeBytes: (totalGb - usedGb) * GIB,
    files: 0,
    unreadable: 0,
    elapsedMs: 0,
    roots: [],
    profile: [],
  }
}

describe('forecastFull', () => {
  it('crescimento constante: dias até encher no ritmo das varreduras', () => {
    // +1 GB/dia, 64 GB livres na última.
    const snaps = [0, 14, 28, 42].map((d) => snap(d, 370 + d))
    const f = forecastFull(snaps)
    expect(f).toEqual({ kind: 'days', days: 64, perWeekBytes: 7 * GIB, scans: 4 })
  })

  it('poucas varreduras ou intervalo curto: sem previsão, dizendo por quê', () => {
    expect(forecastFull([])).toEqual({ kind: 'insufficient', scans: 0, spanDays: 0 })
    const three = [0, 14, 28].map((d) => snap(d, 370 + d))
    expect(forecastFull(three)).toEqual({ kind: 'insufficient', scans: 3, spanDays: 28 })
    const short = [0, 2, 4, 6].map((d) => snap(d, 370 + d))
    expect(forecastFull(short)).toMatchObject({ kind: 'insufficient', scans: FORECAST_MIN_SCANS, spanDays: 6 })
  })

  it('estável ou encolhendo não vira previsão de disco cheio', () => {
    const flat = [0, 14, 28, 42].map((d, i) => snap(d, 400 + (i % 2) * 0.01))
    expect(forecastFull(flat).kind).toBe('not_growing')
    const shrinking = [0, 14, 28, 42].map((d) => snap(d, 420 - d / 7))
    expect(forecastFull(shrinking).kind).toBe('not_growing')
  })

  it('só usa varreduras do volume da mais recente', () => {
    const snaps = [...[0, 14, 28, 42].map((d) => snap(d, 370 + d)), snap(43, 10, 'D:\\', 1863)]
    expect(forecastFull(snaps)).toEqual({ kind: 'insufficient', scans: 1, spanDays: 0 })
    const back = [...snaps, snap(44, 414)]
    expect(forecastFull(back)).toMatchObject({ kind: 'days', scans: 5 })
  })

  it('crescimento muito lento (mais de 10 anos) não vira número', () => {
    const slow = [0, 14, 28, 42].map((d) => snap(d, 100 + d * 0.01))
    expect(forecastFull(slow).kind).toBe('far')
  })
})
