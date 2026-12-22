import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { idbSet } from '../../lib/idb'
import { useMe } from '../auth/useAuth'
import { useCachedQuery, type Cached } from '../progress/useBody'
import { enqueue, useOutboxItems, WORKOUT_QUERY_KEYS } from '../workout/offline'
import { localDate } from '../workout/format'
import { dietApi, type DietPlan, type MealCheck, type MealCheckStatus } from './dietApi'
import { applyPendingChecks } from './nutrition'

export const DIET_PLAN_KEY = ['diet', 'plan', 'current'] as const
export const MEAL_CHECKS_KEY = ['diet', 'checks'] as const

const storeKey = (key: readonly string[], userId: number) => `${key.join('-')}:${userId}`

/** The active diet plan; the last copy is kept on the device and used offline (like the workout). */
export function useCurrentDietPlan() {
  const query = useCachedQuery(DIET_PLAN_KEY, dietApi.current)
  return { ...query, plan: query.data?.data ?? null, offline: query.data?.offline ?? false }
}

/** After generating, swapping, switching or saving: show the new plan and keep the copy in step. */
export function useSetDietPlan() {
  const queryClient = useQueryClient()
  const { data: user } = useMe()
  return useCallback(
    (plan: DietPlan) => {
      queryClient.setQueryData<Cached<DietPlan | null>>(DIET_PLAN_KEY, { data: plan, offline: false })
      void queryClient.invalidateQueries({ queryKey: ['diet', 'plan', 'list'] })
      void queryClient.invalidateQueries({ queryKey: ['plan-history'] })
      void queryClient.invalidateQueries({ queryKey: ['reassessment'] })
      if (user) void idbSet(storeKey(DIET_PLAN_KEY, user.id), plan)
    },
    [queryClient, user],
  )
}

/** The last 7 days of checks (today included), with checks still waiting to be sent applied. */
export function useMealChecks() {
  const { data: user } = useMe()
  const queue = useOutboxItems(user?.id)
  const query = useCachedQuery(MEAL_CHECKS_KEY, () => {
    const today = new Date()
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)
    return dietApi.mealChecks(localDate(from), localDate(today))
  })
  const checks = useMemo(
    () =>
      query.data
        ? applyPendingChecks(
            query.data.data,
            queue.flatMap((i) => (i.kind === 'meal-check' ? [i] : [])),
          )
        : undefined,
    [query.data, queue],
  )
  return { ...query, checks }
}

/**
 * "Comi / não comi" goes through the offline queue: it shows at once and is sent when there is
 * internet. `null` clears the answer.
 */
export function useCheckMeal() {
  const queryClient = useQueryClient()
  const { data: user } = useMe()
  return useCallback(
    async (date: string, meal: { id: number; name: string }, status: MealCheckStatus | null) => {
      if (!user) return
      const item = {
        kind: 'meal-check',
        id: `meal-check:${date}:${meal.id}`,
        date,
        mealId: meal.id,
        mealName: meal.name,
        status,
      } as const
      const current = queryClient.getQueryData<Cached<MealCheck[]>>(MEAL_CHECKS_KEY)
      if (current) {
        const data = applyPendingChecks(current.data, [item])
        queryClient.setQueryData<Cached<MealCheck[]>>(MEAL_CHECKS_KEY, { ...current, data })
        await idbSet(storeKey(MEAL_CHECKS_KEY, user.id), data)
      }
      const sent = await enqueue(user.id, item)
      if (sent > 0) WORKOUT_QUERY_KEYS.forEach((k) => void queryClient.invalidateQueries({ queryKey: k }))
    },
    [queryClient, user],
  )
}
