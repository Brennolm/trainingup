import { api } from '../../lib/api'
import type { Weekday } from '../questionnaire/types'

export type FoodContains = 'meat' | 'egg' | 'dairy' | 'lactose' | 'gluten'
export const FOOD_CONTAINS: FoodContains[] = ['meat', 'egg', 'dairy', 'lactose', 'gluten']

/** A food of the base (TACO or admin) or a person's own food. Nutrients per 100 g (SPEC 2.3). */
export type Food = {
  id: number
  slug: string | null
  name: string
  source: 'taco' | 'admin' | 'user'
  is_own: boolean
  category: string | null
  group_id: number | null
  sort_order: number
  kcal: number
  protein_g: number
  fat_g: number
  carbs_g: number
  fiber_g: number | null
  sodium_mg: number | null
  portion_g: number | null
  /** Household measure shown with the grams ("1 unidade", "2 colheres de sopa"). */
  measure: string | null
  measure_plural: string | null
  measure_g: number | null
  by_unit: boolean
  /** Shopping list: raw grams ≈ cooked grams × raw_factor (cooked foods only). */
  raw_factor: number | null
  contains: FoodContains[]
  label_portion_g: number | null
  is_active: boolean
}

export type DayType = 'all' | 'training' | 'rest'
export type Macros = { kcal: number; protein_g: number; fat_g: number; carbs_g: number }

export type DietPlanItem = {
  id: number
  grams: number
  /** Generated plans: the template slot's group (swaps stay inside it). */
  group_id: number | null
  group_name: string | null
  food: Food
}
export type DietPlanMeal = { id: number; name: string; items: DietPlanItem[] }
export type DietPlanDay = { id: number; day_type: DayType; targets: Macros | null; meals: DietPlanMeal[] }

/** How the targets were calculated (SPEC 5.2), shown in the app. */
export type DietCalculation = {
  bmr: number
  activity_factor: number
  tdee: number
  goal_pct: number
  limited_by: 'min_kcal' | 'max_deficit' | 'bmr' | null
  /** Weight used in the BMR: the adjusted weight when the BMI is 30 or more (absent in older plans). */
  bmr_weight_kg?: number
  bmi: number
  reference_weight_kg: number
  protein_g_per_kg: number
} & Macros

export type DietPlan = {
  id: number
  source: 'generated' | 'manual'
  is_active: boolean
  template_version: number | null
  calculation: DietCalculation | null
  training_weekdays: Weekday[]
  days: DietPlanDay[]
  created_at: string
}

export type DietPlanSummary = {
  id: number
  source: 'generated' | 'manual'
  is_active: boolean
  created_at: string
}

/** A plan in the history (SPEC 5.10): calories and meals of each kind of day. */
export type DietPlanHistoryItem = DietPlanSummary & {
  days: { day_type: DayType; kcal: number | null; meals_count: number }[]
}

/** Targets for the manual plan editor: one day for every day, or training and rest days. */
export type DietTargets = { all: Macros; training: Macros; rest: Macros; training_weekdays: Weekday[] }

export type ManualDietInput = {
  days: { day_type: DayType; meals: { name: string; items: { food_id: number; grams: number }[] }[] }[]
}

export type MealCheckStatus = 'eaten' | 'skipped'
export type MealCheck = { date: string; meal_id: number | null; meal_name: string; status: MealCheckStatus }

/** A person's own food as typed from the label: values of one portion. */
export type OwnFoodInput = {
  name: string
  portion_g: number
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number | null
  sodium_mg: number | null
}

export type FoodGroupRole = 'carb' | 'protein' | 'fixed'
export type FoodGroup = { id: number; slug: string; name: string; role: FoodGroupRole; is_active: boolean }
/** Questionnaire: the group foods a person can say they don't eat. */
export type FoodGroupWithFoods = FoodGroup & {
  foods: { id: number; name: string; contains: FoodContains[] }[]
}

type One = { data: DietPlan }

export const dietApi = {
  current: async () => (await api.get<{ data: DietPlan | null }>('/api/diet-plans/current')).data,
  list: async () => (await api.get<{ data: DietPlanSummary[] }>('/api/diet-plans')).data,
  history: async () => (await api.get<{ data: DietPlanHistoryItem[] }>('/api/diet-plans/history')).data,
  show: async (id: number) => (await api.get<One>(`/api/diet-plans/${id}`)).data,
  /** SPEC 5.3: a new plan from the completed questionnaire. */
  generate: async () => (await api.post<One>('/api/diet-plans/generate')).data,
  activate: async (id: number) => (await api.post<One>(`/api/diet-plans/${id}/activate`)).data,
  targets: async () => (await api.get<{ data: DietTargets | null }>('/api/diet-plans/targets')).data,
  saveManual: async (input: ManualDietInput) => (await api.put<One>('/api/diet-plans/manual', input)).data,
  alternatives: async (itemId: number) =>
    (await api.get<{ data: { food: Food; grams: number }[] }>(`/api/diet-plan-items/${itemId}/alternatives`))
      .data,
  swap: async (itemId: number, foodId: number) =>
    (await api.patch<One>(`/api/diet-plan-items/${itemId}`, { food_id: foodId })).data,

  foods: async () => (await api.get<{ data: Food[] }>('/api/foods')).data,
  foodGroups: async () => (await api.get<{ data: FoodGroupWithFoods[] }>('/api/food-groups')).data,
  myFoods: async () => (await api.get<{ data: Food[] }>('/api/my-foods')).data,
  createMyFood: (input: OwnFoodInput) => api.post<{ data: Food; message: string }>('/api/my-foods', input),
  updateMyFood: (id: number, input: OwnFoodInput) =>
    api.put<{ data: Food; message: string }>(`/api/my-foods/${id}`, input),
  deleteMyFood: (id: number) => api.delete<unknown>(`/api/my-foods/${id}`),

  mealChecks: async (from: string, to: string) =>
    (await api.get<{ data: MealCheck[] }>(`/api/meal-checks?from=${from}&to=${to}`)).data,
  saveMealCheck: (date: string, mealId: number, status: MealCheckStatus | null) =>
    api.put<{ data: MealCheck | null }>(`/api/meal-checks/${date}/${mealId}`, { status }),
}

// ---- Admin (SPEC 6.5) ---------------------------------------------------------------------------

export type AdminFoodInput = {
  name: string
  category: string | null
  food_group_id: number | null
  sort_order: number
  kcal: number
  protein_g: number
  fat_g: number
  carbs_g: number
  fiber_g: number | null
  sodium_mg: number | null
  portion_g: number | null
  measure: string | null
  measure_plural: string | null
  measure_g: number | null
  by_unit: boolean
  raw_factor: number | null
  contains: FoodContains[]
  is_active: boolean
}

export type MealTemplateSlot = { group: string; food: string | null }
export type MealTemplateMeal = { name: string; kcal_pct: number; slots: MealTemplateSlot[] }
export type MealTemplate = {
  meals_per_day: number
  version: number
  meals: MealTemplateMeal[]
  author: string | null
  created_at: string | null
}

export const dietAdminApi = {
  foods: async () => (await api.get<{ data: Food[] }>('/api/admin/foods')).data,
  createFood: (input: AdminFoodInput) => api.post<{ data: Food; message: string }>('/api/admin/foods', input),
  updateFood: (id: number, input: AdminFoodInput) =>
    api.put<{ data: Food; message: string }>(`/api/admin/foods/${id}`, input),
  groups: async () => (await api.get<{ data: FoodGroup[] }>('/api/admin/food-groups')).data,
  createGroup: (body: { name: string; role: FoodGroupRole }) =>
    api.post<{ data: FoodGroup[]; message: string }>('/api/admin/food-groups', body),
  updateGroup: (id: number, body: { name: string; role: FoodGroupRole; is_active: boolean }) =>
    api.put<{ data: FoodGroup[]; message: string }>(`/api/admin/food-groups/${id}`, body),
  orderGroups: async (ids: number[]) =>
    (await api.put<{ data: FoodGroup[] }>('/api/admin/food-groups/order', { ids })).data,
  templates: async () => (await api.get<{ data: MealTemplate[] }>('/api/admin/meal-templates')).data,
  versions: async (meals: number) =>
    (await api.get<{ data: MealTemplate[] }>(`/api/admin/meal-templates/${meals}/versions`)).data,
  saveTemplate: (meals: number, body: { meals: MealTemplateMeal[] }) =>
    api.put<{ data: MealTemplate; message: string }>(`/api/admin/meal-templates/${meals}`, body),
}
