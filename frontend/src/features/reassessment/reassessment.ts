import { useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { api } from '../../lib/api'
import { readStorage, writeStorage } from '../../lib/storage'
import { useMe } from '../auth/useAuth'
import { dietApi } from '../diet/dietApi'
import { useSetDietPlan } from '../diet/useDiet'
import { useSetPlan } from '../workout/usePlan'
import { workoutPlansApi } from '../workout/workoutPlansApi'

export type ReassessmentStatus = {
  due: boolean
  reasons: ('time' | 'weight')[]
  plan_date: string | null
  weight_change_kg: number | null
}

export const REASSESSMENT_KEY = ['reassessment'] as const

export const reassessmentApi = {
  status: async () => (await api.get<{ data: ReassessmentStatus }>('/api/reassessment')).data,
}

/** "Agora não" hides the notice for this long (choice of Brenno). */
export const SNOOZE_DAYS = 7
const snoozeKey = (userId: number) => `trainingup:reassessment-snooze:${userId}`

/** Whether the notice was put off on this device, until a moment still to come. */
export function isSnoozed(userId: number, now = Date.now()): boolean {
  const until = Number(readStorage(snoozeKey(userId)))
  return Number.isFinite(until) && until > now
}

export function snooze(userId: number, now = Date.now()) {
  writeStorage(snoozeKey(userId), String(now + SNOOZE_DAYS * 24 * 60 * 60 * 1000))
}

/** SPEC 5.10: the notice of "Hoje", or null while loading, when not due or put off. */
export function useReassessment() {
  const { data: user } = useMe()
  const [snoozed, setSnoozed] = useState(() => (user ? isSnoozed(user.id) : false))
  const query = useQuery({
    queryKey: REASSESSMENT_KEY,
    queryFn: reassessmentApi.status,
    enabled: user !== undefined,
    retry: false,
  })
  const putOff = useCallback(() => {
    if (!user) return
    snooze(user.id)
    setSnoozed(true)
  }, [user])
  const status = query.data && query.data.due && !snoozed && !(user && isSnoozed(user.id)) ? query.data : null
  return { status, putOff }
}

export type RegenerateResult = { workout: boolean; diet: boolean }

/**
 * "Quer gerar um novo plano com isso?": generates the workout and the diet again from the current
 * answers (the old ones go to the history). Resolves with what worked.
 */
export function useRegeneratePlans() {
  const setPlan = useSetPlan()
  const setDietPlan = useSetDietPlan()
  return useCallback(async (): Promise<RegenerateResult> => {
    const [workout, diet] = await Promise.allSettled([workoutPlansApi.generate(), dietApi.generate()])
    if (workout.status === 'fulfilled') setPlan(workout.value)
    if (diet.status === 'fulfilled') setDietPlan(diet.value)
    return { workout: workout.status === 'fulfilled', diet: diet.status === 'fulfilled' }
  }, [setPlan, setDietPlan])
}

/** Whether the person has had a generated plan (then saving "Meus dados" offers a new one). */
export function useHasGeneratedPlan() {
  const { data: user } = useMe()
  return useQuery({
    queryKey: ['plan-history', 'has-generated'],
    enabled: user !== undefined,
    queryFn: async () => {
      const [workout, diet] = await Promise.all([workoutPlansApi.list(), dietApi.list()])
      return [...workout, ...diet].some((p) => p.source === 'generated')
    },
  })
}
