import { describe, expect, it } from 'vitest'
import { mockApi } from '../../test/mockApi'
import { draftStore, enqueue, flushOutbox, outboxItems, planCache, type OutboxItem } from './offline'
import { idbClear } from '../../lib/idb'
import { fullPlan } from '../../test/workoutFixtures'

const USER = 7
const session = (id: string): OutboxItem => ({
  kind: 'session',
  id,
  payload: {
    source: 'quick_check',
    workout_plan_day_id: 1,
    name: 'Treino A',
    started_at: '2026-12-07T10:00:00Z',
    finished_at: '2026-12-07T10:00:00Z',
    notes: null,
    exercises: [],
    cardio: null,
  },
})
const cardio = (id: string): OutboxItem => ({
  kind: 'cardio',
  id,
  payload: { performed_on: '2026-12-07', type: 'walking', minutes: 30 },
})
const ids = async (userId = USER) => (await outboxItems(userId)).map((i) => i.id)
const sent = (calls: { method: string; path: string }[]) =>
  calls.filter((c) => c.method === 'PUT').map((c) => c.path)

describe('offline outbox', () => {
  it('sends in order with the device UUID and empties the queue', async () => {
    const { calls } = mockApi({
      'PUT /api/workout-sessions/*': { body: { data: {} } },
      'PUT /api/cardio-logs/*': { body: { data: {} } },
    })

    expect(await enqueue(USER, session('s-1'))).toBe(1)
    expect(await enqueue(USER, cardio('c-1'))).toBe(1)

    expect(sent(calls)).toEqual(['/api/workout-sessions/s-1', '/api/cardio-logs/c-1'])
    expect(await ids()).toEqual([])
  })

  it('keeps everything when offline and sends it all once the connection is back', async () => {
    mockApi({ 'PUT /api/workout-sessions/*': { network: true }, 'PUT /api/cardio-logs/*': { network: true } })
    expect(await enqueue(USER, session('s-1'))).toBe(0)
    expect(await enqueue(USER, cardio('c-1'))).toBe(0)
    // Enqueuing the same item again does not duplicate it.
    await enqueue(USER, session('s-1'))
    expect(await ids()).toEqual(['s-1', 'c-1'])

    const { calls } = mockApi({
      'PUT /api/workout-sessions/*': { body: { data: {} } },
      'PUT /api/cardio-logs/*': { body: { data: {} } },
    })
    expect(await flushOutbox(USER)).toBe(2)
    expect(sent(calls)).toEqual(['/api/workout-sessions/s-1', '/api/cardio-logs/c-1'])
    expect(await ids()).toEqual([])
  })

  it('stops at a server error and keeps the rest for later', async () => {
    mockApi({ 'PUT /api/workout-sessions/*': { network: true } })
    await enqueue(USER, session('s-1'))
    await enqueue(USER, session('s-2'))

    const { calls } = mockApi({ 'PUT /api/workout-sessions/*': { status: 503, body: { message: 'down' } } })
    expect(await flushOutbox(USER)).toBe(0)
    expect(sent(calls)).toEqual(['/api/workout-sessions/s-1'])
    expect(await ids()).toEqual(['s-1', 's-2'])
  })

  it('drops an item the API refuses for good, so it never blocks the queue', async () => {
    mockApi({ 'PUT /api/workout-sessions/*': { network: true } })
    await enqueue(USER, session('bad'))
    await enqueue(USER, session('good'))

    mockApi({
      'PUT /api/workout-sessions/bad': { status: 422, body: { message: 'invalid', errors: {} } },
      'PUT /api/workout-sessions/good': { body: { data: {} } },
    })
    expect(await flushOutbox(USER)).toBe(1)
    expect(await ids()).toEqual([])
  })

  it('waits for the next sign-in when the login expired', async () => {
    mockApi({ 'PUT /api/workout-sessions/*': { network: true } })
    await enqueue(USER, session('s-1'))

    mockApi({ 'PUT /api/workout-sessions/*': { status: 401, body: { message: 'Unauthenticated.' } } })
    expect(await flushOutbox(USER)).toBe(0)
    expect(await ids()).toEqual(['s-1'])
  })

  it('runs one flush at a time per account', async () => {
    mockApi({ 'PUT /api/workout-sessions/*': { network: true } })
    await enqueue(USER, session('s-1'))

    const { calls } = mockApi({ 'PUT /api/workout-sessions/*': { body: { data: {} } } })
    const [a, b] = await Promise.all([flushOutbox(USER), flushOutbox(USER)])
    expect(a).toBe(1)
    expect(b).toBe(1)
    expect(sent(calls)).toHaveLength(1)
  })

  it('keeps each account apart', async () => {
    mockApi({ 'PUT /api/workout-sessions/*': { network: true } })
    await enqueue(USER, session('mine'))
    expect(await ids(USER + 1)).toEqual([])
  })
})

describe('plan copy and session draft', () => {
  it('are kept per account and erased by idbClear (sign-out, account deletion)', async () => {
    await planCache.save(USER, fullPlan())
    expect((await planCache.load(USER))?.days[0].name).toBe('Treino A')
    expect(await planCache.load(USER + 1)).toBeUndefined()

    await planCache.save(USER, null)
    expect(await planCache.load(USER)).toBeNull()

    await draftStore.save(USER, {
      id: 'd',
      dayId: 1,
      name: 'Treino A',
      startedAt: '2026-12-07T10:00:00Z',
      exercises: [],
      current: 0,
      notes: '',
      cardio: null,
      restEndsAt: null,
      restTotal: 0,
    })
    expect((await draftStore.load(USER))?.id).toBe('d')

    await idbClear()
    expect(await draftStore.load(USER)).toBeUndefined()
    expect(await planCache.load(USER)).toBeUndefined()
  })
})

describe('offline outbox: body weight and measurements (phase 9)', () => {
  const weight = (date: string, weightKg: number | null): OutboxItem => ({
    kind: 'weight',
    id: `weight:${date}`,
    date,
    weightKg,
  })
  const measures = (date: string, values: Record<string, number | null>): OutboxItem => ({
    kind: 'measurements',
    id: `measurements:${date}`,
    date,
    values,
  })

  it('a newer change of the same day replaces (weight) or folds into (measurements) the queued one', async () => {
    mockApi({
      'PUT /api/body-weights/*': { network: true },
      'PUT /api/body-measurements/*': { network: true },
    })
    await enqueue(USER, weight('2026-12-07', 80))
    await enqueue(USER, measures('2026-12-07', { '1': 84, '3': 35 }))
    await enqueue(USER, weight('2026-12-07', 79.5))
    await enqueue(USER, measures('2026-12-07', { '3': null, '4': 100 }))

    expect(await outboxItems(USER)).toEqual([
      weight('2026-12-07', 79.5),
      measures('2026-12-07', { '1': 84, '3': null, '4': 100 }),
    ])
  })

  it('sends weights, deletions and measurements to their endpoints by day', async () => {
    const { calls } = mockApi({
      'PUT /api/body-weights/*': { body: { data: {} } },
      'DELETE /api/body-weights/*': { body: {} },
      'PUT /api/body-measurements/*': { body: { data: {} } },
    })

    await enqueue(USER, weight('2026-12-06', 80.2))
    await enqueue(USER, weight('2026-12-05', null))
    await enqueue(USER, measures('2026-12-06', { '1': 84 }))

    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'PUT /api/body-weights/2026-12-06',
      'DELETE /api/body-weights/2026-12-05',
      'PUT /api/body-measurements/2026-12-06',
    ])
    expect(calls[0].body).toEqual({ weight_kg: 80.2 })
    expect(calls[2].body).toEqual({ values: { '1': 84 } })
    expect(await ids()).toEqual([])
  })
})
