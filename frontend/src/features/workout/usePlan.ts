import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { ApiError } from '../../lib/api'
import { useMe } from '../auth/useAuth'
import { planCache } from './offline'
import { workoutPlansApi, type WorkoutPlan } from './workoutPlansApi'

export const PLAN_QUERY_KEY = ['workout-plan', 'current'] as const

/** `offline`: the API could not be reached and this is the copy saved on the device. */
export type PlanState = { plan: WorkoutPlan | null; offline: boolean }

/** The active plan. Every answer is saved on the device; offline, the saved copy is used (8.6). */
export function useCurrentPlan() {
  const { data: user } = useMe()
  const userId = user?.id
  return useQuery({
    queryKey: PLAN_QUERY_KEY,
    enabled: userId !== undefined,
    queryFn: async (): Promise<PlanState> => {
      try {
        const plan = await workoutPlansApi.current()
        await planCache.save(userId as number, plan)
        return { plan, offline: false }
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) {
          const cached = await planCache.load(userId as number)
          if (cached !== undefined) return { plan: cached, offline: true }
        }
        throw error
      }
    },
  })
}

/** After generating, swapping or saving: show the new plan and keep the offline copy in step. */
export function useSetPlan() {
  const queryClient = useQueryClient()
  const { data: user } = useMe()
  return useCallback(
    (plan: WorkoutPlan) => {
      queryClient.setQueryData<PlanState>(PLAN_QUERY_KEY, { plan, offline: false })
      void queryClient.invalidateQueries({ queryKey: ['workout-plan', 'list'] })
      // A new or another plan changes the history and the reassessment notice (phase 12).
      void queryClient.invalidateQueries({ queryKey: ['plan-history'] })
      void queryClient.invalidateQueries({ queryKey: ['reassessment'] })
      if (user) void planCache.save(user.id, plan)
    },
    [queryClient, user],
  )
}
