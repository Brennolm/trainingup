import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { DietPlan, DietTargets } from '../../features/diet/dietApi'
import { dietPlan, FOODS, makeFood } from '../../test/dietFixtures'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { renderRoute } from '../../test/render'

const ok = (data: unknown) => ({ body: { data } })
const macros = (kcal: number) => ({ kcal, protein_g: 160, fat_g: 64, carbs_g: 179 })
const TARGETS: DietTargets = {
  all: macros(1931),
  training: macros(2124),
  rest: macros(1786),
  training_weekdays: ['mon', 'wed', 'fri'],
}
const OWN = makeFood({
  id: 50,
  name: 'Pão de queijo da padaria',
  source: 'user',
  is_own: true,
  kcal: 330,
  label_portion_g: 50,
})

function openEditor(plan: DietPlan | null = null, targets: DietTargets | null = TARGETS) {
  // Like the API: the saved plan is the current one afterwards.
  let current = plan
  const api = mockApi({
    'GET /api/user': signedIn(makeUser()),
    'GET /api/diet-plans/current': () => ok(current),
    'GET /api/diet-plans/targets': ok(targets),
    'GET /api/foods': ok([...Object.values(FOODS), OWN]),
    'GET /api/diet-plans': ok([]),
    'GET /api/meal-checks': ok([]),
    'PUT /api/diet-plans/manual': (body) => {
      const days = body?.days as { day_type: 'all' }[]
      current = dietPlan({ id: 9, source: 'manual', days: dietPlan().days.slice(0, days.length) })
      return ok(current)
    },
  })
  return { ...renderRoute('/dieta/plano-manual'), ...api }
}

describe('Dieta → Plano manual', () => {
  it('builds a plan from scratch: searches a food, sets the grams, sees the total and saves', async () => {
    const { user, callsTo } = openEditor()

    const name = await screen.findByRole('textbox', { name: 'Nome da refeição 1' })
    expect(name).toHaveValue('Refeição 1')
    await user.clear(name)
    await user.type(name, 'Almoço')

    await user.click(screen.getByRole('button', { name: 'Adicionar alimento' }))
    const dialog = await screen.findByRole('dialog', { name: 'Escolher alimento' })
    await user.type(within(dialog).getByRole('textbox', { name: 'Buscar alimento' }), 'frango')
    await user.click(within(dialog).getByRole('button', { name: /Peito de frango grelhado/ }))

    const grams = screen.getByRole('textbox', { name: 'Gramas de Peito de frango grelhado' })
    expect(grams).toHaveValue('100')
    await user.clear(grams)
    await user.type(grams, '150')
    const kcal = screen.getByText('Calorias').parentElement!
    expect(within(kcal).getByText('240 kcal')).toBeInTheDocument()
    expect(within(kcal).getByText('meta 1.931 kcal')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Salvar e usar este plano' }))
    expect(await screen.findByText('Plano manual salvo e em uso.')).toBeInTheDocument()
    expect(callsTo('PUT /api/diet-plans/manual')[0].body).toEqual({
      days: [{ day_type: 'all', meals: [{ name: 'Almoço', items: [{ food_id: 4, grams: 150 }] }] }],
    })
    expect(await screen.findByRole('heading', { name: 'Dieta' })).toBeInTheDocument()
    expect(await screen.findByText('Plano manual')).toBeInTheDocument()
  })

  it('refuses a meal without food or with grams out of range', async () => {
    const { user, callsTo } = openEditor()

    await user.click(await screen.findByRole('button', { name: 'Salvar e usar este plano' }))
    expect(screen.getByText('Adicione pelo menos um alimento.')).toBeInTheDocument()
    expect(screen.getByText(/Confira os campos marcados/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Adicionar alimento' }))
    await user.click(await screen.findByRole('button', { name: /Arroz cozido/ }))
    const grams = screen.getByRole('textbox', { name: 'Gramas de Arroz cozido' })
    await user.clear(grams)
    await user.type(grams, '0')
    await user.click(screen.getByRole('button', { name: 'Salvar e usar este plano' }))
    expect(screen.getByText('Entre 1 e 2000 g.')).toBeInTheDocument()
    expect(callsTo('PUT /api/diet-plans/manual')).toHaveLength(0)
  })

  it('search ignores accents and lists own foods first', async () => {
    const { user } = openEditor()

    await user.click(await screen.findByRole('button', { name: 'Adicionar alimento' }))
    const dialog = await screen.findByRole('dialog', { name: 'Escolher alimento' })
    await user.type(within(dialog).getByRole('textbox', { name: 'Buscar alimento' }), 'pao')
    const results = within(within(dialog).getByRole('list', { name: 'Alimentos encontrados' })).getAllByRole(
      'button',
    )
    expect(results.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Pão de queijo da padariaMeu alimento'),
      expect.stringContaining('Pão francês'),
    ])
  })

  it('starts from the active plan and splits it into training and rest days', async () => {
    const { user, callsTo } = openEditor(dietPlan())

    expect(await screen.findByRole('textbox', { name: 'Nome da refeição 3' })).toHaveValue('Jantar')
    await user.click(screen.getByRole('radio', { name: 'Treino e descanso' }))
    await user.click(screen.getByRole('radio', { name: 'Dia de descanso' }))
    expect(screen.getByText('meta 1.786 kcal')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remover a refeição Jantar' }))

    await user.click(screen.getByRole('button', { name: 'Salvar e usar este plano' }))
    await waitFor(() => expect(callsTo('PUT /api/diet-plans/manual')).toHaveLength(1))
    const days = callsTo('PUT /api/diet-plans/manual')[0].body?.days as {
      day_type: string
      meals: unknown[]
    }[]
    expect(days.map((d) => [d.day_type, d.meals.length])).toEqual([
      ['training', 3],
      ['rest', 2],
    ])
  })

  it('without answers there are no targets, only the totals', async () => {
    openEditor(null, null)
    expect(await screen.findByText(/Sem metas/)).toBeInTheDocument()
    expect(screen.queryByText(/^meta /)).not.toBeInTheDocument()
  })
})
