import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { dietPlan } from '../../test/dietFixtures'
import { renderRoute } from '../../test/render'
import { fullPlan } from '../../test/workoutFixtures'

const ana = makeUser()
const ok = (data: unknown) => ({ body: { data } })

describe('Treino → Planos anteriores', () => {
  const history = [
    {
      id: 9,
      source: 'generated',
      is_active: true,
      days_count: 3,
      created_at: '2026-12-15T10:00:00Z',
      day_names: ['A', 'B', 'C'],
    },
    {
      id: 5,
      source: 'generated',
      is_active: false,
      days_count: 1,
      created_at: '2026-11-10T10:00:00Z',
      day_names: ['Treino A'],
    },
  ]

  it('is linked from Meu plano and lists every plan, newest first', async () => {
    mockApi({
      'GET /api/user': signedIn(ana),
      'GET /api/workout-plans/current': ok(fullPlan({ id: 9 })),
      'GET /api/workout-plans': ok([]),
      'GET /api/workout-plans/history': ok(history),
    })
    const { user, router } = renderRoute('/treino')

    await user.click(await screen.findByRole('link', { name: 'Planos anteriores' }))

    expect(router.state.location.pathname).toBe('/treino/planos')
    const rows = await screen.findAllByRole('link', { name: /de 2026/ })
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('15 de dezembro de 2026')
    expect(rows[0]).toHaveTextContent('Em uso')
    expect(rows[0]).toHaveTextContent('3 treinos por semana · A, B, C')
    expect(rows[1]).not.toHaveTextContent('Em uso')
    expect(rows[1]).toHaveAttribute('href', '/treino/planos/5')
  })

  it('an old plan is read-only, and "Usar este plano" puts it back in use', async () => {
    const old = fullPlan({ id: 5, is_active: false, created_at: '2026-11-10T10:00:00Z' })
    const { callsTo } = mockApi({
      'GET /api/user': signedIn(ana),
      'GET /api/workout-plans/5': ok(old),
      'POST /api/workout-plans/5/activate': ok({ ...old, is_active: true }),
      'GET /api/workout-plans': ok([]),
      'GET /api/workout-plans/current': ok({ ...old, is_active: true }),
    })
    const { user, router } = renderRoute('/treino/planos/5')

    expect(await screen.findByText('Criado em 10 de novembro de 2026')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Treino A' })).toBeInTheDocument()
    // Read-only: no start, check or swap.
    expect(screen.queryByRole('button', { name: 'Iniciar treino' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Treino feito' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Trocar / })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Usar este plano' }))

    expect(await screen.findByText('Plano em uso.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/treino')
    expect(callsTo('POST /api/workout-plans/5/activate')).toHaveLength(1)
  })

  it('the plan in use has no "Usar este plano"', async () => {
    mockApi({ 'GET /api/user': signedIn(ana), 'GET /api/workout-plans/9': ok(fullPlan({ id: 9 })) })
    renderRoute('/treino/planos/9')

    const header = (await screen.findByText(/Criado em/)).closest('div.grid') as HTMLElement
    expect(within(header.parentElement as HTMLElement).getByText('Em uso')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Usar este plano' })).not.toBeInTheDocument()
  })

  it('"Ver como usuário": no "Usar este plano"', async () => {
    mockApi({
      'GET /api/user': signedIn(
        makeUser({ impersonation: { admin_name: 'Admin', expires_at: '2026-12-21T13:00:00Z' } }),
      ),
      'GET /api/workout-plans/5': ok(fullPlan({ id: 5, is_active: false })),
    })
    renderRoute('/treino/planos/5')

    expect(await screen.findByText(/Criado em/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Usar este plano' })).not.toBeInTheDocument()
  })
})

describe('Dieta → Planos anteriores', () => {
  it('lists calories and meals of each plan', async () => {
    mockApi({
      'GET /api/user': signedIn(ana),
      'GET /api/diet-plans/history': ok([
        {
          id: 8,
          source: 'manual',
          is_active: true,
          created_at: '2026-12-15T10:00:00Z',
          days: [{ day_type: 'all', kcal: null, meals_count: 4 }],
        },
        {
          id: 7,
          source: 'generated',
          is_active: false,
          created_at: '2026-12-01T10:00:00Z',
          days: [
            { day_type: 'training', kcal: 2124, meals_count: 5 },
            { day_type: 'rest', kcal: 1786, meals_count: 5 },
          ],
        },
      ]),
    })
    renderRoute('/dieta/planos')

    const rows = await screen.findAllByRole('link', { name: /de 2026/ })
    expect(rows[0]).toHaveTextContent('Montado por você')
    expect(rows[0]).toHaveTextContent('4 refeições')
    expect(rows[1]).toHaveTextContent(
      'Dia de treino · 2.124 kcal · 5 refeições | Dia de descanso · 1.786 kcal · 5 refeições',
    )
  })

  it('an old plan is read-only and can be put back in use', async () => {
    const old = dietPlan({ id: 7, is_active: false })
    const { callsTo } = mockApi({
      'GET /api/user': signedIn(ana),
      'GET /api/diet-plans/7': ok(old),
      'POST /api/diet-plans/7/activate': ok({ ...old, is_active: true }),
      'GET /api/diet-plans/current': ok({ ...old, is_active: true }),
      'GET /api/diet-plans': ok([]),
    })
    const { user, router } = renderRoute('/dieta/planos/7')

    expect(await screen.findByText('Criado em 1 de dezembro de 2026')).toBeInTheDocument()
    expect(screen.getAllByText('Almoço').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /^Trocar / })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Usar este plano' }))

    expect(await screen.findByText('Plano em uso.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dieta')
    expect(callsTo('POST /api/diet-plans/7/activate')).toHaveLength(1)
  })
})
