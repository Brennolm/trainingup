import { api } from '../../lib/api'
import type { Weekday } from '../questionnaire/types'
import type { Exercise } from './exercisesApi'

export type CardioType = 'walking' | 'running' | 'cycling' | 'elliptical'
export const CARDIO_TYPES: CardioType[] = ['walking', 'running', 'cycling', 'elliptical']

export type CardioPlan = {
  type: CardioType
  sessions: number
  minutes: number
  intensity: 'light' | 'moderate'
  days: Weekday[]
}

/** A set as logged: load in kg (null = body weight). */
export type LoggedSet = { load_kg: number | null; reps: number }
export type Mark = { load_kg: number; reps: number }

export type WorkoutPlanExercise = {
  id: number
  exercise: Exercise
  sets: number
  reps_min: number
  reps_max: number
  rest_seconds: number
  /** Manual plan only. */
  target_load_kg: number | null
  /** "Última vez": sets of the latest session with this exercise. */
  last: { date: string; sets: LoggedSet[] } | null
  /** Best marks so far (records are beaten against these). */
  best: { max_load: Mark; best_set: Mark } | null
}

export type WorkoutPlanDay = {
  id: number
  name: string
  weekday: Weekday | null
  exercises: WorkoutPlanExercise[]
}

export type WorkoutPlan = {
  id: number
  source: 'generated' | 'manual'
  is_active: boolean
  template_version: number | null
  cardio: CardioPlan | null
  days: WorkoutPlanDay[]
  created_at: string
}

export type PlanSummary = {
  id: number
  source: 'generated' | 'manual'
  is_active: boolean
  days_count: number
  created_at: string
}

/** A plan in the history (SPEC 5.10), with the names of its workouts. */
export type PlanHistoryItem = PlanSummary & { day_names: string[] }

export type ManualPlanInput = {
  days: {
    name: string
    weekday: Weekday | null
    exercises: {
      exercise_id: number
      sets: number
      reps_min: number
      reps_max: number
      rest_seconds: number
      target_load_kg: number | null
    }[]
  }[]
}

type One = { data: WorkoutPlan }

export const workoutPlansApi = {
  current: async () => (await api.get<{ data: WorkoutPlan | null }>('/api/workout-plans/current')).data,
  list: async () => (await api.get<{ data: PlanSummary[] }>('/api/workout-plans')).data,
  history: async () => (await api.get<{ data: PlanHistoryItem[] }>('/api/workout-plans/history')).data,
  show: async (id: number) => (await api.get<One>(`/api/workout-plans/${id}`)).data,
  /** SPEC 5.5: builds a new plan from the completed questionnaire; the previous one goes to history. */
  generate: async () => (await api.post<One>('/api/workout-plans/generate')).data,
  activate: async (id: number) => (await api.post<One>(`/api/workout-plans/${id}/activate`)).data,
  saveManual: async (input: ManualPlanInput) => (await api.put<One>('/api/workout-plans/manual', input)).data,
  alternatives: async (itemId: number) =>
    (await api.get<{ data: Exercise[] }>(`/api/workout-plan-exercises/${itemId}/alternatives`)).data,
  swap: async (itemId: number, exerciseId: number) =>
    (await api.patch<One>(`/api/workout-plan-exercises/${itemId}`, { exercise_id: exerciseId })).data,
}
