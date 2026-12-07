import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { WorkoutPlan } from '../../features/workout/workoutPlansApi'
import { sampleExercises } from '../../test/exerciseFixtures'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { renderRoute } from '../../test/render'
import { fullPlan } from '../../test/workoutFixtures'

const manual = fullPlan({ id: 2, source: 'manual', cardio: null })

function setup(plan: WorkoutPlan | null, user = makeUser()) {
  const api = mockApi({
    'GET /api/user': signedIn(user),
    'GET /api/workout-plans/current': { body: { data: plan } },
    'GET /api/workout-plans': { body: { data: [] } },
    'GET /api/exercises': { body: { data: sampleExercises } },
    'PUT /api/workout-plans/manual': { body: { data: manual } },
  })
  return { ...renderRoute('/treino/ficha'), ...api }
}

const day = (name: string) => within(screen.getByRole('group', { name }))

describe('Treino → Ficha manual', () => {
  it('builds a plan from scratch, checking every field before saving', async () => {
    const { user, router, callsTo } = setup(null)

    expect(await screen.findByRole('heading', { name: 'Ficha manual' })).toBeInTheDocument()
    expect(day('Treino A').getByLabelText('Nome do treino')).toHaveValue('Treino A')

    // Nothing in the workout yet.
    await user.click(screen.getByRole('button', { name: 'Salvar ficha' }))
    expect(screen.getByText('Corrija os campos destacados.')).toBeInTheDocument()
    expect(callsTo('PUT /api/workout-plans/manual')).toHaveLength(0)

    // Only exercises of the base.
    await user.click(day('Treino A').getByRole('button', { name: 'Adicionar exercício' }))
    const picker = await screen.findByRole('dialog', { name: 'Escolher exercício' })
    await user.type(within(picker).getByLabelText('Buscar exercício'), 'flexao')
    await user.click(await within(picker).findByRole('button', { name: /Flexão de braços/ }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(day('Treino A').getByText('Flexão de braços')).toBeInTheDocument()

    await user.clear(day('Treino A').getByLabelText('Reps mín.'))
    await user.type(day('Treino A').getByLabelText('Reps mín.'), '15')
    await user.click(screen.getByRole('button', { name: 'Salvar ficha' }))
    expect(day('Treino A').getByText('Maior ou igual ao mínimo, até 50.')).toBeInTheDocument()

    await user.clear(day('Treino A').getByLabelText('Reps máx.'))
    await user.type(day('Treino A').getByLabelText('Reps máx.'), '20')
    await user.type(day('Treino A').getByLabelText('Carga-alvo'), '7,5')
    await user.selectOptions(day('Treino A').getByLabelText('Dia da semana'), 'Terça')

    // A second workout; the weekday already taken is not offered again.
    await user.click(screen.getByRole('button', { name: 'Adicionar treino' }))
    expect(
      within(day('Treino B').getByLabelText('Dia da semana')).queryByRole('option', { name: 'Terça' }),
    ).toBeNull()
    await user.click(day('Treino B').getByRole('button', { name: 'Adicionar exercício' }))
    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: /Agachamento livre/ }),
    )

    await user.click(screen.getByRole('button', { name: 'Salvar ficha' }))

    expect(await screen.findByText('Ficha salva e em uso.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/treino')
    expect(callsTo('PUT /api/workout-plans/manual')[0].body).toEqual({
      days: [
        {
          name: 'Treino A',
          weekday: 'tue',
          exercises: [
            { exercise_id: 3, sets: 3, reps_min: 15, reps_max: 20, rest_seconds: 90, target_load_kg: 7.5 },
          ],
        },
        {
          name: 'Treino B',
          weekday: null,
          exercises: [
            { exercise_id: 2, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90, target_load_kg: null },
          ],
        },
      ],
    })
  })

  it('starts from a copy of the generated plan and lets the person reorder and remove', async () => {
    const { user, callsTo } = setup(fullPlan())

    await screen.findByRole('heading', { name: 'Ficha manual' })
    const a = day('Treino A')
    expect(a.getByText('Supino reto com halteres')).toBeInTheDocument()
    expect(a.getAllByLabelText('Séries').map((i) => (i as HTMLInputElement).value)).toEqual(['3', '2'])

    await user.click(a.getByRole('button', { name: 'Descer Supino reto com halteres' }))
    await user.click(a.getByRole('button', { name: 'Remover Supino reto com halteres' }))
    await user.click(screen.getByRole('button', { name: 'Salvar ficha' }))

    await screen.findByText('Ficha salva e em uso.')
    expect(callsTo('PUT /api/workout-plans/manual')[0].body).toEqual({
      days: [
        {
          name: 'Treino A',
          weekday: 'mon',
          exercises: [
            { exercise_id: 2, sets: 2, reps_min: 6, reps_max: 10, rest_seconds: 120, target_load_kg: null },
          ],
        },
      ],
    })
  })

  it('shows and saves target loads in the person’s unit', async () => {
    const withLoad = fullPlan({
      source: 'manual',
      days: [
        { ...fullPlan().days[0], exercises: [{ ...fullPlan().days[0].exercises[0], target_load_kg: 20 }] },
      ],
    })
    const { user, callsTo } = setup(
      withLoad,
      makeUser({ preferences: { theme: 'dark', weight_unit: 'lb', length_unit: 'cm', locale: 'pt_BR' } }),
    )

    const load = await screen.findByLabelText('Carga-alvo')
    expect(load).toHaveValue('44,1')
    await user.clear(load)
    await user.type(load, '50')
    await user.click(screen.getByRole('button', { name: 'Salvar ficha' }))

    await screen.findByText('Ficha salva e em uso.')
    const body = callsTo('PUT /api/workout-plans/manual')[0].body as {
      days: { exercises: { target_load_kg: number }[] }[]
    }
    expect(body.days[0].exercises[0].target_load_kg).toBe(22.68)
  })
})
