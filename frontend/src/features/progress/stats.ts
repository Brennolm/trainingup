// Pure helpers for Progresso (SPEC 5.8): pending changes on top of the API data, the 7-day moving
// average and the period filter. Dates are local calendar days (YYYY-MM-DD).
import type { OutboxItem } from '../workout/offline'
import type { BodyWeight, MeasurementEntry } from './bodyApi'

const DAY_MS = 86_400_000

/** Whole days from a to b ("2026-12-01" → "2026-12-08" = 7). */
export function daysBetween(a: string, b: string): number {
  const utc = (d: string) =>
    Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))
  return Math.round((utc(b) - utc(a)) / DAY_MS)
}

/** Weights with the changes still waiting in the queue applied (offline, or before they were sent). */
export function applyPendingWeights(weights: BodyWeight[], queue: OutboxItem[]): BodyWeight[] {
  const byDate = new Map(weights.map((w) => [w.date, w]))
  for (const item of queue) {
    if (item.kind !== 'weight') continue
    if (item.weightKg === null) byDate.delete(item.date)
    else byDate.set(item.date, { date: item.date, weight_kg: item.weightKg })
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** Measurement days with the queued changes applied; a day left without values disappears. */
export function applyPendingMeasurements(
  entries: MeasurementEntry[],
  queue: OutboxItem[],
): MeasurementEntry[] {
  const byDate = new Map(entries.map((e) => [e.date, { ...e.values }]))
  for (const item of queue) {
    if (item.kind !== 'measurements') continue
    const values = byDate.get(item.date) ?? {}
    for (const [type, value] of Object.entries(item.values)) {
      if (value === null) delete values[type]
      else values[type] = value
    }
    byDate.set(item.date, values)
  }
  return [...byDate.entries()]
    .filter(([, values]) => Object.keys(values).length > 0)
    .map(([date, values]) => ({ date, values }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

export type WeightPoint = BodyWeight & { average_kg: number }

/**
 * SPEC 5.8: 7-day moving average. Each day's average uses the weights of that day and the six
 * before it (calendar days, so missing days just mean fewer weights in the window).
 */
export function movingAverage(weights: BodyWeight[]): WeightPoint[] {
  return weights.map((w, i) => {
    const window: number[] = []
    for (let j = i; j >= 0 && daysBetween(weights[j].date, w.date) < 7; j--) window.push(weights[j].weight_kg)
    const average = window.reduce((sum, v) => sum + v, 0) / window.length
    return { ...w, average_kg: Math.round(average * 100) / 100 }
  })
}

export type Period = '30' | '90' | '365' | 'all'

/** Points of the last N days up to today (inclusive), or all. */
export function inPeriod<T extends { date: string }>(points: T[], period: Period, today: string): T[] {
  if (period === 'all') return points
  return points.filter((p) => daysBetween(p.date, today) < Number(period))
}
