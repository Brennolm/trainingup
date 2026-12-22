import type { MealCheck } from '../diet/dietApi'
import { localDate } from '../workout/format'

/** One week (Monday to Sunday). A part is null when it does not apply (SPEC 5.9: never penalize). */
export type WeekConsistency = {
  /** Monday, YYYY-MM-DD. */
  start: string
  workouts: { done: number; planned: number } | null
  meals: { eaten: number; planned: number } | null
}

const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

/** Monday of the week of a date (local time, at midnight). */
export function mondayOf(date: Date): Date {
  return addDays(date, -((date.getDay() + 6) % 7))
}

/** First day of the period covered by `weeks` weeks ending in the current one. */
export function periodStart(today: Date, weeks: number): Date {
  return addDays(mondayOf(today), -7 * (weeks - 1))
}

export type ConsistencyInput = {
  today: Date
  weeks: number
  /** Local dates of every workout logged in the period (full or quick check, queued ones too). */
  workoutDates: string[]
  /** Workouts per week of the plan in use; null without a workout plan. */
  plannedWorkouts: number | null
  /** Meal checks of the period. */
  checks: MealCheck[]
  /** Meals of the diet plan in use on a day; null without a diet plan. */
  mealsOn: ((date: Date) => number) | null
}

/**
 * SPEC 5.9, newest week first.
 * - Workouts: days with a workout / workouts of the plan. Shown from the week of the first workout
 *   logged in the period on (someone who never logs sees nothing).
 * - Diet: meals marked "comi" / meals of the plan on the days up to today. Only weeks with at least
 *   one check (comi or não comi) show it.
 */
export function weeklyConsistency(input: ConsistencyInput): WeekConsistency[] {
  const today = localDate(input.today)
  const workoutDays = new Set(input.workoutDates)
  const firstWorkout = [...workoutDays].sort()[0]
  const firstWorkoutWeek = firstWorkout ? localDate(mondayOf(parseDate(firstWorkout))) : null

  const eatenByDay = new Map<string, number>()
  const checkedDays = new Set<string>()
  for (const check of input.checks) {
    checkedDays.add(check.date)
    if (check.status === 'eaten') eatenByDay.set(check.date, (eatenByDay.get(check.date) ?? 0) + 1)
  }

  const result: WeekConsistency[] = []
  const first = periodStart(input.today, input.weeks)
  for (let w = input.weeks - 1; w >= 0; w--) {
    const monday = addDays(first, 7 * w)
    const start = localDate(monday)
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
    const dates = days.map((d) => localDate(d))

    let workouts: WeekConsistency['workouts'] = null
    if (input.plannedWorkouts && firstWorkoutWeek !== null && start >= firstWorkoutWeek) {
      workouts = { done: dates.filter((d) => workoutDays.has(d)).length, planned: input.plannedWorkouts }
    }

    let meals: WeekConsistency['meals'] = null
    const upToToday = days.filter((_, i) => dates[i] <= today)
    if (input.mealsOn && upToToday.some((d) => checkedDays.has(localDate(d)))) {
      let eaten = 0
      let planned = 0
      for (const day of upToToday) {
        const count = input.mealsOn(day)
        planned += count
        eaten += Math.min(eatenByDay.get(localDate(day)) ?? 0, count)
      }
      meals = { eaten, planned }
    }

    result.push({ start, workouts, meals })
  }
  return result
}

/** "YYYY-MM-DD" → local date at midnight. */
export function parseDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Share for a bar (0–100), never above 100 (a 4th workout in a 3× plan is still a full bar). */
export function share(done: number, planned: number): number {
  return planned > 0 ? Math.min(100, Math.round((done / planned) * 100)) : 0
}
