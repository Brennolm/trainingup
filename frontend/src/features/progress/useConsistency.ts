import { useMemo, useState } from 'react'
import { useMe } from '../auth/useAuth'
import { dietApi } from '../diet/dietApi'
import { applyPendingChecks, dayOn } from '../diet/nutrition'
import { useCurrentDietPlan } from '../diet/useDiet'
import { localDate } from '../workout/format'
import { useOutboxItems } from '../workout/offline'
import { sessionsApi } from '../workout/sessionsApi'
import { useCurrentPlan } from '../workout/usePlan'
import { periodStart, weeklyConsistency } from './consistency'
import { useCachedQuery } from './useBody'

/** Weeks shown in Progresso → Consistência (the Hoje card uses the newest one). */
export const CONSISTENCY_WEEKS = 8

/**
 * SPEC 5.9: workouts and meals per week, from the API plus what still waits on the device. Saved
 * on the device like the rest, so it also opens offline. `weeks` is undefined while loading.
 */
export function useConsistency() {
  const { data: user } = useMe()
  const queue = useOutboxItems(user?.id)
  const [today] = useState(() => new Date())
  const from = localDate(periodStart(today, CONSISTENCY_WEEKS))
  const to = localDate(today)

  const sessions = useCachedQuery(['workout-history', 'consistency'], async () =>
    (await sessionsApi.history(from, to)).sessions.map((s) => localDate(new Date(s.started_at))),
  )
  const checks = useCachedQuery(['diet', 'checks', 'consistency'], () => dietApi.mealChecks(from, to))
  const workoutPlan = useCurrentPlan()
  const dietPlan = useCurrentDietPlan()

  const weeks = useMemo(() => {
    if (!sessions.data || !checks.data || workoutPlan.isPending || dietPlan.isPending) return undefined
    const pendingDates = queue.flatMap((i) =>
      i.kind === 'session' ? [localDate(new Date(i.payload.started_at))] : [],
    )
    const allChecks = applyPendingChecks(
      checks.data.data,
      queue.flatMap((i) => (i.kind === 'meal-check' ? [i] : [])),
    )
    const plan = workoutPlan.data?.plan
    const diet = dietPlan.plan
    return weeklyConsistency({
      today,
      weeks: CONSISTENCY_WEEKS,
      workoutDates: [...sessions.data.data, ...pendingDates].filter((d) => d >= from),
      plannedWorkouts: plan && plan.days.length > 0 ? Math.min(plan.days.length, 7) : null,
      checks: allChecks.filter((c) => c.date >= from),
      mealsOn: diet ? (date) => dayOn(diet, date)?.meals.length ?? 0 : null,
    })
  }, [
    sessions.data,
    checks.data,
    workoutPlan.isPending,
    workoutPlan.data,
    dietPlan.isPending,
    dietPlan.plan,
    queue,
    today,
    from,
  ])

  return { weeks, isError: sessions.isError || checks.isError, error: sessions.error ?? checks.error }
}
