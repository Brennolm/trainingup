import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { enqueue, planCache } from '../../features/workout/offline'
import { idbGet } from '../../lib/idb'
import { makeUser, mockApi, signedIn, signedOut } from '../../test/mockApi'
import { renderRoute } from '../../test/render'
import { fullPlan } from '../../test/workoutFixtures'

describe('ProfilePage', () => {
  it('shows personal data with the e-mail read-only', async () => {
    mockApi({ 'GET /api/user': signedIn(makeUser()) })
    renderRoute('/perfil')
    await screen.findByRole('heading', { name: 'Perfil' })

    expect(screen.getByLabelText('Nome')).toHaveValue('Ana Souza')
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Data de nascimento')).toHaveValue('1995-03-10')
  })

  it('saves name changes', async () => {
    const { callsTo } = mockApi({
      'GET /api/user': signedIn(makeUser()),
      'PATCH /api/profile': (body) => ({ body: { data: makeUser({ name: String(body?.name) }) } }),
    })
    const { user } = renderRoute('/perfil')
    await screen.findByRole('heading', { name: 'Perfil' })

    await user.clear(screen.getByLabelText('Nome'))
    await user.type(screen.getByLabelText('Nome'), 'Ana Lima')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText('Dados salvos.')).toBeInTheDocument()
    expect(callsTo('PATCH /api/profile')[0].body).toEqual({ name: 'Ana Lima', birth_date: '1995-03-10' })
  })

  it('saves unit preferences to the account', async () => {
    const { callsTo } = mockApi({
      'GET /api/user': signedIn(makeUser()),
      'PATCH /api/profile/preferences': (body) => ({
        body: { data: makeUser({ preferences: { ...makeUser().preferences, ...body } }) },
      }),
    })
    const { user } = renderRoute('/perfil')
    await screen.findByRole('heading', { name: 'Perfil' })

    await user.click(screen.getByRole('radio', { name: 'Libras (lb)' }))

    await waitFor(() => expect(callsTo('PATCH /api/profile/preferences')).toHaveLength(1))
    expect(callsTo('PATCH /api/profile/preferences')[0].body).toEqual({ weight_unit: 'lb' })
    expect(screen.getByRole('radio', { name: 'Libras (lb)' })).toBeChecked()
  })

  it('applies the account theme on sign-in and saves theme changes', async () => {
    const { callsTo } = mockApi({
      'GET /api/user': signedIn(makeUser({ preferences: { ...makeUser().preferences, theme: 'light' } })),
      'PATCH /api/profile/preferences': (body) => ({
        body: { data: makeUser({ preferences: { ...makeUser().preferences, ...body } }) },
      }),
    })
    const { user } = renderRoute('/perfil')
    await screen.findByRole('heading', { name: 'Perfil' })

    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'))
    expect(callsTo('PATCH /api/profile/preferences')).toHaveLength(0)

    await user.click(screen.getByRole('radio', { name: 'Escuro' }))

    await waitFor(() => expect(callsTo('PATCH /api/profile/preferences')).toHaveLength(1))
    expect(callsTo('PATCH /api/profile/preferences')[0].body).toEqual({ theme: 'dark' })
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('signs out and returns to the landing page', async () => {
    let signedInNow = true
    const { callsTo } = mockApi({
      'GET /api/user': () => (signedInNow ? signedIn(makeUser()) : signedOut) as never,
      'POST /api/auth/logout': () => {
        signedInNow = false
        return { body: { message: 'Você saiu da sua conta.' } }
      },
    })
    const { user, router } = renderRoute('/perfil')
    await screen.findByRole('heading', { name: 'Perfil' })

    await user.click(screen.getByRole('button', { name: 'Sair da conta' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(callsTo('POST /api/auth/logout')).toHaveLength(1)

    // Signed out for real: the sign-in page is reachable again (no redirect back to the app).
    await router.navigate('/entrar')
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument()
  })

  it('sends workouts still on the device before signing out, then erases the device copy', async () => {
    const ana = makeUser()
    // A quick check made offline, and the plan copy.
    mockApi({ 'PUT /api/workout-sessions/*': { network: true } })
    await enqueue(ana.id, {
      kind: 'session',
      id: 's-offline',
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
    await planCache.save(ana.id, fullPlan())

    const { calls } = mockApi({
      'GET /api/user': signedIn(ana),
      'PUT /api/workout-sessions/*': { body: { data: {} } },
      'POST /api/auth/logout': { body: { message: 'ok' } },
    })
    const { user, router } = renderRoute('/perfil')
    await screen.findByRole('heading', { name: 'Perfil' })
    await user.click(screen.getByRole('button', { name: 'Sair da conta' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    const order = calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`)
    expect(order.indexOf('PUT /api/workout-sessions/s-offline')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('PUT /api/workout-sessions/s-offline')).toBeLessThan(
      order.indexOf('POST /api/auth/logout'),
    )
    expect(await planCache.load(ana.id)).toBeUndefined()
    expect(await idbGet(`outbox:${ana.id}`)).toBeUndefined()
  })
})
