import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { TemplateSlot, WorkoutTemplate } from '../../features/admin/adminApi'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { renderRoute } from '../../test/render'

// Shown in the local time zone (São Paulo on our machines, UTC in CI).
const savedAt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
  new Date('2026-11-23T12:00:00Z'),
)

const admin = makeUser({ id: 9, name: 'Brenno Leite', role: 'admin' })

const slots: TemplateSlot[] = [
  { pattern: 'squat', muscle: null },
  { pattern: 'horizontal_push', muscle: 'chest' },
  { pattern: 'vertical_pull', muscle: 'back' },
  { pattern: 'isolation', muscle: 'biceps' },
]

const template = (frequency: number, goal: WorkoutTemplate['goal'], version = 1): WorkoutTemplate => ({
  frequency,
  goal,
  version,
  days: Array.from({ length: frequency }, (_, i) => ({ name: `Dia ${i + 1}`, slots })),
  author: version > 1 ? 'Brenno Leite' : null,
  created_at: '2026-11-23T12:00:00Z',
})

function setup(save?: (body: Record<string, unknown> | undefined) => { status?: number; body?: unknown }) {
  return mockApi({
    'GET /api/user': signedIn(admin),
    'GET /api/admin/workout-templates': {
      body: { data: [template(2, 'maintain'), template(3, 'maintain'), template(3, 'gain_muscle', 2)] },
    },
    'GET /api/admin/workout-templates/3/maintain/versions': { body: { data: [template(3, 'maintain')] } },
    'GET /api/admin/workout-templates/3/gain_muscle/versions': {
      body: { data: [template(3, 'gain_muscle', 2), template(3, 'gain_muscle')] },
    },
    'GET /api/admin/workout-templates/2/maintain/versions': { body: { data: [template(2, 'maintain')] } },
    'PUT /api/admin/workout-templates/3/maintain': save ?? {
      body: { data: template(3, 'maintain', 2), message: 'Versão 2 salva.' },
    },
  })
}

const day = (name: string) => screen.getByRole('list', { name: `Vagas de ${name}` })

describe('Admin → Moldes de treino', () => {
  it('is in the admin menu and opens on 3× · manter', async () => {
    setup()
    const { user, router } = renderRoute('/admin')

    await user.click((await screen.findAllByRole('link', { name: 'Moldes' }))[0])
    expect(router.state.location.pathname).toBe('/admin/moldes-de-treino')
    expect(await screen.findByRole('heading', { name: 'Versão 1' })).toBeInTheDocument()
    expect(await screen.findAllByText(`Molde inicial, criado em ${savedAt}`)).toHaveLength(2) // header + history
    expect(screen.getAllByLabelText(/Nome do dia/)).toHaveLength(3)
    expect(within(day('Dia 1')).getAllByRole('listitem')).toHaveLength(4)
  })

  it('switches between frequencies and goals and shows the history', async () => {
    setup()
    const { user } = renderRoute('/admin/moldes-de-treino')

    await screen.findByRole('heading', { name: 'Versão 1' })
    await user.click(screen.getByRole('radio', { name: 'Ganhar massa' }))
    expect(await screen.findByRole('heading', { name: 'Versão 2' })).toBeInTheDocument()
    const history = await screen.findByRole('list', { name: 'Histórico de versões' })
    expect(
      within(history)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([`Versão 2Salva em ${savedAt} por Brenno Leite`, `Versão 1Molde inicial, criado em ${savedAt}`])

    await user.click(screen.getByRole('radio', { name: '2×' }))
    await user.click(screen.getByRole('radio', { name: 'Manter o peso' }))
    expect(await screen.findAllByLabelText(/Nome do dia/)).toHaveLength(2)
  })

  it('edits slots and saves a new version', async () => {
    const { callsTo } = setup()
    const { user } = renderRoute('/admin/moldes-de-treino')

    await screen.findByRole('heading', { name: 'Versão 1' })
    const save = screen.getByRole('button', { name: 'Salvar nova versão' })
    expect(save).toBeDisabled()

    const first = day('Dia 1')
    // Move "Empurrar horizontal" up, add a slot, drop the biceps one and rename the day.
    await user.click(within(first).getByRole('button', { name: 'Subir vaga 2' }))
    expect(within(first).getAllByLabelText('Padrão de movimento')[0]).toHaveValue('horizontal_push')
    expect(within(first).getByRole('button', { name: 'Remover vaga 4' })).toBeDisabled() // at least 4 slots
    const card = first.closest('form > div') as HTMLElement
    await user.click(within(card).getByRole('button', { name: 'Adicionar vaga' }))
    await user.click(within(first).getByRole('button', { name: 'Remover vaga 4' }))
    await user.clear(screen.getAllByLabelText(/Nome do dia/)[0])
    await user.type(screen.getAllByLabelText(/Nome do dia/)[0], 'Peito e costas')

    await user.click(save)
    expect(await screen.findByText('Versão 2 salva.')).toBeInTheDocument()
    const sent = callsTo('PUT /api/admin/workout-templates/3/maintain')[0].body as {
      days: WorkoutTemplate['days']
    }
    expect(sent.days).toHaveLength(3)
    expect(sent.days[0]).toEqual({
      name: 'Peito e costas',
      slots: [
        { pattern: 'horizontal_push', muscle: 'chest' },
        { pattern: 'squat', muscle: null },
        { pattern: 'vertical_pull', muscle: 'back' },
        { pattern: 'core', muscle: null },
      ],
    })
    expect(sent.days[1]).toEqual({ name: 'Dia 2', slots })
  })

  it('asks for the muscle of isolation slots and a day name before saving', async () => {
    const { callsTo } = setup()
    const { user } = renderRoute('/admin/moldes-de-treino')

    await screen.findByRole('heading', { name: 'Versão 1' })
    const first = day('Dia 1')
    await user.selectOptions(within(first).getAllByLabelText('Padrão de movimento')[0], 'Isolado')
    expect(within(first).getAllByLabelText('Grupo muscular')[0]).toHaveDisplayValue('Escolha o grupo')
    await user.clear(screen.getAllByLabelText(/Nome do dia/)[1])

    await user.click(screen.getByRole('button', { name: 'Salvar nova versão' }))
    expect(screen.getByText('Corrija os campos destacados.')).toBeInTheDocument()
    expect(screen.getByText('Escolha o grupo muscular da vaga de isolado.')).toBeInTheDocument()
    expect(screen.getByText('Dê um nome ao dia.')).toBeInTheDocument()
    expect(callsTo('PUT /api/admin/workout-templates/3/maintain')).toHaveLength(0)

    // Discarding brings the saved version back.
    await user.click(screen.getByRole('button', { name: 'Descartar alterações' }))
    expect(screen.getAllByLabelText(/Nome do dia/)[1]).toHaveValue('Dia 2')
    expect(screen.getByRole('button', { name: 'Salvar nova versão' })).toBeDisabled()
  })

  it('shows the API error when saving fails', async () => {
    setup(() => ({ status: 422, body: { message: 'O molde de 3 treinos por semana precisa ter 3 dias.' } }))
    const { user } = renderRoute('/admin/moldes-de-treino')

    await screen.findByRole('heading', { name: 'Versão 1' })
    await user.clear(screen.getAllByLabelText(/Nome do dia/)[0])
    await user.type(screen.getAllByLabelText(/Nome do dia/)[0], 'Novo nome')
    await user.click(screen.getByRole('button', { name: 'Salvar nova versão' }))
    expect(await screen.findByText('O molde de 3 treinos por semana precisa ter 3 dias.')).toBeInTheDocument()
  })
})
