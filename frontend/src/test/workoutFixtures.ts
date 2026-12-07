import type { Weekday } from '../features/questionnaire/types'
import type { ExerciseProgress, SessionDetail, SessionSummary } from '../features/workout/sessionsApi'
import type { WorkoutPlan, WorkoutPlanDay, WorkoutPlanExercise } from '../features/workout/workoutPlansApi'
import { makeExercise, sampleExercises } from './exerciseFixtures'

/** A generated plan with one empty day per weekday given. */
export function generatedPlan(weekdays: Weekday[] = ['mon', 'wed', 'fri']): WorkoutPlan {
  return {
    id: 1,
    source: 'generated',
    is_active: true,
    template_version: 1,
    cardio: null,
    days: weekdays.map((weekday, i) => ({
      id: i + 1,
      name: `Treino ${String.fromCharCode(65 + i)}`,
      weekday,
      exercises: [],
    })),
    created_at: '2026-12-07T12:00:00Z',
  }
}

export function planItem(overrides: Partial<WorkoutPlanExercise> = {}): WorkoutPlanExercise {
  return {
    id: 101,
    exercise: makeExercise(),
    sets: 3,
    reps_min: 8,
    reps_max: 12,
    rest_seconds: 90,
    target_load_kg: null,
    last: null,
    best: null,
    ...overrides,
  }
}

/** Two exercises: the bench press logged before (20 kg × 12, 12, 12), the squat never. */
export function trainingDay(overrides: Partial<WorkoutPlanDay> = {}): WorkoutPlanDay {
  return {
    id: 11,
    name: 'Treino A',
    weekday: 'mon',
    exercises: [
      planItem({
        last: {
          date: '2026-12-01T10:00:00Z',
          sets: [
            { load_kg: 20, reps: 12 },
            { load_kg: 20, reps: 12 },
            { load_kg: 20, reps: 12 },
          ],
        },
        best: { max_load: { load_kg: 20, reps: 12 }, best_set: { load_kg: 20, reps: 12 } },
      }),
      planItem({
        id: 102,
        exercise: sampleExercises[1],
        sets: 2,
        reps_min: 6,
        reps_max: 10,
        rest_seconds: 120,
      }),
    ],
    ...overrides,
  }
}

/** The generated plan with one full day and the suggested cardio. */
export function fullPlan(overrides: Partial<WorkoutPlan> = {}): WorkoutPlan {
  return {
    ...generatedPlan(['mon']),
    days: [trainingDay()],
    cardio: { type: 'walking', sessions: 2, minutes: 30, intensity: 'light', days: ['tue', 'thu'] },
    ...overrides,
  }
}

export function sessionSummary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: '0e5c1a52-4a1b-4c55-9d1e-000000000001',
    name: 'Treino A',
    source: 'full',
    started_at: '2026-12-03T10:00:00Z',
    finished_at: '2026-12-03T10:50:00Z',
    duration_seconds: 3000,
    volume_kg: 1440,
    completed_sets: 6,
    exercises_count: 2,
    cardio: [],
    ...overrides,
  }
}

export function sessionDetail(overrides: Partial<SessionDetail> = {}): SessionDetail {
  return {
    ...sessionSummary(),
    workout_plan_day_id: 11,
    notes: 'Bom treino',
    exercises: [
      {
        exercise: { id: 1, name: 'Supino reto com halteres', slug: 'supino-reto-halteres' },
        sets: [
          { set_number: 1, load_kg: 22, reps: 10, completed: true },
          { set_number: 2, load_kg: 22, reps: 9, completed: true },
        ],
      },
    ],
    records: [{ exercise_id: 1, type: 'max_load', load_kg: 22, reps: 10 }],
    ...overrides,
  }
}

export function progress(overrides: Partial<ExerciseProgress> = {}): ExerciseProgress {
  return {
    exercise: { id: 1, name: 'Supino reto com halteres', slug: 'supino-reto-halteres' },
    points: [
      {
        session_id: 's1',
        date: '2026-11-20T10:00:00Z',
        max_load_kg: 18,
        reps_at_max: 12,
        best_set: { load_kg: 18, reps: 12 },
        volume_kg: 648,
      },
      {
        session_id: 's2',
        date: '2026-12-03T10:00:00Z',
        max_load_kg: 22,
        reps_at_max: 10,
        best_set: { load_kg: 22, reps: 10 },
        volume_kg: 418,
      },
    ],
    records: { max_load: { load_kg: 22, reps: 10 }, best_set: { load_kg: 22, reps: 10 } },
    ...overrides,
  }
}
