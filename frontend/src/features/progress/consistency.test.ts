import { describe, expect, it } from 'vitest'
import { mondayOf, periodStart, share, weeklyConsistency, type ConsistencyInput } from './consistency'
import { localDate } from '../workout/format'

// Wednesday, 2026-12-16.
const today = new Date(2026, 11, 16, 15, 0)
const base: ConsistencyInput = {
  today,
  weeks: 3,
  workoutDates: [],
  plannedWorkouts: 3,
  checks: [],
  mealsOn: () => 4,
}
const eaten = (date: string, n = 1) =>
  Array.from({ length: n }, (_, i) => ({
    date,
    meal_id: i + 1,
    meal_name: `M${i}`,
    status: 'eaten' as const,
  }))

describe('weeks', () => {
  it('start on Monday', () => {
    expect(localDate(mondayOf(today))).toBe('2026-12-14')
    expect(localDate(mondayOf(new Date(2026, 11, 20)))).toBe('2026-12-14') // Sunday
    expect(localDate(mondayOf(new Date(2026, 11, 14)))).toBe('2026-12-14')
    expect(localDate(periodStart(today, 3))).toBe('2026-11-30')
  })
})

describe('weeklyConsistency', () => {
  it('shows nothing for someone who never logs', () => {
    const weeks = weeklyConsistency(base)
    expect(weeks.map((w) => w.start)).toEqual(['2026-12-14', '2026-12-07', '2026-11-30'])
    expect(weeks.every((w) => w.workouts === null && w.meals === null)).toBe(true)
  })

  it('counts days with a workout against the plan, from the first logged week on', () => {
    const weeks = weeklyConsistency({
      ...base,
      // Two workouts on the same day count once.
      workoutDates: ['2026-12-08', '2026-12-10', '2026-12-10', '2026-12-14'],
    })
    expect(weeks[0].workouts).toEqual({ done: 1, planned: 3 })
    expect(weeks[1].workouts).toEqual({ done: 2, planned: 3 })
    expect(weeks[2].workouts).toBeNull() // before the first workout
  })

  it('hides workouts without a plan', () => {
    const weeks = weeklyConsistency({ ...base, plannedWorkouts: null, workoutDates: ['2026-12-14'] })
    expect(weeks[0].workouts).toBeNull()
  })

  it('counts meals eaten against the meals of the plan up to today, only in weeks with checks', () => {
    const weeks = weeklyConsistency({
      ...base,
      checks: [
        ...eaten('2026-12-14', 4),
        ...eaten('2026-12-15', 2),
        { date: '2026-12-15', meal_id: 3, meal_name: 'Lanche', status: 'skipped' },
        // An old plan with more meals: never more than the day has.
        ...eaten('2026-12-16', 6),
      ],
    })
    // Mon–Wed: 3 days × 4 meals.
    expect(weeks[0].meals).toEqual({ eaten: 10, planned: 12 })
    expect(weeks[1].meals).toBeNull()
  })

  it('a week with only "não comi" still shows (the person uses the check)', () => {
    const weeks = weeklyConsistency({
      ...base,
      checks: [{ date: '2026-12-09', meal_id: 1, meal_name: 'Café', status: 'skipped' }],
    })
    expect(weeks[1].meals).toEqual({ eaten: 0, planned: 28 })
  })

  it('uses the meals of each day (training and rest days)', () => {
    const weeks = weeklyConsistency({
      ...base,
      mealsOn: (d) => (d.getDay() === 1 ? 5 : 4),
      checks: eaten('2026-12-14'),
    })
    expect(weeks[0].meals).toEqual({ eaten: 1, planned: 13 })
  })

  it('hides the diet without a diet plan', () => {
    expect(weeklyConsistency({ ...base, mealsOn: null, checks: eaten('2026-12-14') })[0].meals).toBeNull()
  })
})

describe('share', () => {
  it('is a capped percentage', () => {
    expect(share(2, 3)).toBe(67)
    expect(share(4, 3)).toBe(100)
    expect(share(0, 0)).toBe(0)
  })
})
