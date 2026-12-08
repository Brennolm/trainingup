import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BodyMeasurements } from '../../features/progress/bodyApi'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { renderRoute } from '../../test/render'

const ok = (data: unknown) => ({ body: { data } })

const TYPES: BodyMeasurements['types'] = [
  { id: 1, name: 'Cintura', is_active: true },
  { id: 2, name: 'Pescoço', is_active: false },
  { id: 3, name: 'Braço', is_active: true },
]

function openProgress(extra: Parameters<typeof mockApi>[0] = {}, user = makeUser()) {
  const api = mockApi({
    'GET /api/user': signedIn(user),
    'GET /api/body-weights': ok([]),
    'GET /api/body-measurements': ok({ types: TYPES, entries: [] }),
    'PUT /api/body-weights/*': (body) => ok({ date: '2026-12-08', weight_kg: body?.weight_kg }),
    'DELETE /api/body-weights/*': { body: {} },
    'PUT /api/body-measurements/*': ok({ date: '2026-12-08', values: {} }),
    'GET /api/exercise-progress': ok([]),
    ...extra,
  })
  return { ...renderRoute('/progresso'), ...api }
}

describe('Progresso → Peso', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 8, 12))
  })

  it('starts empty and logs today’s weight in kg', async () => {
    // Like the API: what was saved comes back on the next read.
    const saved: unknown[] = []
    const { user, callsTo } = openProgress({
      'GET /api/body-weights': () => ok(saved),
      'PUT /api/body-weights/*': (body) => {
        saved.push({ date: '2026-12-08', weight_kg: body?.weight_kg })
        return ok(saved[0])
      },
    })

    expect(await screen.findByText(/Lance seu peso para acompanhar a evolução/)).toBeInTheDocument()
    expect(screen.getByLabelText('Data')).toHaveValue('2026-12-08')
    await user.type(screen.getByRole('textbox', { name: 'Peso' }), '80,5')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText('Peso salvo: 80,5 kg.')).toBeInTheDocument()
    expect(callsTo('PUT /api/body-weights/2026-12-08')[0].body).toEqual({ weight_kg: 80.5 })
    const list = await screen.findByRole('list', { name: 'Pesos lançados' })
    expect(within(list).getByText('80,5 kg')).toBeInTheDocument()
  })

  it('shows the current weight, the 7-day average, the total change and the chart', async () => {
    openProgress({
      'GET /api/body-weights': ok([
        { date: '2026-12-01', weight_kg: 82 },
        { date: '2026-12-05', weight_kg: 81 },
        { date: '2026-12-08', weight_kg: 80 },
      ]),
    })

    const current = (await screen.findByText('Atual')).parentElement!
    expect(within(current).getByText('80 kg')).toBeInTheDocument()
    // 7 days up to Dec 8: Dec 2–8 → 81 and 80.
    const average = screen.getAllByText('Média de 7 dias')[0].parentElement!
    expect(within(average).getByText('80,5 kg')).toBeInTheDocument()
    const change = screen.getByText('Variação total').parentElement!
    expect(within(change).getByText('−2 kg')).toBeInTheDocument()
    expect(within(change).getByText('desde 1 de dez. de 2026')).toBeInTheDocument()
    expect(
      screen.getByRole('img', { name: 'Gráfico do peso: 3 lançamentos e a média de 7 dias' }),
    ).toBeInTheDocument()
  })

  it('works in lb: converts what is typed and refuses values out of range', async () => {
    const { user, callsTo } = openProgress(
      {},
      makeUser({ preferences: { theme: 'dark', weight_unit: 'lb', length_unit: 'cm', locale: 'pt_BR' } }),
    )

    const field = await screen.findByRole('textbox', { name: 'Peso' })
    await user.type(field, '40')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Informe um peso entre 67 e 661 lb.')).toBeInTheDocument()

    await user.clear(field)
    await user.type(field, '176,4')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(callsTo('PUT /api/body-weights/2026-12-08')).toHaveLength(1))
    expect(callsTo('PUT /api/body-weights/2026-12-08')[0].body).toEqual({ weight_kg: 80.01 })
  })

  it('logs offline: shows the weight at once and waits to send it', async () => {
    const { user } = openProgress({ 'PUT /api/body-weights/*': { network: true } })

    await user.type(await screen.findByRole('textbox', { name: 'Peso' }), '79,9')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    const list = await screen.findByRole('list', { name: 'Pesos lançados' })
    expect(within(list).getByText('79,9 kg')).toBeInTheDocument()
    expect(screen.getByText('1 registro aguardando internet para ser enviado.')).toBeInTheDocument()
  })

  it('edits and removes a weight', async () => {
    let weights = [
      { date: '2026-12-01', weight_kg: 82 },
      { date: '2026-12-05', weight_kg: 81 },
    ]
    const { user, callsTo } = openProgress({
      'GET /api/body-weights': () => ok(weights),
      'DELETE /api/body-weights/*': () => {
        weights = weights.filter((w) => w.date !== '2026-12-01')
        return { body: {} }
      },
    })

    await user.click(await screen.findByRole('button', { name: /Editar o lançamento de .*5 de dez/ }))
    expect(screen.getByLabelText('Data')).toHaveValue('2026-12-05')
    expect(screen.getByRole('textbox', { name: 'Peso' })).toHaveValue('81')
    expect(screen.getByText('Já há 81 kg nesta data: salvar substitui.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Excluir o lançamento de .*1 de dez/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Excluir este peso?' })
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }))

    await waitFor(() => expect(callsTo('DELETE /api/body-weights/2026-12-01')).toHaveLength(1))
    const list = screen.getByRole('list', { name: 'Pesos lançados' })
    expect(within(list).queryByText('82 kg')).not.toBeInTheDocument()
  })

  it('is read-only while an admin views the account', async () => {
    openProgress(
      { 'GET /api/body-weights': ok([{ date: '2026-12-05', weight_kg: 81 }]) },
      makeUser({ impersonation: { admin_name: 'Admin', expires_at: '2026-12-08T13:00:00Z' } }),
    )

    expect(await screen.findByRole('list', { name: 'Pesos lançados' })).toBeInTheDocument()
    expect(screen.queryByText('Lançar peso')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Excluir o lançamento/ })).not.toBeInTheDocument()
  })
})

describe('Progresso → Medidas', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 8, 12))
  })

  it('logs only the measurements filled in, in inches for ft/in', async () => {
    const { user, callsTo } = openProgress(
      {},
      makeUser({ preferences: { theme: 'dark', weight_unit: 'kg', length_unit: 'ft_in', locale: 'pt_BR' } }),
    )
    await user.click(await screen.findByRole('tab', { name: 'Medidas' }))

    // Inactive measurements are not offered.
    expect(await screen.findByLabelText('Cintura')).toBeInTheDocument()
    expect(screen.queryByLabelText('Pescoço')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Preencha pelo menos uma medida.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Cintura'), '33')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(callsTo('PUT /api/body-measurements/2026-12-08')).toHaveLength(1))
    expect(callsTo('PUT /api/body-measurements/2026-12-08')[0].body).toEqual({ values: { '1': 83.8 } })
    expect(await screen.findByText('Medidas salvas.')).toBeInTheDocument()
  })

  it('shows the chart per measurement and edits a day, removing a cleared value', async () => {
    const { user, callsTo } = openProgress({
      'GET /api/body-measurements': ok({
        types: TYPES,
        entries: [
          { date: '2026-11-01', values: { '1': 86, '2': 38 } },
          { date: '2026-12-01', values: { '1': 84, '3': 35 } },
        ],
      }),
    })
    await user.click(await screen.findByRole('tab', { name: 'Medidas' }))

    expect(await screen.findByRole('img', { name: 'Gráfico de Cintura: 2 lançamentos' })).toBeInTheDocument()
    const change = screen.getByText('Variação total').parentElement!
    expect(within(change).getByText('−2 cm')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Medida'), 'Pescoço')
    expect(screen.getByRole('img', { name: 'Gráfico de Pescoço: 1 lançamento' })).toBeInTheDocument()

    const list = screen.getByRole('list', { name: 'Medidas lançadas' })
    expect(within(list).getByText('Cintura 84 cm · Braço 35 cm')).toBeInTheDocument()

    await user.click(within(list).getByRole('button', { name: /Editar o lançamento de .*1 de dez/ }))
    expect(screen.getByLabelText('Cintura')).toHaveValue('84')
    await user.clear(screen.getByLabelText('Braço'))
    await user.clear(screen.getByLabelText('Cintura'))
    await user.type(screen.getByLabelText('Cintura'), '83,5')
    await user.click(screen.getByRole('button', { name: 'Atualizar' }))

    await waitFor(() => expect(callsTo('PUT /api/body-measurements/2026-12-01')).toHaveLength(1))
    expect(callsTo('PUT /api/body-measurements/2026-12-01')[0].body).toEqual({
      values: { '1': 83.5, '3': null },
    })
  })
})

describe('Progresso → Cargas', () => {
  it('shows the load progress of the workout history', async () => {
    const { user } = openProgress()
    await user.click(await screen.findByRole('tab', { name: 'Cargas' }))
    expect(await screen.findByText(/registre um treino/i)).toBeInTheDocument()
  })
})
