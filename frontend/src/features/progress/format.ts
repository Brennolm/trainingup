import type { LengthUnit, WeightUnit } from '../auth/types'
import { inToCm, lbToKg, measureValue, parseDecimal, toDecimalInput, weightValue } from '../../lib/units'

/** Same limits as the API (BodyController), in metric. */
export const WEIGHT_KG = { min: 30, max: 300 }
export const MEASURE_CM = { min: 10, max: 300 }

type Parsed = { ok: true; value: number } | { ok: false; error: 'required' | 'range' }

/** Text typed in the person's unit → kg (2 decimals), checked against the limits. */
export function parseWeight(text: string, unit: WeightUnit): Parsed {
  const n = parseDecimal(text)
  if (n === null) return { ok: false, error: 'required' }
  const kg = Math.round((unit === 'lb' ? lbToKg(n) : n) * 100) / 100
  return kg < WEIGHT_KG.min || kg > WEIGHT_KG.max ? { ok: false, error: 'range' } : { ok: true, value: kg }
}

/** Text typed in cm or in → cm (1 decimal); empty is null (no measurement). */
export function parseMeasure(text: string, unit: LengthUnit): Parsed | { ok: true; value: null } {
  if (text.trim() === '') return { ok: true, value: null }
  const n = parseDecimal(text)
  if (n === null) return { ok: false, error: 'range' }
  const cm = Math.round((unit === 'ft_in' ? inToCm(n) : n) * 10) / 10
  return cm < MEASURE_CM.min || cm > MEASURE_CM.max ? { ok: false, error: 'range' } : { ok: true, value: cm }
}

export const weightInput = (kg: number, unit: WeightUnit) => toDecimalInput(weightValue(kg, unit))
export const measureInput = (cm: number, unit: LengthUnit) => toDecimalInput(measureValue(cm, unit))

/** Limits shown in the error, in the person's unit ("30 e 300 kg"). */
export function weightLimits(unit: WeightUnit) {
  return {
    min: Math.ceil(weightValue(WEIGHT_KG.min, unit)),
    max: Math.floor(weightValue(WEIGHT_KG.max, unit)),
    unit,
  }
}

export function measureLimits(unit: LengthUnit) {
  return {
    min: Math.ceil(measureValue(MEASURE_CM.min, unit)),
    max: Math.floor(measureValue(MEASURE_CM.max, unit)),
    unit: unit === 'ft_in' ? 'in' : 'cm',
  }
}

/** "+1,2" / "−0,8" / "0" (a real minus sign). */
export function signed(value: number, locale = 'pt-BR'): string {
  const rounded = Math.round(value * 10) / 10
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.abs(rounded))
  return rounded > 0 ? `+${text}` : rounded < 0 ? `−${text}` : text
}

/** "8 de dez." style date of a YYYY-MM-DD day. */
export function dayLabel(date: string, locale: string, options: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...options }).format(
    new Date(`${date}T12:00:00`),
  )
}
