import { api } from '../../lib/api'
import type { Weekday } from '../questionnaire/types'
import type { Exercise } from './exercisesApi'

export type CardioPlan = {
  type: 'walking' | 'running' | 'cycling' | 'elliptical'
  sessions: number
  minutes: number
  intensity: 'light' | 'moderate'
  days: Weekday[]
}

export type WorkoutPlanExercise = {
  id: number
  exercise: Exercise
  sets: number
  reps_min: number
  reps_max: number
  rest_seconds: number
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

export const workoutPlansApi = {
  /** SPEC 5.5: builds a new plan from the completed questionnaire; the previous one goes to history. */
  generate: async () => (await api.post<{ data: WorkoutPlan }>('/api/workout-plans/generate')).data,
}
