// Phase 8.6: the workout works offline. Everything is kept in IndexedDB per account:
//  - plan:<user>    last copy of the active plan (with "última vez"), for viewing and training offline;
//  - draft:<user>   the session in progress, so closing the app or losing signal loses nothing;
//  - outbox:<user>  finished sessions and cardio waiting to be sent. Each has a UUID made here, and
//                   the API stores a UUID once, so sending twice is harmless.
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { ApiError } from '../../lib/api'
import { idbDelete, idbGet, idbSet } from '../../lib/idb'
import { sessionsApi, type CardioPayload, type SessionPayload } from './sessionsApi'
import type { CardioType, WorkoutPlan, WorkoutPlanExercise } from './workoutPlansApi'

const key = (name: string, userId: number) => `${name}:${userId}`

// ---- Plan cache -------------------------------------------------------------------------------

export const planCache = {
  load: (userId: number) => idbGet<WorkoutPlan | null>(key('plan', userId)),
  save: (userId: number, plan: WorkoutPlan | null) => idbSet(key('plan', userId), plan),
}

// ---- Session in progress ----------------------------------------------------------------------

/** Loads typed in the person's unit (kg or lb), as text, until the session ends. */
export type DraftSet = { load: string; reps: string; done: boolean }
export type DraftExercise = { item: WorkoutPlanExercise; sets: DraftSet[] }
export type SessionDraft = {
  id: string
  dayId: number | null
  name: string
  startedAt: string
  exercises: DraftExercise[]
  current: number
  notes: string
  cardio: { type: CardioType; minutes: string } | null
  /** When the running rest timer ends (epoch ms), so it survives a reload. */
  restEndsAt: number | null
  restTotal: number
}

export const draftStore = {
  load: (userId: number) => idbGet<SessionDraft>(key('draft', userId)),
  save: (userId: number, draft: SessionDraft) => idbSet(key('draft', userId), draft),
  clear: (userId: number) => idbDelete(key('draft', userId)),
}

// ---- Outbox -----------------------------------------------------------------------------------

export type OutboxItem =
  | { kind: 'session'; id: string; payload: SessionPayload }
  | { kind: 'cardio'; id: string; payload: CardioPayload }

const counts = new Map<number, number>()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

async function readOutbox(userId: number): Promise<OutboxItem[]> {
  return (await idbGet<OutboxItem[]>(key('outbox', userId))) ?? []
}

async function writeOutbox(userId: number, items: OutboxItem[]) {
  await idbSet(key('outbox', userId), items)
  counts.set(userId, items.length)
  notify()
}

export async function outboxItems(userId: number): Promise<OutboxItem[]> {
  const items = await readOutbox(userId)
  counts.set(userId, items.length)
  notify()
  return items
}

/** Queues a finished session or cardio and tries to send it right away (resolves with how many were sent). */
export async function enqueue(userId: number, item: OutboxItem): Promise<number> {
  const items = await readOutbox(userId)
  if (!items.some((i) => i.id === item.id)) await writeOutbox(userId, [...items, item])
  return flushOutbox(userId)
}

const flushing = new Map<number, Promise<number>>()

/**
 * Sends the queue in order. Stops at the first network/server failure (tries again later). A
 * request the API refuses for good (validation, forbidden) is dropped so it never blocks the
 * rest; an expired session (401/419) waits for the next sign-in. Returns how many were sent.
 */
export function flushOutbox(userId: number): Promise<number> {
  const running = flushing.get(userId)
  if (running) return running
  const run = (async () => {
    let sent = 0
    for (const item of await readOutbox(userId)) {
      try {
        if (item.kind === 'session') await sessionsApi.save(item.id, item.payload)
        else await sessionsApi.saveCardio(item.id, item.payload)
        sent++
      } catch (error) {
        const status = error instanceof ApiError ? error.status : 0
        if (status === 0 || status >= 500 || status === 401 || status === 419) break
      }
      await writeOutbox(
        userId,
        (await readOutbox(userId)).filter((i) => i.id !== item.id),
      )
    }
    return sent
  })().finally(() => flushing.delete(userId))
  flushing.set(userId, run)
  return run
}

/** How many sessions/cardio wait to be sent (0 until the queue was read). */
export function usePendingCount(userId: number | undefined): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => (userId === undefined ? 0 : (counts.get(userId) ?? 0)),
  )
}

/** Query keys refreshed after the queue is sent. */
export const WORKOUT_QUERY_KEYS = [['workout-plan'], ['workout-history'], ['exercise-progress']] as const

/** Mounted once in the signed-in area: sends the queue on start and whenever the device is back online. */
export function useOutboxSync(userId: number | undefined) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (userId === undefined) return
    const sync = async () => {
      await outboxItems(userId)
      const sent = await flushOutbox(userId)
      if (sent > 0) WORKOUT_QUERY_KEYS.forEach((k) => void queryClient.invalidateQueries({ queryKey: k }))
    }
    void sync()
    window.addEventListener('online', sync)
    return () => window.removeEventListener('online', sync)
  }, [userId, queryClient])
}

/** Test helper. */
export function resetOutboxForTests() {
  counts.clear()
  flushing.clear()
}
