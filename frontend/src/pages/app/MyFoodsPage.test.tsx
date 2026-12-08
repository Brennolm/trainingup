import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Food } from '../../features/diet/dietApi'
import { makeFood } from '../../test/dietFixtures'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { renderRoute } from '../../test/render'

const ok = (data: unknown) => ({ body: { data } })

/** Per 100 g, typed from a 40 g label: 152 kcal, 12 g protein, 14 g carbs, 4,8 g fat. */
const bar = makeFood({
  id: 60,
  name: 'Barra de proteína',
  source: 'user',
  is_own: true,
  kcal: 380,
  protein_g: 30,
  carbs_g: 35,
  fat_g: 12,
  label_portion_g: 40,
})

function openMyFoods(initial: Food[] = []) {
  let foods = initial
  const api = mockApi({
    'GET /api/user': signedIn(makeUser()),
    'GET /api/my-foods': () => ok(foods),
    'POST /api/my-foods': (body) => {
      foods = [makeFood({ id: 61, name: String(body?.name), source: 'user', is_own: true, kcal: 250 })]
      return { status: 201, body: { data: foods[0], message: 'Alimento cadastrado.' } }
    },
    'PUT /api/my-foods/60': { body: { data: bar, message: 'Alimento salvo.' } },
    'DELETE /api/my-foods/60': () => {
      foods = []
      return { body: {} }
    },
  })
  return { ...renderRoute('/dieta/meus-alimentos'), ...api }
}

describe('Dieta → Meus alimentos', () => {
  it('registers a food with the values of the label', async () => {
    const { user, callsTo } = openMyFoods()

    expect(await screen.findByText('Você ainda não cadastrou nenhum alimento.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cadastrar alimento' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cadastrar alimento' })
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(within(dialog).getByText('Informe o nome do alimento.')).toBeInTheDocument()
    expect(within(dialog).getAllByText('Informe um número.')).toHaveLength(5)

    await user.type(within(dialog).getByRole('textbox', { name: 'Nome' }), 'Granola caseira')
    for (const [field, value] of [
      ['Porção', '40'],
      ['Calorias', '160'],
      ['Proteína', '4'],
      ['Carboidrato', '24'],
      ['Gordura', '5,5'],
    ]) {
      await user.type(within(dialog).getByRole('textbox', { name: field }), value)
    }
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText('Alimento cadastrado.')).toBeInTheDocument()
    expect(callsTo('POST /api/my-foods')[0].body).toEqual({
      name: 'Granola caseira',
      portion_g: 40,
      kcal: 160,
      protein_g: 4,
      carbs_g: 24,
      fat_g: 5.5,
      fiber_g: null,
      sodium_mg: null,
    })
    expect(await screen.findByText('Granola caseira')).toBeInTheDocument()
  })

  it('edits with the label values back from 100 g, and deletes', async () => {
    const { user, callsTo } = openMyFoods([bar])

    await user.click(await screen.findByRole('button', { name: 'Editar Barra de proteína' }))
    const dialog = await screen.findByRole('dialog', { name: 'Editar alimento' })
    expect(within(dialog).getByRole('textbox', { name: 'Porção' })).toHaveValue('40')
    expect(within(dialog).getByRole('textbox', { name: 'Calorias' })).toHaveValue('152')
    expect(within(dialog).getByRole('textbox', { name: 'Gordura' })).toHaveValue('4,8')
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Alimento salvo.')).toBeInTheDocument()
    expect(callsTo('PUT /api/my-foods/60')[0].body).toMatchObject({ kcal: 152, fat_g: 4.8, portion_g: 40 })

    await user.click(screen.getByRole('button', { name: 'Excluir Barra de proteína' }))
    await user.click(await screen.findByRole('button', { name: 'Excluir' }))
    expect(await screen.findByText('Alimento excluído.')).toBeInTheDocument()
    expect(callsTo('DELETE /api/my-foods/60')).toHaveLength(1)
    expect(await screen.findByText('Você ainda não cadastrou nenhum alimento.')).toBeInTheDocument()
  })

  it('shows the API message for a field', async () => {
    const { user } = openMyFoods()
    mockApi({
      'GET /api/user': signedIn(makeUser()),
      'GET /api/my-foods': ok([]),
      'POST /api/my-foods': {
        status: 422,
        body: { message: 'x', errors: { carbs_g: ['Os macronutrientes passam do peso da porção.'] } },
      },
    })

    await user.click(await screen.findByRole('button', { name: 'Cadastrar alimento' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cadastrar alimento' })
    await user.type(within(dialog).getByRole('textbox', { name: 'Nome' }), 'X')
    for (const field of ['Porção', 'Calorias', 'Proteína', 'Carboidrato', 'Gordura']) {
      await user.type(within(dialog).getByRole('textbox', { name: field }), '10')
    }
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(
      await within(dialog).findByText('Os macronutrientes passam do peso da porção.'),
    ).toBeInTheDocument()
  })
})
