import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { renderRoute } from '../../test/render'
import { fullPlan, progress, sessionDetail, sessionSummary } from '../../test/workoutFixtures'
import type { History } from './sessionsApi'

const december: History = {
  sessions: [
    sessionSummary(),
    sessionSummary({
      id: '0e5c1a52-4a1b-4c55-9d1e-000000000002',
      name: 'Treino B',
      source: 'quick_check',
      started_at: '2026-12-05T18:00:00Z',
      finished_at: '2026-12-05T18:00:00Z',
      duration_seconds: 0,
      volume_kg: 0,
      completed_sets: 0,
      exercises_count: 0,
    }),
  ],
  cardio: [{ id: 'c1', performed_on: '2026-12-06', type: 'running', minutes: 25 }],
}

async function openHistory(extra: Parameters<typeof mockApi>[0] = {}) {
  const api = mockApi({
    'GET /api/user': signedIn(makeUser()),
    'GET /api/workout-plans/current': { body: { data: fullPlan() } },
    'GET /api/workout-plans': { body: { data: [] } },
    'GET /api/workout-sessions': { body: { data: december } },
    ...extra,
  })
  const result = renderRoute('/treino')
  await result.user.click(await screen.findByRole('tab', { name: 'Histórico' }))
  return { ...result, ...api }
}

const requestedUrls = (fetchMock: { mock: { calls: unknown[][] } }) =>
  fetchMock.mock.calls
    .map(([url]) => new URL(url as string))
    .filter((u) => u.pathname === '/api/workout-sessions')

describe('Treino → Histórico → Sessões', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 7, 12))
  })

  it('marks the trained days of the month and lists sessions and cardio', async () => {
    const { fetchMock } = await openHistory()

    const calendar = await screen.findByRole('grid', { name: 'Dias treinados no mês' })
    expect(screen.getByRole('heading', { name: /dezembro de 2026/i })).toBeInTheDocument()
    expect(within(calendar).getByRole('gridcell', { name: '3 · treinou' })).toBeInTheDocument()
    expect(within(calendar).getByRole('gridcell', { name: '5 · treinou' })).toBeInTheDocument()
    expect(within(calendar).getByRole('gridcell', { name: '6 · treinou' })).toBeInTheDocument()
    expect(within(calendar).getByRole('gridcell', { name: '4' })).toBeInTheDocument()

    const list = await screen.findByRole('list', { name: 'Sessões' })
    expect(within(list).getByText(/50 min · 1.440 kg/)).toBeInTheDocument()
    expect(within(list).getByText(/check rápido/)).toBeInTheDocument()
    expect(within(list).getByText('Corrida · 25 min')).toBeInTheDocument()
    // A quick check has nothing to open.
    expect(within(list).getByRole('button', { name: /Treino B/ })).toBeDisabled()

    expect(requestedUrls(fetchMock)[0].search).toBe('?from=2026-12-01&to=2026-12-31')
    expect(screen.getByRole('button', { name: 'Próximo mês' })).toBeDisabled()
  })

  it('moves to the previous month', async () => {
    const { user, fetchMock } = await openHistory()

    await screen.findByRole('list', { name: 'Sessões' })
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }))

    expect(await screen.findByRole('heading', { name: /novembro de 2026/i })).toBeInTheDocument()
    expect(requestedUrls(fetchMock).at(-1)!.search).toBe('?from=2026-11-01&to=2026-11-30')
    expect(screen.getByRole('button', { name: 'Próximo mês' })).toBeEnabled()
  })

  it('opens a session with its sets, records and notes', async () => {
    const { user } = await openHistory({
      'GET /api/workout-sessions/0e5c1a52-4a1b-4c55-9d1e-000000000001': { body: { data: sessionDetail() } },
    })

    await user.click(await screen.findByRole('button', { name: /Treino A/ }))

    const dialog = await screen.findByRole('dialog', { name: 'Treino A' })
    expect(await within(dialog).findByText('50 min · volume 1.440 kg · 6 séries feitas')).toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { name: /Supino reto com halteres/ })).toHaveTextContent(
      'Recorde!',
    )
    expect(within(dialog).getByText('Série 1: 22 kg × 10')).toBeInTheDocument()
    expect(within(dialog).getByText('Bom treino')).toBeInTheDocument()
  })

  it('says when the month has nothing', async () => {
    await openHistory({ 'GET /api/workout-sessions': { body: { data: { sessions: [], cardio: [] } } } })
    expect(await screen.findByText('Nenhum treino registrado neste mês.')).toBeInTheDocument()
  })
})

describe('Treino → Histórico → Cargas', () => {
  const logged = [
    { id: 1, name: 'Supino reto com halteres', sessions: 2, last_at: '2026-12-03T10:00:00Z' },
    { id: 2, name: 'Flexão de braços', sessions: 1, last_at: '2026-12-01T10:00:00Z' },
  ]
  const loads = (extra: Parameters<typeof mockApi>[0] = {}) =>
    openHistory({
      'GET /api/exercise-progress': { body: { data: logged } },
      'GET /api/exercise-progress/1': { body: { data: progress() } },
      'GET /api/exercise-progress/2': {
        body: {
          data: progress({
            exercise: { id: 2, name: 'Flexão de braços', slug: 'flexao' },
            points: [],
            records: null,
          }),
        },
      },
      ...extra,
    })

  it('shows the records and the heaviest load per session, also as a table', async () => {
    const { user } = await loads()
    await user.click(screen.getByLabelText('Cargas'))

    expect(
      await screen.findByRole('img', { name: 'Gráfico da maior carga em 2 treinos' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Supino reto com halteres: maior carga por treino (kg)')).toBeInTheDocument()
    expect(screen.getAllByText('22 kg × 10')).toHaveLength(2) // max load and best set cards

    // Tap a point: tooltip with both marks.
    await user.click(screen.getByRole('button', { name: /^20 de nov\.?: 18 kg$/ }))
    const tip = screen.getByRole('status')
    expect(tip).toHaveTextContent('Maior carga: 18 kg × 12')
    expect(tip).toHaveTextContent('Melhor série: 18 kg × 12')

    await user.click(screen.getByRole('button', { name: 'Ver em tabela' }))
    const table = screen.getByRole('table', { name: 'Gráfico da maior carga em 2 treinos' })
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(within(table).getAllByText('22 kg × 10')).toHaveLength(2)
    expect(screen.queryByRole('img', { name: /Gráfico/ })).not.toBeInTheDocument()
  })

  it('switches exercise, and says when it has no loads', async () => {
    const { user } = await loads()
    await user.click(screen.getByLabelText('Cargas'))

    await user.selectOptions(await screen.findByLabelText('Exercício'), 'Flexão de braços')
    expect(
      await screen.findByText('Sem cargas registradas para este exercício (só peso do corpo).'),
    ).toBeInTheDocument()
  })

  it('invites to log a workout when there is nothing yet', async () => {
    const { user } = await openHistory({ 'GET /api/exercise-progress': { body: { data: [] } } })
    await user.click(screen.getByLabelText('Cargas'))
    expect(await screen.findByText(/Registre um treino completo/)).toBeInTheDocument()
  })
})
