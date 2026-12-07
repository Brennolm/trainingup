import { api } from '../../lib/api'
import type { CardioType, Mark } from './workoutPlansApi'

/** What the app sends when a session ends (also queued offline, phase 8.6). */
export type SessionPayload = {
  source: 'full' | 'quick_check'
  workout_plan_day_id: number | null
  name: string | null
  started_at: string
  finished_at: string
  notes: string | null
  exercises: {
    exercise_id: number
    sets: { load_kg: number | null; reps: number; completed: boolean }[]
  }[]
  cardio: { type: CardioType; minutes: number } | null
}

export type CardioPayload = { performed_on: string; type: CardioType; minutes: number }
export type CardioLog = CardioPayload & { id: string }

export type SessionSummary = {
  id: string
  name: string | null
  source: 'full' | 'quick_check'
  started_at: string
  finished_at: string
  duration_seconds: number
  volume_kg: number
  completed_sets: number
  exercises_count: number
  cardio: CardioLog[]
}

export type SessionRecord = {
  exercise_id: number
  type: 'max_load' | 'best_set'
  load_kg: number
  reps: number
}

export type SessionDetail = SessionSummary & {
  workout_plan_day_id: number | null
  notes: string | null
  exercises: {
    exercise: { id: number; name: string; slug: string }
    sets: { set_number: number; load_kg: number | null; reps: number; completed: boolean }[]
  }[]
  records: SessionRecord[]
}

export type History = { sessions: SessionSummary[]; cardio: CardioLog[] }

export type LoggedExercise = { id: number; name: string; sessions: number; last_at: string }

export type ExerciseProgress = {
  exercise: { id: number; name: string; slug: string }
  points: {
    session_id: string
    date: string
    max_load_kg: number
    reps_at_max: number
    best_set: Mark
    volume_kg: number
  }[]
  records: { max_load: Mark; best_set: Mark } | null
}

export const sessionsApi = {
  save: async (id: string, payload: SessionPayload) =>
    (await api.put<{ data: SessionDetail }>(`/api/workout-sessions/${id}`, payload)).data,
  saveCardio: async (id: string, payload: CardioPayload) =>
    (await api.put<{ data: CardioLog }>(`/api/cardio-logs/${id}`, payload)).data,
  history: async (from: string, to: string) =>
    (await api.get<{ data: History }>(`/api/workout-sessions?from=${from}&to=${to}`)).data,
  show: async (id: string) => (await api.get<{ data: SessionDetail }>(`/api/workout-sessions/${id}`)).data,
  loggedExercises: async () => (await api.get<{ data: LoggedExercise[] }>('/api/exercise-progress')).data,
  progress: async (exerciseId: number) =>
    (await api.get<{ data: ExerciseProgress }>(`/api/exercise-progress/${exerciseId}`)).data,
}
