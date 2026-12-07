import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useToast } from '../../components/ui/toastContext'
import { useMe } from '../auth/useAuth'
import { newId } from './format'
import { enqueue, WORKOUT_QUERY_KEYS } from './offline'
import type { WorkoutPlanDay } from './workoutPlansApi'

/** SPEC 5.7: "Treino feito" without details; counts for consistency only. Queued like any session. */
export function useQuickCheck() {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { data: user } = useMe()
  return async (day: WorkoutPlanDay) => {
    if (!user) return
    const now = new Date().toISOString()
    const sent = await enqueue(user.id, {
      kind: 'session',
      id: newId(),
      payload: {
        source: 'quick_check',
        workout_plan_day_id: day.id,
        name: day.name,
        started_at: now,
        finished_at: now,
        notes: null,
        exercises: [],
        cardio: null,
      },
    })
    toast({ title: t('workout.plan.quickChecked', { name: day.name }) })
    if (sent > 0) WORKOUT_QUERY_KEYS.forEach((k) => void queryClient.invalidateQueries({ queryKey: k }))
  }
}
