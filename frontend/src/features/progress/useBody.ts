import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { ApiError } from '../../lib/api'
import { idbGet, idbSet } from '../../lib/idb'
import { useMe } from '../auth/useAuth'
import { enqueue, useOutboxItems, WORKOUT_QUERY_KEYS } from '../workout/offline'
import { bodyApi, type BodyMeasurements, type BodyWeight, type MeasurementValues } from './bodyApi'
import { applyPendingMeasurements, applyPendingWeights } from './stats'

export const WEIGHTS_KEY = ['body', 'weights'] as const
export const MEASUREMENTS_KEY = ['body', 'measurements'] as const

/** `offline`: the API could not be reached and this is the copy saved on the device. */
export type Cached<T> = { data: T; offline: boolean }

/**
 * Reads from the API and keeps a copy on the device (per account); offline, the copy is used, the
 * same way the workout plan works (8.6). Also used by the diet (phase 10).
 */
export function useCachedQuery<T>(queryKey: readonly string[], fetch: () => Promise<T>) {
  const { data: user } = useMe()
  const userId = user?.id
  return useQuery({
    queryKey,
    enabled: userId !== undefined,
    queryFn: async (): Promise<Cached<T>> => {
      const storeKey = `${queryKey.join('-')}:${userId}`
      try {
        const data = await fetch()
        await idbSet(storeKey, data)
        return { data, offline: false }
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) {
          const cached = await idbGet<T>(storeKey)
          if (cached !== undefined) return { data: cached, offline: true }
        }
        throw error
      }
    },
  })
}

/** Every weight (oldest first), with changes still waiting to be sent already applied. */
export function useWeights() {
  const { data: user } = useMe()
  const queue = useOutboxItems(user?.id)
  const query = useCachedQuery(WEIGHTS_KEY, bodyApi.weights)
  const weights = useMemo(
    () => (query.data ? applyPendingWeights(query.data.data, queue) : undefined),
    [query.data, queue],
  )
  return { ...query, weights, offline: query.data?.offline ?? false }
}

/** Measurement types and days, with queued changes applied. */
export function useMeasurements() {
  const { data: user } = useMe()
  const queue = useOutboxItems(user?.id)
  const query = useCachedQuery(MEASUREMENTS_KEY, bodyApi.measurements)
  const measurements = useMemo<BodyMeasurements | undefined>(
    () =>
      query.data
        ? { types: query.data.data.types, entries: applyPendingMeasurements(query.data.data.entries, queue) }
        : undefined,
    [query.data, queue],
  )
  return { ...query, measurements, offline: query.data?.offline ?? false }
}

/**
 * Saving goes through the offline queue (works without internet). The change shows at once: it
 * is applied to the data on screen and to the copy on the device before being sent.
 */
export function useBodyActions() {
  const queryClient = useQueryClient()
  const { data: user } = useMe()

  const afterSend = (sent: number) => {
    if (sent > 0) WORKOUT_QUERY_KEYS.forEach((k) => void queryClient.invalidateQueries({ queryKey: k }))
  }

  const saveWeight = async (date: string, weightKg: number | null) => {
    if (!user) return
    const item = { kind: 'weight', id: `weight:${date}`, date, weightKg } as const
    const current = queryClient.getQueryData<Cached<BodyWeight[]>>(WEIGHTS_KEY)
    if (current) {
      const data = applyPendingWeights(current.data, [item])
      queryClient.setQueryData<Cached<BodyWeight[]>>(WEIGHTS_KEY, { ...current, data })
      await idbSet(`${WEIGHTS_KEY.join('-')}:${user.id}`, data)
    }
    afterSend(await enqueue(user.id, item))
  }

  const saveMeasurements = async (date: string, values: MeasurementValues) => {
    if (!user) return
    const item = { kind: 'measurements', id: `measurements:${date}`, date, values } as const
    const current = queryClient.getQueryData<Cached<BodyMeasurements>>(MEASUREMENTS_KEY)
    if (current) {
      const data = { ...current.data, entries: applyPendingMeasurements(current.data.entries, [item]) }
      queryClient.setQueryData<Cached<BodyMeasurements>>(MEASUREMENTS_KEY, { ...current, data })
      await idbSet(`${MEASUREMENTS_KEY.join('-')}:${user.id}`, data)
    }
    afterSend(await enqueue(user.id, item))
  }

  return { saveWeight, saveMeasurements }
}
