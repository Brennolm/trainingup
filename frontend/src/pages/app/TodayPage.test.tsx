import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { draftStore, outboxItems } from '../../features/workout/offline'
import type { WorkoutPlan } from '../../features/workout/workoutPlansApi'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { filledQuestionnaire } from '../../test/questionnaireFixtures'
import { dietPlan, splitDietPlan } from '../../test/dietFixtures'
import { renderRoute } from '../../test/render'
import { fullPlan, sessionSummary, trainingDay } from '../../test/workoutFixtures'

const ana = makeUser()
const MONDAY = new Date(2026, 11, 7, 9)
const TUESDAY = new Date(2026, 11, 8, 9)
const completed = filledQuestionnaire({ completed_at: '2026-11-22T13:00:00Z' })
const nothingToday = { body: { data: { sessions: [], cardio: [] } } }

function setup(plan: WorkoutPlan | null, extra: Parameters<typeof mockApi>[0] = {}, user = ana) {
  const api = mockApi({
    'GET /api/user': signedIn(user),
    'GET /api/questionnaire': { body: { data: completed, health_consent: true } },
    'GET /api/workout-plans/current': { body: { data: plan } },
    'GET /api/workout-sessions': nothingToday,
    ...extra,
  })
  return { ...renderRoute('/hoje'), ...api }
}

describe('Hoje → Treino do dia', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(MONDAY)
  })

  it('shows today\'s workout with Iniciar and Treino feito, in place of "Respostas salvas"', async () => {
    const { calls } = setup(fullPlan())

    expect(await screen.findByRole('heading', { name: 'Treino A' })).toBeInTheDocument()
    expect(screen.getByText('Treino do dia')).toBeInTheDocument()
    // The exercises as in Meu plano, without swapping.
    const list = screen.getByRole('list', { name: 'Exercícios do treino' })
    expect(within(list).getByText('Supino reto com halteres')).toBeInTheDocument()
    expect(within(list).getByText('3 × 8–12 · descanso 90 s')).toBeInTheDocument()
    expect(within(list).getByText('Agachamento livre com barra')).toBeInTheDocument()
    expect(within(list).getByText('2 × 6–10 · descanso 120 s')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Trocar / })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Iniciar treino' })).toHaveAttribute(
      'href',
      '/treino/sessao?dia=11',
    )
    expect(screen.queryByRole('heading', { name: 'Respostas salvas' })).not.toBeInTheDocument()

    const history = calls.find((c) => c.path === '/api/workout-sessions')
    expect(history).toBeDefined()
  })

  it('"Treino feito" logs the quick check and the card says it is done', async () => {
    let logged = false
    const { user } = setup(fullPlan(), {
      'PUT /api/workout-sessions/*': () => {
        logged = true
        return { body: { data: {} } }
      },
      'GET /api/workout-sessions': () =>
        logged
          ? { body: { data: { sessions: [sessionSummary({ source: 'quick_check' })], cardio: [] } } }
          : nothingToday,
    })

    await user.click(await screen.findByRole('button', { name: 'Treino feito' }))

    expect(await screen.findByRole('heading', { name: 'Treino de hoje feito!' })).toBeInTheDocument()
    expect(screen.getByText('Registrado: Treino A. Bom descanso.')).toBeInTheDocument()
  })

  it('offline, the quick check waiting on the device already counts', async () => {
    const { user } = setup(fullPlan(), {
      'PUT /api/workout-sessions/*': { network: true },
      'GET /api/workout-sessions': { network: true },
    })

    await user.click(await screen.findByRole('button', { name: 'Treino feito' }))

    expect(await screen.findByRole('heading', { name: 'Treino de hoje feito!' })).toBeInTheDocument()
    expect(await outboxItems(ana.id)).toHaveLength(1)
    expect(screen.getByText(/1 registro aguardando internet/)).toBeInTheDocument()
  })

  it('a workout already logged today shows as done', async () => {
    setup(fullPlan(), {
      'GET /api/workout-sessions': { body: { data: { sessions: [sessionSummary()], cardio: [] } } },
    })

    expect(await screen.findByRole('heading', { name: 'Treino de hoje feito!' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Treino feito' })).not.toBeInTheDocument()
  })

  it('a workout in progress on the device is resumed from here', async () => {
    await draftStore.save(ana.id, {
      id: 'd',
      dayId: 11,
      name: 'Treino A',
      startedAt: MONDAY.toISOString(),
      exercises: [],
      current: 0,
      notes: '',
      cardio: null,
      restEndsAt: null,
      restTotal: 0,
    })
    setup(fullPlan())

    expect(await screen.findByRole('heading', { name: 'Treino em andamento' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Continuar treino' })).toHaveAttribute('href', '/treino/sessao')
  })

  it('on a day without workout: rest, and the next one of the week', async () => {
    vi.setSystemTime(TUESDAY)
    setup(fullPlan({ days: [trainingDay(), trainingDay({ id: 12, name: 'Treino B', weekday: 'thu' })] }))

    expect(await screen.findByRole('heading', { name: 'Hoje é dia de descanso' })).toBeInTheDocument()
    expect(screen.getByText('Próximo treino: Treino B (Quinta).')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Treino feito' })).not.toBeInTheDocument()
  })

  it('a plan without weekdays lets the person pick the workout', async () => {
    setup(
      fullPlan({
        source: 'manual',
        days: [trainingDay({ weekday: null }), trainingDay({ id: 12, name: 'Treino B', weekday: null })],
      }),
    )

    const list = await screen.findByRole('list', { name: 'Treinos da semana' })
    expect(screen.getByRole('heading', { name: 'Qual treino hoje?' })).toBeInTheDocument()
    expect(within(list).getByRole('link', { name: 'Iniciar Treino B' })).toHaveAttribute(
      'href',
      '/treino/sessao?dia=12',
    )
  })

  it('without a plan, the questionnaire card stays', async () => {
    setup(null)
    expect(await screen.findByRole('heading', { name: 'Respostas salvas' })).toBeInTheDocument()
    expect(screen.queryByText('Treino do dia')).not.toBeInTheDocument()
  })

  it('is read-only while an admin is impersonating', async () => {
    setup(
      fullPlan(),
      {},
      makeUser({ impersonation: { admin_name: 'Admin', expires_at: '2026-12-07T13:00:00Z' } }),
    )

    expect(await screen.findByRole('heading', { name: 'Treino A' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Iniciar treino' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Treino feito' })).not.toBeInTheDocument()
  })
})

describe('Hoje → Peso de hoje (phase 9)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TUESDAY)
  })

  it('logs today’s weight, showing the last one as a hint', async () => {
    let weights = [{ date: '2026-12-05', weight_kg: 81 }]
    const { user, callsTo } = setup(null, {
      'GET /api/body-weights': () => ({ body: { data: weights } }),
      'PUT /api/body-weights/*': (body) => {
        weights = [...weights, { date: '2026-12-08', weight_kg: body?.weight_kg as number }]
        return { body: { data: weights.at(-1) } }
      },
    })

    expect(await screen.findByRole('heading', { name: 'Peso de hoje' })).toBeInTheDocument()
    expect(screen.getByText('Último: 81 kg')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Seu peso hoje'), '80,6')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(callsTo('PUT /api/body-weights/2026-12-08')).toHaveLength(1))
    expect(callsTo('PUT /api/body-weights/2026-12-08')[0].body).toEqual({ weight_kg: 80.6 })
    expect(await screen.findByText('80,6 kg')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Alterar' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver evolução' })).toHaveAttribute('href', '/progresso')
  })

  it('changes a weight already logged today', async () => {
    const { user, callsTo } = setup(null, {
      'GET /api/body-weights': { body: { data: [{ date: '2026-12-08', weight_kg: 80 }] } },
      'PUT /api/body-weights/*': (body) => ({
        body: { data: { date: '2026-12-08', weight_kg: body?.weight_kg } },
      }),
    })

    await user.click(await screen.findByRole('button', { name: 'Alterar' }))
    const field = screen.getByLabelText('Seu peso hoje')
    expect(field).toHaveValue('80')
    await user.clear(field)
    await user.type(field, '79,8')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(callsTo('PUT /api/body-weights/2026-12-08')).toHaveLength(1))
    expect(callsTo('PUT /api/body-weights/2026-12-08')[0].body).toEqual({ weight_kg: 79.8 })
  })
})

describe('Hoje → Refeições do dia', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TUESDAY)
  })

  it('lists the meals of today with "comi / não comi"', async () => {
    const { user, callsTo } = setup(null, {
      'GET /api/diet-plans/current': { body: { data: dietPlan() } },
      'GET /api/meal-checks': {
        body: { data: [{ date: '2026-12-08', meal_id: 11, meal_name: 'Café da manhã', status: 'eaten' }] },
      },
      'PUT /api/meal-checks/*/*': { body: { data: null } },
    })

    expect(await screen.findByText('Refeições do dia')).toBeInTheDocument()
    expect(await screen.findByText('1 de 3 refeições feitas')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Refeições de hoje' })
    expect(within(list).getByText('Pão francês · Ovo cozido')).toBeInTheDocument()
    expect(within(list).getByRole('button', { name: 'Comi: Café da manhã' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await user.click(within(list).getByRole('button', { name: 'Não comi: Jantar' }))
    await waitFor(() => expect(callsTo('PUT /api/meal-checks/2026-12-08/13')).toHaveLength(1))
    expect(screen.getByRole('link', { name: 'Ver o plano alimentar' })).toHaveAttribute('href', '/dieta')
  })

  it('with training and rest days, shows the day of today', async () => {
    setup(null, {
      'GET /api/diet-plans/current': { body: { data: splitDietPlan() } },
      'GET /api/meal-checks': { body: { data: [] } },
    })

    expect(await screen.findByText('Almoço de descanso')).toBeInTheDocument()
    expect(screen.getByText('0 de 1 refeição feita · Dia de descanso')).toBeInTheDocument()
  })

  it('without a diet plan, there is no meals card', async () => {
    setup(null, { 'GET /api/diet-plans/current': { body: { data: null } } })
    expect(await screen.findByRole('heading', { name: 'Respostas salvas' })).toBeInTheDocument()
    expect(screen.queryByText('Refeições do dia')).not.toBeInTheDocument()
  })
})
