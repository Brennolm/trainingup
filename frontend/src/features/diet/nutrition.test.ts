import { describe, expect, it } from 'vitest'
import { dietPlan, FOODS, makeFood, splitDietPlan } from '../../test/dietFixtures'
import {
  applyPendingChecks,
  dayMacros,
  dayTypeOn,
  foodMacros,
  measureText,
  quantity,
  shoppingList,
} from './nutrition'

describe('nutrition', () => {
  it('scales the nutrients of 100 g and sums a day', () => {
    expect(foodMacros(FOODS.arroz, 150)).toEqual({
      kcal: 192,
      protein_g: 3.75,
      fat_g: expect.closeTo(0.3),
      carbs_g: 42,
    })
    // Café 150 + 150, almoço and jantar 192 + 192 each.
    expect(Math.round(dayMacros(dietPlan().days[0]).kcal)).toBe(150 + 150 + 2 * (192 + 192))
  })

  it('shows the household measure: whole units, halves and the plural', () => {
    expect(measureText(FOODS.ovo, 100)).toBe('2 unidades')
    expect(measureText(FOODS.pao, 50)).toBe('1 unidade')
    expect(measureText(FOODS.ovo, 60)).toBe('1 unidade') // by unit: rounded
    expect(measureText(FOODS.arroz, 150)).toBe('6 colheres de sopa')
    expect(measureText(FOODS.arroz, 40)).toBe('1,5 colher de sopa')
    expect(measureText(FOODS.arroz, 5)).toBeNull()
    expect(measureText(FOODS.frango, 120)).toBeNull()
    expect(quantity(FOODS.ovo, 100)).toBe('100 g · 2 unidades')
    expect(quantity(FOODS.frango, 120)).toBe('120 g')
  })

  it('picks the training or rest day by the weekday', () => {
    const split = splitDietPlan()
    expect(dayTypeOn(split, new Date(2026, 11, 7))).toBe('training') // Monday
    expect(dayTypeOn(split, new Date(2026, 11, 8))).toBe('rest')
    expect(dayTypeOn(dietPlan(), new Date(2026, 11, 8))).toBe('all')
  })

  it('builds the weekly shopping list: cooked and about how much raw, by category', () => {
    const list = shoppingList(dietPlan(), 'Outros')

    expect(list.map((s) => s.category)).toEqual([
      'Carnes e derivados',
      'Cereais e derivados',
      'Ovos e derivados',
    ])
    const cereals = list[1].items
    expect(cereals.map((i) => i.food.name)).toEqual(['Arroz cozido', 'Pão francês'])
    // Rice: 300 g a day × 7 = 2100 g cooked; × 0.36 = 756 → 760 g raw.
    expect(cereals[0]).toMatchObject({ grams: 2100, rawGrams: 760 })
    // Bread is counted by unit: 7 × 50 g, no raw amount.
    expect(cereals[1]).toMatchObject({ grams: 350, rawGrams: null })
    expect(measureText(cereals[1].food, cereals[1].grams)).toBe('7 unidades')
  })

  it('sums training and rest days by the training weekdays; own foods go to "Outros"', () => {
    const own = makeFood({ id: 99, name: 'Barra', is_own: true, kcal: 380 })
    const plan = splitDietPlan()
    plan.days[1].meals[0].items.push({ id: 999, grams: 40, group_id: null, group_name: null, food: own })

    const list = shoppingList(plan, 'Outros')
    // 3 training days × 250 g + 4 rest days × 100 g = 1150 g.
    const rice = list.flatMap((s) => s.items).find((i) => i.food.id === FOODS.arroz.id)
    expect(rice?.grams).toBe(1150)
    expect(list.at(-1)).toMatchObject({ category: 'Outros', items: [{ grams: 160 }] })
  })

  it('applies queued checks over the saved ones, last answer wins', () => {
    const saved = [{ date: '2026-12-08', meal_id: 11, meal_name: 'Café', status: 'eaten' as const }]
    expect(
      applyPendingChecks(saved, [
        { date: '2026-12-08', mealId: 11, mealName: 'Café', status: 'skipped' },
        { date: '2026-12-08', mealId: 12, mealName: 'Almoço', status: 'eaten' },
        { date: '2026-12-08', mealId: 12, mealName: 'Almoço', status: null },
      ]),
    ).toEqual([{ date: '2026-12-08', meal_id: 11, meal_name: 'Café', status: 'skipped' }])
  })
})
