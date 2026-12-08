import type { DietPlan, DietPlanMeal, Food, FoodGroupWithFoods } from '../features/diet/dietApi'

export function makeFood(overrides: Partial<Food> & Pick<Food, 'id' | 'name'>): Food {
  return {
    slug: null,
    source: 'taco',
    is_own: false,
    category: null,
    group_id: null,
    sort_order: 0,
    kcal: 100,
    protein_g: 0,
    fat_g: 0,
    carbs_g: 0,
    fiber_g: null,
    sodium_mg: null,
    portion_g: null,
    measure: null,
    measure_plural: null,
    measure_g: null,
    by_unit: false,
    raw_factor: null,
    contains: [],
    label_portion_g: null,
    is_active: true,
    ...overrides,
  }
}

export const FOODS = {
  pao: makeFood({
    id: 1,
    slug: 'pao-frances',
    name: 'Pão francês',
    category: 'Cereais e derivados',
    group_id: 1,
    kcal: 300,
    protein_g: 8,
    fat_g: 3,
    carbs_g: 58,
    portion_g: 50,
    measure: 'unidade',
    measure_plural: 'unidades',
    measure_g: 50,
    by_unit: true,
    contains: ['gluten'],
  }),
  ovo: makeFood({
    id: 2,
    slug: 'ovo-cozido',
    name: 'Ovo cozido',
    category: 'Ovos e derivados',
    group_id: 3,
    kcal: 150,
    protein_g: 13,
    fat_g: 10,
    carbs_g: 1,
    portion_g: 50,
    measure: 'unidade',
    measure_plural: 'unidades',
    measure_g: 50,
    by_unit: true,
    contains: ['egg'],
  }),
  arroz: makeFood({
    id: 3,
    slug: 'arroz',
    name: 'Arroz cozido',
    category: 'Cereais e derivados',
    group_id: 2,
    kcal: 128,
    protein_g: 2.5,
    fat_g: 0.2,
    carbs_g: 28,
    portion_g: 100,
    measure: 'colher de sopa',
    measure_plural: 'colheres de sopa',
    measure_g: 25,
    raw_factor: 0.36,
  }),
  frango: makeFood({
    id: 4,
    slug: 'frango',
    name: 'Peito de frango grelhado',
    category: 'Carnes e derivados',
    group_id: 3,
    kcal: 160,
    protein_g: 32,
    fat_g: 3,
    carbs_g: 0,
    portion_g: 100,
    raw_factor: 1.34,
    contains: ['meat'],
  }),
  batata: makeFood({
    id: 5,
    slug: 'batata',
    name: 'Batata cozida',
    category: 'Verduras, hortaliças e derivados',
    group_id: 2,
    kcal: 52,
    protein_g: 1.2,
    fat_g: 0,
    carbs_g: 12,
    portion_g: 200,
  }),
}

let mealIds = 10
let itemIds = 100

function meal(name: string, items: [Food, number][]): DietPlanMeal {
  return {
    id: ++mealIds,
    name,
    items: items.map(([food, grams]) => ({
      id: ++itemIds,
      grams,
      group_id: food.group_id,
      group_name: food.group_id === 2 ? 'Arroz e tubérculos' : food.group_id === 3 ? 'Proteínas' : 'Pães',
      food,
    })),
  }
}

/** A generated plan with one day for every day: café, almoço, jantar. */
export function dietPlan(overrides: Partial<DietPlan> = {}): DietPlan {
  mealIds = 10
  itemIds = 100
  return {
    id: 7,
    source: 'generated',
    is_active: true,
    template_version: 1,
    calculation: {
      bmr: 1755,
      activity_factor: 1.375,
      tdee: 2413,
      goal_pct: -20,
      limited_by: null,
      bmi: 24.7,
      reference_weight_kg: 80,
      protein_g_per_kg: 2,
      kcal: 1931,
      protein_g: 160,
      fat_g: 64,
      carbs_g: 179,
    },
    training_weekdays: ['mon', 'wed', 'fri'],
    days: [
      {
        id: 1,
        day_type: 'all',
        targets: { kcal: 1931, protein_g: 160, fat_g: 64, carbs_g: 179 },
        meals: [
          meal('Café da manhã', [
            [FOODS.pao, 50],
            [FOODS.ovo, 100],
          ]),
          meal('Almoço', [
            [FOODS.arroz, 150],
            [FOODS.frango, 120],
          ]),
          meal('Jantar', [
            [FOODS.arroz, 150],
            [FOODS.frango, 120],
          ]),
        ],
      },
    ],
    created_at: '2026-12-01T10:00:00Z',
    ...overrides,
  }
}

/** Training day (more rice) and rest day. */
export function splitDietPlan(): DietPlan {
  const base = dietPlan()
  const training = {
    ...base.days[0],
    id: 2,
    day_type: 'training' as const,
    targets: { kcal: 2124, protein_g: 160, fat_g: 64, carbs_g: 227 },
    meals: [
      meal('Almoço de treino', [
        [FOODS.arroz, 250],
        [FOODS.frango, 120],
      ]),
    ],
  }
  const rest = {
    ...base.days[0],
    id: 3,
    day_type: 'rest' as const,
    targets: { kcal: 1786, protein_g: 160, fat_g: 64, carbs_g: 143 },
    meals: [
      meal('Almoço de descanso', [
        [FOODS.arroz, 100],
        [FOODS.frango, 120],
      ]),
    ],
  }
  return { ...base, days: [training, rest] }
}

export const FOOD_GROUPS: FoodGroupWithFoods[] = [
  {
    id: 2,
    slug: 'grains',
    name: 'Arroz e tubérculos',
    role: 'carb',
    is_active: true,
    foods: [
      { id: 3, name: 'Arroz cozido', contains: [] },
      { id: 5, name: 'Batata cozida', contains: [] },
    ],
  },
  {
    id: 3,
    slug: 'proteins',
    name: 'Proteínas',
    role: 'protein',
    is_active: true,
    foods: [
      { id: 2, name: 'Ovo cozido', contains: ['egg'] },
      { id: 4, name: 'Peito de frango grelhado', contains: ['meat'] },
      { id: 6, name: 'Tofu', contains: [] },
    ],
  },
]
