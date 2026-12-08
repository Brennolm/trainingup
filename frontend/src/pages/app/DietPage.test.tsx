import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DietPlan } from '../../features/diet/dietApi'
import { outboxItems } from '../../features/workout/offline'
import { idbGet } from '../../lib/idb'
import { dietPlan, FOODS, splitDietPlan } from '../../test/dietFixtures'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { filledQuestionnaire } from '../../test/questionnaireFixtures'
import { renderRoute } from '../../test/render'

const ana = makeUser()
const ok = (data: unknown) => ({ body: { data } })

function openDiet(extra: Parameters<typeof mockApi>[0] = {}, plan: DietPlan | null = dietPlan()) {
  const api = mockApi({
    'GET /api/user': signedIn(ana),
    'GET /api/diet-plans/current': ok(plan),
    'GET /api/diet-plans': ok(
      plan ? [{ id: plan.id, source: plan.source, is_active: true, created_at: plan.created_at }] : [],
    ),
    'GET /api/meal-checks': ok([]),
    'PUT /api/meal-checks/*/*': (body) => ok(body?.status ? { status: body.status } : null),
    ...extra,
  })
  return { ...renderRoute('/dieta'), ...api }
}

const mealCard = async (name: string) => within((await screen.findByRole('heading', { name })).closest('li')!)

describe('Dieta', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 8, 12)) // Tuesday
  })

  it('shows the plan: day total against the targets, meals with grams, measures and how it was calculated', async () => {
    openDiet()

    const cafe = await mealCard('Café da manhã')
    expect(cafe.getByText('Pão francês')).toBeInTheDocument()
    expect(cafe.getByText('50 g · 1 unidade')).toBeInTheDocument()
    expect(cafe.getByText('100 g · 2 unidades')).toBeInTheDocument()
    expect(cafe.getByText('300 kcal · P 17 g · C 30 g · G 12 g')).toBeInTheDocument()
    const almoco = await mealCard('Almoço')
    expect(almoco.getByText('150 g · 6 colheres de sopa')).toBeInTheDocument()

    const kcal = screen.getByText('Calorias').parentElement!
    expect(within(kcal).getByText('1.068 kcal')).toBeInTheDocument()
    expect(within(kcal).getByText('meta 1.931 kcal')).toBeInTheDocument()
    expect(screen.getByText('Plano gerado')).toBeInTheDocument()
    expect(screen.getByText('O mesmo plano todos os dias')).toBeInTheDocument()
    expect(screen.getByText('Metabolismo basal (Mifflin-St Jeor): 1.755 kcal.')).toBeInTheDocument()
    expect(screen.getByText('Ajuste do objetivo: -20% → 1.931 kcal por dia.')).toBeInTheDocument()
  })

  it('with BMI of 30 or more, explains the adjusted weight in the BMR and the reference weight', async () => {
    const plan = dietPlan()
    plan.calculation = {
      ...plan.calculation!,
      bmr: 1798,
      bmi: 39.2,
      reference_weight_kg: 76.6,
      bmr_weight_kg: 87.4,
    }
    openDiet({}, plan)

    expect(
      await screen.findByText(
        'Metabolismo basal (Mifflin-St Jeor): 1.798 kcal, sobre o peso ajustado de 87,4 kg. Com IMC alto, só parte do excesso de peso entra na conta, porque a gordura gasta pouca energia.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/peso de referência de 76,6 kg/)).toBeInTheDocument()
  })

  it('swaps a food for one of the same group with the same calories', async () => {
    const swapped = dietPlan()
    swapped.days[0].meals[1].items[0] = {
      ...swapped.days[0].meals[1].items[0],
      food: FOODS.batata,
      grams: 370,
    }
    const { user, callsTo } = openDiet({
      'GET /api/diet-plan-items/103/alternatives': ok([{ food: FOODS.batata, grams: 370 }]),
      'PATCH /api/diet-plan-items/103': ok(swapped),
    })

    const almoco = await mealCard('Almoço')
    await user.click(almoco.getByRole('button', { name: 'Trocar Arroz cozido' }))
    const dialog = await screen.findByRole('dialog', { name: 'Trocar alimento' })
    expect(
      within(dialog).getByText(/Opções no lugar de Arroz cozido \(Arroz e tubérculos\)/),
    ).toBeInTheDocument()
    await user.click(await within(dialog).findByRole('button', { name: /Batata cozida/ }))

    expect(await screen.findByText('Alimento trocado.')).toBeInTheDocument()
    expect(callsTo('PATCH /api/diet-plan-items/103')[0].body).toEqual({ food_id: FOODS.batata.id })
    expect((await mealCard('Almoço')).getByText('Batata cozida')).toBeInTheDocument()
  })

  it('shows the day of today (rest on Tuesday) and switches to the training day', async () => {
    const { user } = openDiet({}, splitDietPlan())

    expect(await screen.findByRole('heading', { name: 'Almoço de descanso' })).toBeInTheDocument()
    expect(screen.getByText('Dias de treino: Segunda, Quarta, Sexta.')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Dia de treino' }))
    expect(await screen.findByRole('heading', { name: 'Almoço de treino' })).toBeInTheDocument()
    expect(screen.getByText('meta 2.124 kcal')).toBeInTheDocument()
  })

  it('switches between the generated and the manual plan', async () => {
    const manual = dietPlan({ id: 8, source: 'manual', calculation: null })
    const { user, callsTo } = openDiet({
      'GET /api/diet-plans': ok([
        { id: 7, source: 'generated', is_active: true, created_at: '2026-12-01T10:00:00Z' },
        { id: 8, source: 'manual', is_active: false, created_at: '2026-12-02T10:00:00Z' },
      ]),
      'POST /api/diet-plans/8/activate': ok(manual),
    })

    await user.click(await screen.findByRole('button', { name: 'Usar o plano manual' }))
    expect(await screen.findByText('Plano trocado.')).toBeInTheDocument()
    expect(callsTo('POST /api/diet-plans/8/activate')).toHaveLength(1)
    expect(screen.getByText('Plano manual')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Editar plano manual' })).toHaveAttribute(
      'href',
      '/dieta/plano-manual',
    )
  })

  it('generates the plan again from the latest answers', async () => {
    const regenerated = dietPlan({ id: 12 })
    regenerated.days[0].meals[0].name = 'Café reforçado'
    const { user, callsTo } = openDiet({
      'POST /api/diet-plans/generate': { status: 201, body: { data: regenerated } },
    })

    await user.click(await screen.findByRole('button', { name: 'Gerar de novo com minhas respostas' }))
    expect(await screen.findByText('Plano alimentar gerado de novo.')).toBeInTheDocument()
    expect(callsTo('POST /api/diet-plans/generate')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Café reforçado' })).toBeInTheDocument()
  })

  it('without a plan, generates one from the completed questionnaire', async () => {
    const { user, callsTo } = openDiet(
      {
        'GET /api/questionnaire': {
          body: { data: filledQuestionnaire({ completed_at: '2026-12-01T10:00:00Z' }), health_consent: true },
        },
        'POST /api/diet-plans/generate': { status: 201, body: { data: dietPlan() } },
      },
      null,
    )

    expect(await screen.findByRole('link', { name: 'Montar plano manual' })).toHaveAttribute(
      'href',
      '/dieta/plano-manual',
    )
    await user.click(await screen.findByRole('button', { name: 'Gerar meu plano alimentar' }))
    expect(await screen.findByRole('heading', { name: 'Café da manhã' })).toBeInTheDocument()
    expect(callsTo('POST /api/diet-plans/generate')).toHaveLength(1)
  })

  it('Hoje: marks a meal as eaten or not, and a second tap clears it', async () => {
    // Like the API: what was saved comes back on the next read.
    const saved = new Map<number, unknown>()
    const save = (meal: number) => (body: Record<string, unknown> | undefined) => {
      if (body?.status)
        saved.set(meal, { date: '2026-12-08', meal_id: meal, meal_name: '', status: body.status })
      else saved.delete(meal)
      return ok(saved.get(meal) ?? null)
    }
    const { user, callsTo } = openDiet({
      'GET /api/meal-checks': () => ok([...saved.values()]),
      'PUT /api/meal-checks/2026-12-08/12': save(12),
      'PUT /api/meal-checks/2026-12-08/13': save(13),
    })
    await user.click(await screen.findByRole('tab', { name: 'Hoje' }))

    expect(await screen.findByText('0 de 3 refeições feitas')).toBeInTheDocument()
    const eaten = screen.getByRole('button', { name: 'Comi: Almoço' })
    await user.click(eaten)
    expect(eaten).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('1 de 3 refeições feitas')).toBeInTheDocument()
    await waitFor(() => expect(callsTo('PUT /api/meal-checks/2026-12-08/12')).toHaveLength(1))
    expect(callsTo('PUT /api/meal-checks/2026-12-08/12')[0].body).toEqual({ status: 'eaten' })

    await user.click(screen.getByRole('button', { name: 'Não comi: Jantar' }))
    await waitFor(() => expect(callsTo('PUT /api/meal-checks/2026-12-08/13')).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Comi: Almoço' }))
    expect(screen.getByRole('button', { name: 'Comi: Almoço' })).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(callsTo('PUT /api/meal-checks/2026-12-08/12')).toHaveLength(2))
    expect(callsTo('PUT /api/meal-checks/2026-12-08/12')[1].body).toEqual({ status: null })
    expect(screen.getByRole('button', { name: 'Não comi: Jantar' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Hoje: offline, the check shows at once and waits in the queue', async () => {
    const { user } = openDiet({ 'PUT /api/meal-checks/*/*': { network: true } })
    await user.click(await screen.findByRole('tab', { name: 'Hoje' }))

    await user.click(await screen.findByRole('button', { name: 'Comi: Café da manhã' }))
    expect(screen.getByRole('button', { name: 'Comi: Café da manhã' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await waitFor(async () =>
      expect(await outboxItems(ana.id)).toEqual([
        {
          kind: 'meal-check',
          id: 'meal-check:2026-12-08:11',
          date: '2026-12-08',
          mealId: 11,
          mealName: 'Café da manhã',
          status: 'eaten',
        },
      ]),
    )
  })

  it('Compras: the week of the plan, cooked and about how much raw, and what was bought stays marked', async () => {
    const { user } = openDiet()
    await user.click(await screen.findByRole('tab', { name: 'Compras' }))

    const cereals = within(await screen.findByRole('list', { name: 'Cereais e derivados' }))
    expect(cereals.getByText('2.100 g (≈ 760 g cru)')).toBeInTheDocument()
    expect(cereals.getByText('7 unidades (350 g)')).toBeInTheDocument()
    const meat = within(screen.getByRole('list', { name: 'Carnes e derivados' }))
    // Chicken: 240 g a day × 7 = 1680 g grilled; × 1.34 = 2251 → 2260 g raw.
    expect(meat.getByText('1.680 g (≈ 2.260 g cru)')).toBeInTheDocument()

    expect(screen.getByText('0 de 4 itens comprados')).toBeInTheDocument()
    await user.click(cereals.getByRole('checkbox', { name: /Arroz cozido/ }))
    expect(screen.getByText('1 de 4 itens comprados')).toBeInTheDocument()
    await waitFor(async () =>
      expect(await idbGet(`shopping:${ana.id}`)).toEqual({ planId: 7, foods: [FOODS.arroz.id] }),
    )
  })
})
