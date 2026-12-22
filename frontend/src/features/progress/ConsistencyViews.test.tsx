import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { filledQuestionnaire } from '../../test/questionnaireFixtures'
import { dietPlan } from '../../test/dietFixtures'
import { renderRoute } from '../../test/render'
import { generatedPlan, sessionSummary } from '../../test/workoutFixtures'
import { enqueue } from '../workout/offline'

const ana = makeUser()
// Wednesday.
const TODAY = new Date(2026, 11, 16, 9)
const ok = (data: unknown) => ({ body: { data } })
const check = (date: string, meal_id: number, status: 'eaten' | 'skipped' = 'eaten') => ({
  date,
  meal_id,
  meal_name: `Refeição ${meal_id}`,
  status,
})

function setup(path: string, extra: Parameters<typeof mockApi>[0] = {}) {
  const api = mockApi({
    'GET /api/user': signedIn(ana),
    'GET /api/questionnaire': {
      body: { data: filledQuestionnaire({ completed_at: '2026-11-22T13:00:00Z' }), health_consent: true },
    },
    // Three workouts a week, three meals a day.
    'GET /api/workout-plans/current': ok(generatedPlan(['mon', 'wed', 'fri'])),
    'GET /api/diet-plans/current': ok(dietPlan()),
    'GET /api/workout-sessions': ok({
      sessions: [
        sessionSummary({ id: 'a', started_at: '2026-12-14T10:00:00' }),
        sessionSummary({ id: 'b', started_at: '2026-12-08T10:00:00' }),
        sessionSummary({ id: 'c', started_at: '2026-12-08T18:00:00', source: 'quick_check' }),
      ],
      cardio: [],
    }),
    'GET /api/meal-checks': ok([
      check('2026-12-14', 1),
      check('2026-12-14', 2),
      check('2026-12-14', 3),
      check('2026-12-15', 1),
      check('2026-12-15', 2),
      check('2026-12-15', 3, 'skipped'),
    ]),
    'GET /api/reassessment': ok({ due: false, reasons: [], plan_date: null, weight_change_kg: null }),
    ...extra,
  })
  return { ...renderRoute(path), ...api }
}

const bar = (region: HTMLElement, name: string) => within(region).getByRole('progressbar', { name })

describe('Hoje → Consistência da semana', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TODAY)
  })

  it('shows workouts of the plan and meals eaten up to today', async () => {
    setup('/hoje')

    const title = await screen.findByRole('heading', { name: 'Consistência da semana' })
    const card = title.closest('section, div.grid') as HTMLElement
    expect(bar(card, 'Treinos')).toHaveAttribute('aria-valuetext', '1 de 3')
    // Monday to Wednesday: 3 days × 3 meals; 5 marked "Comi".
    expect(bar(card, 'Refeições')).toHaveAttribute('aria-valuetext', '5 de 9')
    expect(screen.getByRole('link', { name: 'Ver semanas anteriores' })).toHaveAttribute(
      'href',
      '/progresso?aba=consistencia',
    )
  })

  it('a workout waiting on the device already counts', async () => {
    mockApi({}) // so enqueue cannot send
    await enqueue(ana.id, {
      kind: 'session',
      id: 'p1',
      payload: {
        source: 'quick_check',
        workout_plan_day_id: null,
        name: 'Treino B',
        started_at: new Date(2026, 11, 16, 7).toISOString(),
        finished_at: new Date(2026, 11, 16, 8).toISOString(),
        notes: null,
        exercises: [],
        cardio: null,
      },
    })
    setup('/hoje', { 'PUT /api/workout-sessions/*': { network: true } })

    const title = await screen.findByRole('heading', { name: 'Consistência da semana' })
    const card = title.closest('div.grid') as HTMLElement
    expect(await within(card).findByText('2 de 3')).toBeInTheDocument()
  })

  it('does not show for someone who does not log or mark anything', async () => {
    setup('/hoje', {
      'GET /api/workout-sessions': ok({ sessions: [], cardio: [] }),
      'GET /api/meal-checks': ok([]),
    })

    expect(await screen.findByRole('heading', { name: /Bom dia/ })).toBeInTheDocument()
    expect(await screen.findByText('Refeições do dia')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Consistência da semana' })).not.toBeInTheDocument()
  })
})

describe('Progresso → Consistência', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TODAY)
  })

  it('lists the weeks, newest first, from the first logged one', async () => {
    setup('/progresso?aba=consistencia')

    const list = await screen.findByRole('list', { name: 'Semanas' })
    const weeks = within(list).getAllByRole('listitem')
    expect(weeks).toHaveLength(2)

    expect(within(weeks[0]).getByRole('heading', { name: 'Esta semana' })).toBeInTheDocument()
    expect(bar(weeks[0], 'Treinos')).toHaveAttribute('aria-valuetext', '1 de 3')
    expect(bar(weeks[0], 'Refeições')).toHaveAttribute('aria-valuetext', '5 de 9')

    // Two workouts on the same day count once; no meal marked that week: no meals line.
    expect(within(weeks[1]).getByRole('heading', { name: 'Semana de 07/12' })).toBeInTheDocument()
    expect(bar(weeks[1], 'Treinos')).toHaveAttribute('aria-valuetext', '1 de 3')
    expect(within(weeks[1]).queryByRole('progressbar', { name: 'Refeições' })).not.toBeInTheDocument()
  })

  it('explains the tab when there is nothing yet', async () => {
    setup('/progresso?aba=consistencia', {
      'GET /api/workout-sessions': ok({ sessions: [], cardio: [] }),
      'GET /api/meal-checks': ok([]),
    })

    expect(await screen.findByText('Nada por aqui ainda')).toBeInTheDocument()
    expect(screen.getByText(/Quem não marca não é cobrado/)).toBeInTheDocument()
  })
})
