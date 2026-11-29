// Previsão de disco cheio a partir do histórico de varreduras: regressão linear
// do espaço usado no tempo. Puro (sem I/O e sem relógio). Honesta por regra:
// com poucos dados não há previsão, e o resultado é "~N dias", nunca uma data.

import type { ScanSnapshot } from './history'

export const FORECAST_MIN_SCANS = 4
export const FORECAST_MIN_SPAN_DAYS = 14
/** Usa só as varreduras mais recentes: o ritmo de um ano atrás não vale hoje. */
export const FORECAST_WINDOW = 12
/** Abaixo disso (≈0,05 GiB/semana) o volume está estável. */
const MIN_GROWTH_PER_DAY = (0.05 * 1024 ** 3) / 7
const FAR_DAYS = 3650
const DAY_MS = 86_400_000

export type Forecast =
  | { kind: 'days'; days: number; perWeekBytes: number; scans: number }
  | { kind: 'insufficient'; scans: number; spanDays: number }
  | { kind: 'not_growing'; perWeekBytes: number; scans: number }
  | { kind: 'far'; perWeekBytes: number; scans: number }

/** Dias até o volume da varredura mais recente encher, no ritmo recente. */
export function forecastFull(snapshots: readonly ScanSnapshot[]): Forecast {
  const latest = snapshots.at(-1)
  if (!latest) return { kind: 'insufficient', scans: 0, spanDays: 0 }
  const same = snapshots.filter((s) => s.volumeRoot === latest.volumeRoot).slice(-FORECAST_WINDOW)
  const t0 = Date.parse(same[0]!.at)
  const xs = same.map((s) => (Date.parse(s.at) - t0) / DAY_MS)
  const spanDays = Math.round(xs.at(-1)!)
  if (same.length < FORECAST_MIN_SCANS || spanDays < FORECAST_MIN_SPAN_DAYS) {
    return { kind: 'insufficient', scans: same.length, spanDays }
  }
  const n = same.length
  const mx = xs.reduce((a, x) => a + x, 0) / n
  const my = same.reduce((a, s) => a + s.usedBytes, 0) / n
  let sxy = 0
  let sxx = 0
  same.forEach((s, i) => {
    sxy += (xs[i]! - mx) * (s.usedBytes - my)
    sxx += (xs[i]! - mx) ** 2
  })
  const perDay = sxy / sxx
  const perWeekBytes = Math.round(perDay * 7)
  if (perDay < MIN_GROWTH_PER_DAY) return { kind: 'not_growing', perWeekBytes, scans: n }
  const days = Math.round(latest.freeBytes / perDay)
  if (days > FAR_DAYS) return { kind: 'far', perWeekBytes, scans: n }
  return { kind: 'days', days, perWeekBytes, scans: n }
}
