import { describe, expect, it } from 'vitest'
import type { OutboxItem } from '../workout/offline'
import { parseMeasure, parseWeight, signed } from './format'
import { applyPendingMeasurements, applyPendingWeights, daysBetween, inPeriod, movingAverage } from './stats'

const w = (date: string, weight_kg: number) => ({ date, weight_kg })

describe('7-day moving average (SPEC 5.8)', () => {
  it('averages the day and the six before it, by calendar day', () => {
    const points = movingAverage([
      w('2026-12-01', 80),
      w('2026-12-02', 81),
      w('2026-12-04', 79),
      w('2026-12-07', 78), // window 01–07: 80, 81, 79, 78
      w('2026-12-08', 77), // window 02–08: 81, 79, 78, 77
      w('2026-12-20', 76), // alone in its window
    ])
    expect(points.map((p) => p.average_kg)).toEqual([80, 80.5, 80, 79.5, 78.75, 76])
  })

  it('counts days across months and years', () => {
    expect(daysBetween('2026-12-28', '2027-01-03')).toBe(6)
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(2)
  })
})

describe('period filter', () => {
  it('keeps the last N days including today, or everything', () => {
    const points = [w('2026-09-08', 1), w('2026-11-08', 2), w('2026-11-09', 3), w('2026-12-08', 4)]
    expect(inPeriod(points, '30', '2026-12-08').map((p) => p.weight_kg)).toEqual([3, 4])
    expect(inPeriod(points, '90', '2026-12-08').map((p) => p.weight_kg)).toEqual([2, 3, 4])
    expect(inPeriod(points, 'all', '2026-12-08')).toHaveLength(4)
  })
})

describe('changes waiting in the queue', () => {
  it('applies saved and removed weights on top of the API data', () => {
    const queue: OutboxItem[] = [
      { kind: 'weight', id: 'weight:2026-12-03', date: '2026-12-03', weightKg: 79 },
      { kind: 'weight', id: 'weight:2026-12-01', date: '2026-12-01', weightKg: null },
      { kind: 'weight', id: 'weight:2026-12-02', date: '2026-12-02', weightKg: 80.5 },
    ]
    expect(applyPendingWeights([w('2026-12-01', 81), w('2026-12-02', 80)], queue)).toEqual([
      w('2026-12-02', 80.5),
      w('2026-12-03', 79),
    ])
  })

  it('applies measurement changes; a day left empty disappears', () => {
    const queue: OutboxItem[] = [
      { kind: 'measurements', id: 'm:1', date: '2026-12-01', values: { '1': null } },
      { kind: 'measurements', id: 'm:2', date: '2026-12-02', values: { '1': 83, '2': 35 } },
    ]
    expect(
      applyPendingMeasurements(
        [
          { date: '2026-12-01', values: { '1': 84 } },
          { date: '2026-12-02', values: { '1': 84, '3': 100 } },
        ],
        queue,
      ),
    ).toEqual([{ date: '2026-12-02', values: { '1': 83, '2': 35, '3': 100 } }])
  })
})

describe('typed values', () => {
  it('converts lb and checks the 30–300 kg range', () => {
    expect(parseWeight('80,46', 'kg')).toEqual({ ok: true, value: 80.46 })
    expect(parseWeight('176,4', 'lb')).toEqual({ ok: true, value: 80.01 })
    expect(parseWeight('', 'kg')).toEqual({ ok: false, error: 'required' })
    expect(parseWeight('29,9', 'kg')).toEqual({ ok: false, error: 'range' })
    expect(parseWeight('700', 'lb')).toEqual({ ok: false, error: 'range' })
  })

  it('converts inches; empty means no measurement', () => {
    expect(parseMeasure('33', 'ft_in')).toEqual({ ok: true, value: 83.8 })
    expect(parseMeasure('84,5', 'cm')).toEqual({ ok: true, value: 84.5 })
    expect(parseMeasure(' ', 'cm')).toEqual({ ok: true, value: null })
    expect(parseMeasure('5', 'cm')).toEqual({ ok: false, error: 'range' })
    expect(parseMeasure('abc', 'cm')).toEqual({ ok: false, error: 'range' })
  })

  it('shows the sign of a change with a real minus', () => {
    expect(signed(-2.44)).toBe('−2,4')
    expect(signed(1.25)).toBe('+1,3')
    expect(signed(0.01)).toBe('0')
  })
})
