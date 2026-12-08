import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { FoodGroup, MealTemplate } from '../../features/diet/dietApi'
import { FOODS, makeFood } from '../../test/dietFixtures'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { renderRoute } from '../../test/render'

const admin = makeUser({ id: 9, name: 'Brenno Leite', role: 'admin' })
const ok = (data: unknown) => ({ body: { data } })

const GROUPS: FoodGroup[] = [
  { id: 1, slug: 'breads', name: 'Pães', role: 'carb', is_active: true },
  { id: 2, slug: 'grains', name: 'Arroz e tubérculos', role: 'carb', is_active: true },
  { id: 3, slug: 'proteins', name: 'Proteínas', role: 'protein', is_active: true },
]
const TACO_ONLY = makeFood({ id: 70, name: 'Acerola, crua', category: 'Frutas e derivados', kcal: 33 })
const ALL_FOODS = [...Object.values(FOODS), TACO_ONLY]

describe('Admin → Alimentos', () => {
  function open(extra: Parameters<typeof mockApi>[0] = {}) {
    const api = mockApi({
      'GET /api/user': signedIn(admin),
      'GET /api/admin/foods': ok(ALL_FOODS),
      'GET /api/admin/food-groups': ok(GROUPS),
      ...extra,
    })
    return { ...renderRoute('/admin/alimentos'), ...api }
  }

  it('searches the base ignoring accents and filters by group', async () => {
    const { user } = open()

    expect(await screen.findByText('6 alimentos')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Buscar' }), 'pao')
    const list = screen.getByRole('list', { name: 'Alimentos' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(list).getByText('Pão francês')).toBeInTheDocument()
    expect(within(list).getByText('Pães')).toBeInTheDocument()

    await user.clear(screen.getByRole('textbox', { name: 'Buscar' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Grupo' }), 'Sem grupo')
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([expect.stringContaining('Acerola, cruaTACO')])
  })

  it('creates a food and shows the field errors of the API', async () => {
    let fail = true
    const { user, callsTo } = open({
      'POST /api/admin/foods': () =>
        fail
          ? {
              status: 422,
              body: {
                message: 'x',
                errors: { measure_g: ['Para arredondar por unidade, informe a medida.'] },
              },
            }
          : { status: 201, body: { data: TACO_ONLY, message: 'Alimento cadastrado.' } },
    })

    await user.click(await screen.findByRole('button', { name: 'Cadastrar alimento' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cadastrar alimento' })
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(within(dialog).getByText('Informe o nome.')).toBeInTheDocument()

    await user.type(within(dialog).getByRole('textbox', { name: 'Nome' }), 'Pasta de amendoim')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Grupo' }), 'Proteínas')
    for (const [field, value] of [
      ['Calorias', '588'],
      ['Proteína', '25'],
      ['Carboidrato', '20'],
      ['Gordura', '50'],
      ['Porção de referência', '15'],
    ]) {
      await user.type(within(dialog).getByRole('textbox', { name: field }), value)
    }
    await user.click(within(dialog).getByRole('checkbox', { name: /Arredondar por unidade/ }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Leite e derivados' }))
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(
      await within(dialog).findByText('Para arredondar por unidade, informe a medida.'),
    ).toBeInTheDocument()

    fail = false
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Alimento cadastrado.')).toBeInTheDocument()
    expect(callsTo('POST /api/admin/foods')[1].body).toMatchObject({
      name: 'Pasta de amendoim',
      food_group_id: 3,
      kcal: 588,
      fat_g: 50,
      portion_g: 15,
      by_unit: true,
      measure: null,
      contains: ['dairy'],
      is_active: true,
    })
  })

  it('edits the groups: role, order and deactivation', async () => {
    const { user, callsTo } = open({
      'PUT /api/admin/food-groups/order': ok([GROUPS[1], GROUPS[0], GROUPS[2]]),
      'PUT /api/admin/food-groups/3': (body) => ({
        body: { data: [GROUPS[0], GROUPS[1], { ...GROUPS[2], ...body }], message: 'Grupo salvo.' },
      }),
    })
    await user.click(await screen.findByRole('tab', { name: 'Grupos' }))

    await user.click(await screen.findByRole('button', { name: 'Descer Pães' }))
    await waitFor(() =>
      expect(callsTo('PUT /api/admin/food-groups/order')[0]?.body).toEqual({ ids: [2, 1, 3] }),
    )

    await user.click(screen.getByRole('button', { name: 'Editar Proteínas' }))
    const dialog = await screen.findByRole('dialog', { name: 'Editar grupo' })
    expect(within(dialog).getByText('Dimensionado para a meta de proteína.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: /Ativo/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Grupo salvo.')).toBeInTheDocument()
    expect(callsTo('PUT /api/admin/food-groups/3')[0].body).toEqual({
      name: 'Proteínas',
      role: 'protein',
      is_active: false,
    })
    const groups = screen.getByRole('list', { name: 'Grupos' })
    expect(within(groups).getByText('Inativo')).toBeInTheDocument()
  })
})

describe('Admin → Moldes de refeição', () => {
  const template: MealTemplate = {
    meals_per_day: 3,
    version: 2,
    author: 'Brenno Leite',
    created_at: '2026-12-01T10:00:00Z',
    meals: [
      {
        name: 'Café da manhã',
        kcal_pct: 25,
        slots: [
          { group: 'breads', food: null },
          { group: 'proteins', food: 'ovo-cozido' },
        ],
      },
      {
        name: 'Almoço',
        kcal_pct: 40,
        slots: [
          { group: 'grains', food: null },
          { group: 'proteins', food: null },
        ],
      },
      {
        name: 'Jantar',
        kcal_pct: 35,
        slots: [
          { group: 'grains', food: null },
          { group: 'proteins', food: null },
        ],
      },
    ],
  }

  function open(extra: Parameters<typeof mockApi>[0] = {}) {
    const api = mockApi({
      'GET /api/user': signedIn(admin),
      'GET /api/admin/meal-templates': ok([template, { ...template, meals_per_day: 5, version: 1 }]),
      'GET /api/admin/meal-templates/3/versions': ok([template, { ...template, version: 1, author: null }]),
      'GET /api/admin/food-groups': ok(GROUPS),
      'GET /api/admin/foods': ok(ALL_FOODS),
      ...extra,
    })
    const result = renderRoute('/admin/moldes-de-refeicao')
    return { ...result, ...api }
  }

  it('edits a template: shares must add up to 100%, preferred foods come from the slot group', async () => {
    const { user, callsTo } = open({
      'PUT /api/admin/meal-templates/3': {
        body: { data: { ...template, version: 3 }, message: 'Versão 3 salva.' },
      },
    })

    await user.click(await screen.findByRole('radio', { name: '3' }))
    expect(await screen.findByRole('heading', { name: 'Versão 2' })).toBeInTheDocument()
    expect(screen.getByText('Soma das refeições: 100% (precisa dar 100%).')).toBeInTheDocument()

    const cafe = within(screen.getByRole('list', { name: 'Vagas de Café da manhã' }))
    const preferred = cafe.getAllByRole('combobox', { name: 'Alimento preferido' })[1]
    expect(preferred).toHaveValue('ovo-cozido')
    expect(
      within(preferred)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['O primeiro que a pessoa come', 'Ovo cozido', 'Peito de frango grelhado'])

    const pct = screen.getAllByRole('textbox', { name: 'Calorias do dia' })[0]
    await user.clear(pct)
    await user.type(pct, '30')
    expect(screen.getByText('Soma das refeições: 105% (precisa dar 100%).')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Salvar nova versão' }))
    expect(screen.getByText('As refeições somam 105%: ajuste para dar 100%.')).toBeInTheDocument()
    expect(callsTo('PUT /api/admin/meal-templates/3')).toHaveLength(0)

    const almoco = screen.getAllByRole('textbox', { name: 'Calorias do dia' })[1]
    await user.clear(almoco)
    await user.type(almoco, '35')
    await user.selectOptions(cafe.getAllByRole('combobox', { name: 'Grupo' })[0], 'Arroz e tubérculos')
    await user.click(screen.getByRole('button', { name: 'Salvar nova versão' }))

    expect(await screen.findByText('Versão 3 salva.')).toBeInTheDocument()
    const sent = callsTo('PUT /api/admin/meal-templates/3')[0].body?.meals as MealTemplate['meals']
    expect(sent.map((m) => m.kcal_pct)).toEqual([30, 35, 35])
    expect(sent[0].slots[0]).toEqual({ group: 'grains', food: null })
    expect(screen.getByRole('list', { name: 'Histórico de versões' })).toBeInTheDocument()
  })
})
