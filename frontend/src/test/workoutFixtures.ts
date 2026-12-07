import type { Weekday } from '../features/questionnaire/types'
import type { WorkoutPlan } from '../features/workout/workoutPlansApi'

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
