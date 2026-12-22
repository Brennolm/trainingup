import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { sampleExercises } from '../../test/exerciseFixtures'
import { makeUser, mockApi, signedIn, type ApiCall } from '../../test/mockApi'
import { filledQuestionnaire } from '../../test/questionnaireFixtures'
import { renderRoute } from '../../test/render'
import { fullPlan, planItem, trainingDay } from '../../test/workoutFixtures'
import { outboxItems, planCache } from './offline'
import type { PlanSummary, WorkoutPlan } from './workoutPlansApi'

const ana = makeUser()
const summaries: PlanSummary[] = [
  { id: 1, source: 'generated', is_active: true, days_count: 1, created_at: '2026-12-07T12:00:00Z' },
  { id: 2, source: 'manual', is_active: false, days_count: 2, created_at: '2026-12-06T12:00:00Z' },
]
const ok = (plan: WorkoutPlan | null) => ({ body: { data: plan } })
/** Calls to a path that ends in a UUID made on the device. */
const callsUnder = (calls: ApiCall[], method: string, prefix: string) =>
  calls.filter((c) => c.method === method && c.path.startsWith(prefix))

function setup(extra: Parameters<typeof mockApi>[0] = {}, plan: WorkoutPlan | null = fullPlan()) {
  const api = mockApi({
    'GET /api/user': signedIn(ana),
    'GET /api/workout-plans/current': ok(plan),
    'GET /api/workout-plans': { body: { data: summaries } },
    ...extra,
  })
  return { ...renderRoute('/treino'), ...api }
}

const dayCard = async () => within((await screen.findByRole('heading', { name: 'Treino A' })).closest('li')!)

describe('Treino → Meu plano', () => {
  it('shows the week with each exercise, its prescription, "última vez" target and the cardio', async () => {
    setup()

    const day = await dayCard()
    expect(day.getByText('Segunda')).toBeInTheDocument()
    expect(day.getByText('Supino reto com halteres')).toBeInTheDocument()
    expect(day.getByText('3 × 8–12 · descanso 90 s')).toBeInTheDocument()
    expect(day.getByText('Agachamento livre com barra')).toBeInTheDocument()
    expect(day.getByText('2 × 6–10 · descanso 120 s')).toBeInTheDocument()
    expect(day.getByRole('button', { name: 'Iniciar treino' })).toBeInTheDocument()
    expect(day.getByRole('button', { name: 'Treino feito' })).toBeInTheDocument()

    expect(screen.getByText('Plano gerado')).toBeInTheDocument()
    expect(screen.getByText('1 treino por semana')).toBeInTheDocument()
    expect(screen.getByText('Caminhada · 2 vezes por semana · 30 min · intensidade leve')).toBeInTheDocument()
    expect(screen.getByText('Sugestão de dias: Terça, Quinta.')).toBeInTheDocument()
  })

  it('swaps an exercise for one of the same pattern and muscle', async () => {
    const swapped = fullPlan({
      days: [
        trainingDay({ exercises: [planItem({ exercise: sampleExercises[2] }), trainingDay().exercises[1]] }),
      ],
    })
    const { user, callsTo } = setup({
      'GET /api/workout-plan-exercises/101/alternatives': { body: { data: [sampleExercises[2]] } },
      'PATCH /api/workout-plan-exercises/101': { body: { data: swapped } },
    })

    await user.click(await screen.findByRole('button', { name: 'Trocar Supino reto com halteres' }))
    const dialog = await screen.findByRole('dialog', { name: 'Trocar exercício' })
    await user.click(await within(dialog).findByRole('button', { name: /Flexão de braços/ }))

    expect(await screen.findByText('Exercício trocado.')).toBeInTheDocument()
    expect(callsTo('PATCH /api/workout-plan-exercises/101')[0].body).toEqual({ exercise_id: 3 })
    expect((await dayCard()).getByText('Flexão de braços')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says when there is no other exercise for the slot', async () => {
    const { user } = setup({ 'GET /api/workout-plan-exercises/102/alternatives': { body: { data: [] } } })

    await user.click(await screen.findByRole('button', { name: 'Trocar Agachamento livre com barra' }))
    expect(
      await screen.findByText('Não há outro exercício que sirva para você nesta vaga.'),
    ).toBeInTheDocument()
  })

  it('switches between the generated plan and the manual plan', async () => {
    const manual = fullPlan({ id: 2, source: 'manual', cardio: null })
    const { user, callsTo } = setup({ 'POST /api/workout-plans/2/activate': ok(manual) })

    await user.click(await screen.findByRole('button', { name: 'Usar a ficha manual' }))

    expect(await screen.findByText('Plano trocado.')).toBeInTheDocument()
    expect(callsTo('POST /api/workout-plans/2/activate')).toHaveLength(1)
    expect(screen.getByText('Ficha manual')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Editar ficha' })).toHaveAttribute('href', '/treino/ficha')
    // A manual plan is edited, not swapped.
    expect(screen.queryByRole('button', { name: /^Trocar / })).not.toBeInTheDocument()
  })

  it('"Treino feito" logs a quick check of the day', async () => {
    const { user, calls } = setup({ 'PUT /api/workout-sessions/*': { body: { data: {} } } })

    await user.click((await dayCard()).getByRole('button', { name: 'Treino feito' }))

    expect(await screen.findByText('Treino A marcado como feito.')).toBeInTheDocument()
    const [call] = callsUnder(calls, 'PUT', '/api/workout-sessions/')
    expect(call.path).toMatch(/^\/api\/workout-sessions\/[0-9a-f-]{36}$/)
    expect(call.body).toMatchObject({
      source: 'quick_check',
      workout_plan_day_id: 11,
      name: 'Treino A',
      exercises: [],
      cardio: null,
    })
    expect(await outboxItems(ana.id)).toEqual([])
  })

  it('keeps the quick check on the device while offline and says it is waiting', async () => {
    const { user } = setup({ 'PUT /api/workout-sessions/*': { network: true } })

    await user.click((await dayCard()).getByRole('button', { name: 'Treino feito' }))

    expect(await screen.findByText('1 registro aguardando internet para ser enviado.')).toBeInTheDocument()
    const queued = await outboxItems(ana.id)
    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({ kind: 'session', payload: { source: 'quick_check' } })
  })

  it('logs cardio on its own, checking the minutes', async () => {
    const { user, calls } = setup({ 'PUT /api/cardio-logs/*': { body: { data: {} } } })

    await user.click(await screen.findByRole('button', { name: 'Registrar cardio' }))
    const dialog = await screen.findByRole('dialog', { name: 'Registrar cardio de hoje' })
    const minutes = within(dialog).getByLabelText('Duração')
    expect(minutes).toHaveValue('30')

    await user.clear(minutes)
    await user.type(minutes, '0')
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(within(dialog).getByText('Informe de 1 a 600 minutos.')).toBeInTheDocument()

    await user.clear(minutes)
    await user.type(minutes, '45')
    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'Bicicleta')
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText('Cardio registrado.')).toBeInTheDocument()
    const [put] = callsUnder(calls, 'PUT', '/api/cardio-logs/')
    expect(put.body).toMatchObject({ type: 'cycling', minutes: 45 })
    expect(put.body?.performed_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('shows the copy saved on the device when the API cannot be reached', async () => {
    await planCache.save(ana.id, fullPlan())
    setup({ 'GET /api/workout-plans/current': { network: true } })

    expect(
      await screen.findByText(/Sem conexão: mostrando a última cópia salva no aparelho/),
    ).toBeInTheDocument()
    const day = await dayCard()
    expect(day.getByRole('button', { name: 'Iniciar treino' })).toBeInTheDocument()
    // Swapping and switching need the API.
    expect(day.queryByRole('button', { name: /^Trocar / })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Usar a ficha manual' })).not.toBeInTheDocument()
  })

  it('is read-only while an admin is impersonating', async () => {
    mockApi({
      'GET /api/user': signedIn(
        makeUser({ impersonation: { admin_name: 'Admin', expires_at: '2026-12-07T13:00:00Z' } }),
      ),
      'GET /api/workout-plans/current': ok(fullPlan()),
    })
    renderRoute('/treino')

    const day = await dayCard()
    expect(day.getByText('Supino reto com halteres')).toBeInTheDocument()
    expect(day.queryByRole('button', { name: 'Iniciar treino' })).not.toBeInTheDocument()
    expect(day.queryByRole('button', { name: 'Treino feito' })).not.toBeInTheDocument()
    expect(day.queryByRole('button', { name: /^Trocar / })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registrar cardio' })).not.toBeInTheDocument()
  })

  it('"Gerar de novo com minhas respostas" makes a new generated plan (phase 12)', async () => {
    const { user, callsTo } = setup({
      'POST /api/workout-plans/generate': { status: 201, body: { data: fullPlan({ id: 3 }) } },
    })

    await user.click(await screen.findByRole('button', { name: 'Gerar de novo com minhas respostas' }))

    expect(await screen.findByText('Plano de treino gerado de novo.')).toBeInTheDocument()
    expect(callsTo('POST /api/workout-plans/generate')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Planos anteriores' })).toHaveAttribute('href', '/treino/planos')
  })
})

describe('Treino → Meu plano without a plan', () => {
  const completed = filledQuestionnaire({ completed_at: '2026-11-22T13:00:00Z' })
  const questionnaire = (data = completed) => ({ body: { data, health_consent: true } })

  it('generates the plan from the completed questionnaire', async () => {
    const { user, callsTo } = setup(
      {
        'GET /api/questionnaire': questionnaire(),
        'POST /api/workout-plans/generate': ok(fullPlan()),
      },
      null,
    )

    expect(await screen.findByRole('heading', { name: 'Seu plano de treino' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Montar ficha manual' })).toHaveAttribute('href', '/treino/ficha')
    await user.click(await screen.findByRole('button', { name: 'Gerar meu plano' }))

    expect(await screen.findByRole('heading', { name: 'Treino A' })).toBeInTheDocument()
    expect(callsTo('POST /api/workout-plans/generate')).toHaveLength(1)
    await waitFor(async () => expect((await planCache.load(ana.id))?.id).toBe(1))
  })

  it('points to the training section when the API says answers are missing', async () => {
    const { user } = setup(
      {
        'GET /api/questionnaire': questionnaire(),
        'POST /api/workout-plans/generate': {
          status: 409,
          body: { message: 'Faltam respostas de treino.', code: 'questionnaire_incomplete' },
        },
      },
      null,
    )

    await user.click(await screen.findByRole('button', { name: 'Gerar meu plano' }))

    expect(await screen.findByText('Faltam respostas de treino.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Responder equipamentos e lesões' })).toHaveAttribute(
      'href',
      '/perfil/meus-dados/treino',
    )
  })

  it('asks for the questionnaire when it is not done yet', async () => {
    setup({ 'GET /api/questionnaire': questionnaire(filledQuestionnaire()) }, null)

    expect(await screen.findByRole('link', { name: 'Responder o questionário' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gerar meu plano' })).not.toBeInTheDocument()
  })
})
