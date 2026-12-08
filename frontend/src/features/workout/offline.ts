// Phase 8.6: the workout works offline. Everything is kept in IndexedDB per account:
//  - plan:<user>    last copy of the active plan (with "última vez"), for viewing and training offline;
//  - draft:<user>   the session in progress, so closing the app or losing signal loses nothing;
//  - outbox:<user>  finished sessions and cardio waiting to be sent. Each has a UUID made here, and
//                   the API stores a UUID once, so sending twice is harmless.
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { ApiError } from '../../lib/api'
import { idbDelete, idbGet, idbSet } from '../../lib/idb'
import { dietApi, type MealCheckStatus } from '../diet/dietApi'
import { bodyApi, type MeasurementValues } from '../progress/bodyApi'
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

/**
 * Waiting to be sent. Sessions and cardio have a UUID made here (the API stores each once). Body
 * weight and measurements (phase 9) are keyed by day (`weight:<date>`, `measurements:<date>`):
 * a newer change of the same day replaces the queued one, and the API keeps the last value. Meal
 * checks (phase 10.7) work the same way, keyed by day and meal (`meal-check:<date>:<meal>`).
 */
export type OutboxItem =
  | { kind: 'session'; id: string; payload: SessionPayload }
  | { kind: 'cardio'; id: string; payload: CardioPayload }
  | { kind: 'weight'; id: string; date: string; weightKg: number | null }
  | { kind: 'measurements'; id: string; date: string; values: MeasurementValues }
  | {
      kind: 'meal-check'
      id: string
      date: string
      mealId: number
      mealName: string
      status: MealCheckStatus | null
    }

const EMPTY: OutboxItem[] = []
const cache = new Map<number, OutboxItem[]>()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

async function readOutbox(userId: number): Promise<OutboxItem[]> {
  return (await idbGet<OutboxItem[]>(key('outbox', userId))) ?? []
}

async function writeOutbox(userId: number, items: OutboxItem[]) {
  await idbSet(key('outbox', userId), items)
  cache.set(userId, items)
  notify()
}

export async function outboxItems(userId: number): Promise<OutboxItem[]> {
  const items = await readOutbox(userId)
  cache.set(userId, items)
  notify()
  return items
}

/** A queued item with a change of the same day folded in (body data), or null to keep both. */
function merge(queued: OutboxItem, item: OutboxItem): OutboxItem | null {
  if (queued.id !== item.id) return null
  if (queued.kind === 'measurements' && item.kind === 'measurements') {
    return { ...item, values: { ...queued.values, ...item.values } }
  }
  return item.kind === 'weight' || item.kind === 'meal-check' ? item : queued
}

/** Queues something to send and tries to send it right away (resolves with how many were sent). */
export async function enqueue(userId: number, item: OutboxItem): Promise<number> {
  const items = await readOutbox(userId)
  const index = items.findIndex((i) => i.id === item.id)
  if (index === -1) await writeOutbox(userId, [...items, item])
  else
    await writeOutbox(
      userId,
      items.map((queued, i) => (i === index ? (merge(queued, item) ?? queued) : queued)),
    )
  return flushOutbox(userId)
}

async function send(item: OutboxItem) {
  switch (item.kind) {
    case 'session':
      return sessionsApi.save(item.id, item.payload)
    case 'cardio':
      return sessionsApi.saveCardio(item.id, item.payload)
    case 'weight':
      return item.weightKg === null
        ? bodyApi.deleteWeight(item.date)
        : bodyApi.saveWeight(item.date, item.weightKg)
    case 'measurements':
      return bodyApi.saveMeasurements(item.date, item.values)
    case 'meal-check':
      return dietApi.saveMealCheck(item.date, item.mealId, item.status)
  }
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
    // Read again after each item: something queued while sending goes out in the same run.
    for (let item = (await readOutbox(userId))[0]; item; item = (await readOutbox(userId))[0]) {
      try {
        await send(item)
        sent++
      } catch (error) {
        const status = error instanceof ApiError ? error.status : 0
        if (status === 0 || status >= 500 || status === 401 || status === 419) break
      }
      // Only this exact item: a newer change of the same day, queued meanwhile, stays (and is next).
      const done = JSON.stringify(item)
      await writeOutbox(
        userId,
        (await readOutbox(userId)).filter((i) => JSON.stringify(i) !== done),
      )
    }
    return sent
  })().finally(() => flushing.delete(userId))
  flushing.set(userId, run)
  return run
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Everything waiting to be sent (empty until the queue was read). */
export function useOutboxItems(userId: number | undefined): OutboxItem[] {
  return useSyncExternalStore(subscribe, () => (userId === undefined ? EMPTY : (cache.get(userId) ?? EMPTY)))
}

/** How many records wait to be sent (0 until the queue was read). */
export function usePendingCount(userId: number | undefined): number {
  return useOutboxItems(userId).length
}

/** Query keys refreshed after the queue is sent. */
export const WORKOUT_QUERY_KEYS = [
  ['workout-plan'],
  ['workout-history'],
  ['exercise-progress'],
  ['body'],
  ['diet'],
] as const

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
  cache.clear()
  flushing.clear()
}
