import type { TFunction } from 'i18next'
import type { WeightUnit } from '../auth/types'
import { kgToLb, lbToKg, parseDecimal } from '../../lib/units'
import type { LoggedSet, WorkoutPlanExercise } from './workoutPlansApi'

/** A load as the person sees it: kg or lb, up to one decimal ("42,5"). */
export function loadValue(kg: number, unit: WeightUnit, locale = 'pt-BR'): string {
  const value = unit === 'lb' ? kgToLb(kg) : kg
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
}

/** "40 kg", or "Peso do corpo" when there is no load. */
export function formatLoad(kg: number | null, unit: WeightUnit, t: TFunction): string {
  return kg === null || kg === 0 ? t('exercise.bodyweight') : `${loadValue(kg, unit)} ${unit}`
}

/** Text typed in a load field (person's unit) → kg with 2 decimals; empty = body weight. */
export function inputToKg(text: string, unit: WeightUnit): number | null {
  const n = parseDecimal(text)
  if (n === null || n <= 0) return null
  return Math.round((unit === 'lb' ? lbToKg(n) : n) * 100) / 100
}

/** kg → text for a load field ("" for body weight). */
export function kgToInput(kg: number | null, unit: WeightUnit): string {
  if (kg === null || kg === 0) return ''
  const value = unit === 'lb' ? kgToLb(kg) : kg
  return String(Math.round(value * 10) / 10).replace('.', ',')
}

/** "40 kg × 10" (or "10 reps" for body weight). */
export function formatSet(set: LoggedSet, unit: WeightUnit, t: TFunction): string {
  return set.load_kg === null || set.load_kg === 0
    ? t('workout.session.repsOnly', { reps: set.reps })
    : t('workout.session.setValue', { load: `${loadValue(set.load_kg, unit)} ${unit}`, reps: set.reps })
}

/** "10–15" or "8" when the range is a single number. */
export function repsRange(item: Pick<WorkoutPlanExercise, 'reps_min' | 'reps_max'>): string {
  return item.reps_min === item.reps_max ? String(item.reps_min) : `${item.reps_min}–${item.reps_max}`
}

/** "3 × 10–15 · descanso 90 s". */
export function prescription(item: WorkoutPlanExercise, t: TFunction): string {
  return t('workout.plan.prescription', { sets: item.sets, reps: repsRange(item), rest: item.rest_seconds })
}

/** "52 min" or "1 h 05 min". */
export function formatDuration(seconds: number, t: TFunction): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return t('workout.duration.minutes', { minutes })
  return t('workout.duration.hours', {
    hours: Math.floor(minutes / 60),
    minutes: String(minutes % 60).padStart(2, '0'),
  })
}

/** "1:30" for the rest timer and the session clock. */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** UUID made on the device (the API stores each one once, phase 8.6). */
export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

/** Local date as YYYY-MM-DD (not UTC: a late-night workout belongs to that day). */
export function localDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * SPEC 5.5 item 7 (double progression): every set of the last session reached the top of the
 * rep range → suggest more load this time.
 */
export function shouldAddLoad(item: WorkoutPlanExercise): boolean {
  const sets = item.last?.sets ?? []
  return sets.length >= item.sets && sets.every((s) => s.reps >= item.reps_max)
}

/** Monday-first weekday key of a date. */
export function weekdayOf(date: Date): 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun' {
  return (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[date.getDay()]
}
