import type { TFunction } from 'i18next'
import { weekdayOf } from '../workout/format'
import type { Weekday } from '../questionnaire/types'
import type {
  DayType,
  DietPlan,
  DietPlanDay,
  DietPlanItem,
  DietPlanMeal,
  Food,
  Macros,
  MealCheck,
} from './dietApi'

export const ZERO: Macros = { kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0 }

/** Nutrients of a quantity of a food (the base keeps them per 100 g). */
export function foodMacros(
  food: Pick<Food, 'kcal' | 'protein_g' | 'fat_g' | 'carbs_g'>,
  grams: number,
): Macros {
  const f = grams / 100
  return {
    kcal: food.kcal * f,
    protein_g: food.protein_g * f,
    fat_g: food.fat_g * f,
    carbs_g: food.carbs_g * f,
  }
}

export function sumMacros(list: Macros[]): Macros {
  return list.reduce(
    (a, b) => ({
      kcal: a.kcal + b.kcal,
      protein_g: a.protein_g + b.protein_g,
      fat_g: a.fat_g + b.fat_g,
      carbs_g: a.carbs_g + b.carbs_g,
    }),
    ZERO,
  )
}

export const itemMacros = (item: Pick<DietPlanItem, 'food' | 'grams'>) => foodMacros(item.food, item.grams)
export const mealMacros = (meal: Pick<DietPlanMeal, 'items'>) => sumMacros(meal.items.map(itemMacros))
export const dayMacros = (day: Pick<DietPlanDay, 'meals'>) => sumMacros(day.meals.map(mealMacros))

const number = (n: number, digits = 1) =>
  new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(n)

/** "1.931" (whole numbers, pt-BR grouping). */
export const formatNumber = (n: number) => number(Math.round(n), 0)

/** "350 g" (quantities are always grams, SPEC 2.3). */
export const formatGrams = (grams: number) => `${number(Math.round(grams))} g`

/** "520 kcal · P 40 g · C 55 g · G 15 g". */
export function macrosLine(m: Macros, t: TFunction): string {
  return t('diet.macros.line', {
    kcal: number(Math.round(m.kcal), 0),
    protein: number(Math.round(m.protein_g), 0),
    carbs: number(Math.round(m.carbs_g), 0),
    fat: number(Math.round(m.fat_g), 0),
  })
}

/**
 * The household measure shown with the grams: "2 unidades", "1,5 colher de sopa". Foods rounded
 * by unit count whole measures; others go to the nearest half. Null without a measure (or when
 * the quantity is under half a measure).
 */
export function measureText(
  food: Pick<Food, 'measure' | 'measure_plural' | 'measure_g' | 'by_unit'>,
  grams: number,
) {
  if (!food.measure || !food.measure_g) return null
  const raw = grams / food.measure_g
  const count = food.by_unit ? Math.round(raw) : Math.round(raw * 2) / 2
  if (count <= 0) return null
  return `${number(count)} ${count < 2 ? food.measure : (food.measure_plural ?? food.measure)}`
}

/** "150 g · 1 unidade". */
export function quantity(food: Parameters<typeof measureText>[0], grams: number): string {
  const measure = measureText(food, grams)
  return measure ? `${formatGrams(grams)} · ${measure}` : formatGrams(grams)
}

/** The kind of day a date is in this plan: its only day, or training/rest by the weekday. */
export function dayTypeOn(plan: Pick<DietPlan, 'days' | 'training_weekdays'>, date: Date): DayType {
  if (plan.days.some((d) => d.day_type === 'all')) return 'all'
  return plan.training_weekdays.includes(weekdayOf(date)) ? 'training' : 'rest'
}

export function dayOn(plan: DietPlan, date: Date): DietPlanDay | undefined {
  const type = dayTypeOn(plan, date)
  return plan.days.find((d) => d.day_type === type) ?? plan.days[0]
}

const WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

export type ShoppingItem = {
  food: Food
  /** As eaten (cooked, when it is cooked). */
  grams: number
  /** Cooked foods: about how much to buy raw (SPEC 5.3: "150 g arroz cozido (≈ 55 g cru)"). */
  rawGrams: number | null
}
export type ShoppingSection = { category: string; items: ShoppingItem[] }

/** Rounded up to 10 g: a list should never come out short. */
const roundUp = (grams: number) => Math.ceil(grams / 10) * 10

/**
 * SPEC 6.4 Lista de compras: one week of the active plan (training days by the weekdays), every
 * food summed, grouped by category. `otherLabel` names foods without a category (own foods).
 */
export function shoppingList(plan: DietPlan, otherLabel: string): ShoppingSection[] {
  const totals = new Map<number, { food: Food; grams: number }>()
  for (const weekday of WEEK) {
    const type: DayType = plan.days.some((d) => d.day_type === 'all')
      ? 'all'
      : plan.training_weekdays.includes(weekday)
        ? 'training'
        : 'rest'
    const day = plan.days.find((d) => d.day_type === type) ?? plan.days[0]
    for (const item of day?.meals.flatMap((m) => m.items) ?? []) {
      const entry = totals.get(item.food.id) ?? { food: item.food, grams: 0 }
      entry.grams += item.grams
      totals.set(item.food.id, entry)
    }
  }

  const sections = new Map<string, ShoppingItem[]>()
  for (const { food, grams } of totals.values()) {
    const category = food.category ?? otherLabel
    const items = sections.get(category) ?? []
    items.push({
      food,
      grams: food.by_unit ? grams : roundUp(grams),
      rawGrams: food.raw_factor ? roundUp(grams * food.raw_factor) : null,
    })
    sections.set(category, items)
  }
  return [...sections.entries()]
    .map(([category, items]) => ({
      category,
      items: items.sort((a, b) => a.food.name.localeCompare(b.food.name, 'pt-BR')),
    }))
    .sort((a, b) =>
      a.category === otherLabel
        ? 1
        : b.category === otherLabel
          ? -1
          : a.category.localeCompare(b.category, 'pt-BR'),
    )
}

/** Checks with the changes still waiting in the offline queue applied (last one wins). */
export function applyPendingChecks(
  checks: MealCheck[],
  pending: { date: string; mealId: number; mealName: string; status: MealCheck['status'] | null }[],
): MealCheck[] {
  let result = checks
  for (const p of pending) {
    result = result.filter((c) => !(c.date === p.date && c.meal_id === p.mealId))
    if (p.status)
      result = [...result, { date: p.date, meal_id: p.mealId, meal_name: p.mealName, status: p.status }]
  }
  return result
}
