import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { draftStore, outboxItems } from '../../features/workout/offline'
import type { SessionPayload } from '../../features/workout/sessionsApi'
import { makeUser, mockApi, signedIn, type ApiCall } from '../../test/mockApi'
import { renderRoute } from '../../test/render'
import { fullPlan, trainingDay } from '../../test/workoutFixtures'

const ana = makeUser()
const twoDays = fullPlan({ days: [trainingDay(), trainingDay({ id: 12, name: 'Treino B', weekday: 'wed' })] })

function setup(path = '/treino/sessao?dia=11', extra: Parameters<typeof mockApi>[0] = {}) {
  const api = mockApi({
    'GET /api/user': signedIn(ana),
    'GET /api/workout-plans/current': { body: { data: twoDays } },
    'GET /api/workout-plans': { body: { data: [] } },
    'PUT /api/workout-sessions/*': { body: { data: {} } },
    ...extra,
  })
  return { ...renderRoute(path), ...api }
}

const sessionPuts = (calls: ApiCall[]) =>
  calls.filter((c) => c.method === 'PUT' && c.path.startsWith('/api/workout-sessions/'))
/** Finishes; the bench press comes prefilled, so the "count as done?" question shows first. */
async function finishAnswering(
  user: ReturnType<typeof setup>['user'],
  answer: 'Contar como feitas' | 'Não, finalizar assim',
) {
  await user.click(screen.getAllByRole('button', { name: 'Finalizar' })[0])
  const dialog = await screen.findByRole('dialog', { name: 'Contar como feitas?' })
  await user.click(within(dialog).getByRole('button', { name: answer }))
}
const setRow = (n: number) => ({
  load: screen.getByLabelText(`Série ${n} · Carga (kg)`),
  reps: screen.getByLabelText(`Série ${n} · Reps`),
})

describe('Treino → Sessão ativa', () => {
  it('prefills every set with "última vez" and suggests more load after hitting the top of the range', async () => {
    const { user } = setup()

    expect(await screen.findByRole('heading', { name: 'Supino reto com halteres' })).toBeInTheDocument()
    expect(screen.getByText('Exercício 1 de 2')).toBeInTheDocument()
    expect(screen.getByText('20 kg × 12 · 20 kg × 12 · 20 kg × 12')).toBeInTheDocument()
    expect(screen.getByText(/tente subir a carga hoje/)).toBeInTheDocument()
    expect(setRow(1).load).toHaveValue('20')
    expect(setRow(3).reps).toHaveValue('12')

    // Never done before: no load, bottom of the range.
    await user.click(screen.getByRole('button', { name: 'Próximo' }))
    expect(screen.getByRole('heading', { name: 'Agachamento livre com barra' })).toBeInTheDocument()
    expect(screen.getByText('Primeira vez com este exercício.')).toBeInTheDocument()
    expect(setRow(1).load).toHaveValue('')
    expect(setRow(2).reps).toHaveValue('6')
    expect(screen.queryByLabelText('Série 3 · Reps')).not.toBeInTheDocument()
  })

  it('shows the safety note of the exercise', async () => {
    const day = trainingDay()
    day.exercises[0] = {
      ...day.exercises[0],
      exercise: { ...day.exercises[0].exercise, caution: 'Use uma mesa firme.' },
    }
    setup('/treino/sessao?dia=11', {
      'GET /api/workout-plans/current': { body: { data: fullPlan({ days: [day] }) } },
    })

    expect(await screen.findByText('Use uma mesa firme.')).toBeInTheDocument()
  })

  it('checking a set starts the rest timer, which can be extended or skipped', async () => {
    const { user } = setup()

    await user.click(await screen.findByRole('button', { name: 'Marcar a série 1 como feita' }))

    const timer = screen.getByRole('timer', { name: 'Descanso' })
    expect(timer).toHaveTextContent('1:30')
    await user.click(within(timer).getByRole('button', { name: '+15 s' }))
    expect(timer).toHaveTextContent('1:45')
    await user.click(within(timer).getByRole('button', { name: 'Pular' }))
    expect(screen.queryByRole('timer')).not.toBeInTheDocument()

    expect(screen.getByRole('button', { name: 'Desmarcar a série 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('finishes with the summary: duration, volume, sets and personal records', async () => {
    const { user, calls } = setup()

    await screen.findByRole('heading', { name: 'Supino reto com halteres' })
    await user.clear(setRow(1).load)
    await user.type(setRow(1).load, '22,5')
    await user.click(screen.getByRole('button', { name: 'Marcar a série 1 como feita' }))
    expect(screen.getByText('Recorde!')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Marcar a série 2 como feita' }))
    await user.click(screen.getByRole('button', { name: 'Adicionar série' }))
    expect(setRow(4).load).toHaveValue('20')

    await user.click(screen.getByRole('button', { name: 'Exercício 2: Agachamento livre com barra' }))
    await user.click(screen.getByRole('button', { name: 'Marcar a série 1 como feita' }))
    await user.click(screen.getByRole('button', { name: 'Adicionar cardio' }))
    await user.clear(screen.getByLabelText('Duração'))
    await user.type(screen.getByLabelText('Duração'), '15')
    await user.type(screen.getByLabelText('Observação'), 'Ombro ok')
    await user.click(screen.getAllByRole('button', { name: 'Finalizar' })[0])
    // Sets 3 and 4 of the bench press have a load but no ✓.
    expect(
      await screen.findByText(/2 séries têm carga e repetições preenchidas, mas não foram marcadas/),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Não, finalizar assim' }))

    expect(await screen.findByRole('heading', { name: 'Treino concluído!' })).toBeInTheDocument()
    expect(screen.getByText('510 kg')).toBeInTheDocument() // 22,5×12 + 20×12 + bodyweight squat
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('1 recorde pessoal')).toBeInTheDocument()
    expect(screen.getByText(/22,5 kg × 12/)).toBeInTheDocument()
    expect(screen.queryByText(/o treino ficou salvo no aparelho/)).not.toBeInTheDocument()

    const [put] = sessionPuts(calls)
    const body = put.body as SessionPayload
    expect(body).toMatchObject({
      source: 'full',
      workout_plan_day_id: 11,
      name: 'Treino A',
      notes: 'Ombro ok',
      cardio: { type: 'walking', minutes: 15 },
    })
    expect(body.exercises[0]).toEqual({
      exercise_id: 1,
      sets: [
        { load_kg: 22.5, reps: 12, completed: true },
        { load_kg: 20, reps: 12, completed: true },
        { load_kg: 20, reps: 12, completed: false },
        { load_kg: 20, reps: 12, completed: false },
      ],
    })
    expect(body.exercises[1].sets[0]).toEqual({ load_kg: null, reps: 6, completed: true })
    expect(await draftStore.load(ana.id)).toBeUndefined()
  })

  it('counts sets filled in without ✓ as done when the person says so', async () => {
    const { user, calls } = setup()

    await screen.findByRole('heading', { name: 'Supino reto com halteres' })
    await user.click(screen.getByRole('button', { name: 'Marcar a série 1 como feita' }))
    await finishAnswering(user, 'Contar como feitas')

    expect(await screen.findByRole('heading', { name: 'Treino concluído!' })).toBeInTheDocument()
    expect(screen.getByText('720 kg')).toBeInTheDocument() // 3 × 20 kg × 12
    const body = sessionPuts(calls)[0].body as SessionPayload
    expect(body.exercises[0].sets.map((set) => set.completed)).toEqual([true, true, true])
    // The squat has no load (body weight, never logged): not asked about, stays unchecked.
    expect(body.exercises[1].sets.map((set) => set.completed)).toEqual([false, false])
  })

  it('does not ask when every filled set is checked', async () => {
    const { user } = setup()

    await screen.findByRole('heading', { name: 'Supino reto com halteres' })
    for (const n of [1, 2, 3])
      await user.click(screen.getByRole('button', { name: `Marcar a série ${n} como feita` }))
    await user.click(screen.getAllByRole('button', { name: 'Finalizar' })[0])

    expect(await screen.findByRole('heading', { name: 'Treino concluído!' })).toBeInTheDocument()
    expect(screen.queryByText('Contar como feitas?')).not.toBeInTheDocument()
  })

  it('asks before finishing with no set checked', async () => {
    const { user, calls } = setup()

    await screen.findByRole('heading', { name: 'Supino reto com halteres' })
    await finishAnswering(user, 'Não, finalizar assim')
    const dialog = await screen.findByRole('dialog', { name: 'Nenhuma série marcada' })
    await user.click(within(dialog).getByRole('button', { name: 'Voltar ao treino' }))
    expect(sessionPuts(calls)).toHaveLength(0)

    await finishAnswering(user, 'Não, finalizar assim')
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Nenhuma série marcada' })).getByRole('button', {
        name: 'Finalizar',
      }),
    )
    expect(await screen.findByRole('heading', { name: 'Treino concluído!' })).toBeInTheDocument()
    expect(sessionPuts(calls)).toHaveLength(1)
  })

  it('offline, the finished session waits on the device', async () => {
    const { user } = setup('/treino/sessao?dia=11', { 'PUT /api/workout-sessions/*': { network: true } })

    await user.click(await screen.findByRole('button', { name: 'Marcar a série 1 como feita' }))
    await finishAnswering(user, 'Não, finalizar assim')

    expect(await screen.findByText(/o treino ficou salvo no aparelho/)).toBeInTheDocument()
    const queued = await outboxItems(ana.id)
    expect(queued).toHaveLength(1)
    expect(queued[0]).toMatchObject({ kind: 'session', payload: { source: 'full', name: 'Treino A' } })
  })

  it('keeps the session in progress on the device and resumes it', async () => {
    const first = setup()
    await first.user.clear(await screen.findByLabelText('Série 1 · Reps'))
    await first.user.type(screen.getByLabelText('Série 1 · Reps'), '9')
    await first.user.click(screen.getByRole('button', { name: 'Marcar a série 1 como feita' }))
    await waitFor(async () => expect((await draftStore.load(ana.id))?.exercises[0].sets[0].done).toBe(true))
    first.unmount()

    // Back from Today's link (no day chosen): the same session.
    setup('/treino/sessao')
    expect(await screen.findByLabelText('Série 1 · Reps')).toHaveValue('9')
    expect(screen.getByRole('button', { name: 'Desmarcar a série 1' })).toBeInTheDocument()
  })

  it('asks what to do when another workout is in progress', async () => {
    const first = setup()
    await first.user.click(await screen.findByRole('button', { name: 'Marcar a série 1 como feita' }))
    await waitFor(async () => expect(await draftStore.load(ana.id)).toBeDefined())
    first.unmount()

    const { user } = setup('/treino/sessao?dia=12')
    expect(await screen.findByText('Você tem o treino Treino A em andamento.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Descartar e começar Treino B' }))

    expect(await screen.findByText('Treino B')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Marcar a série 1 como feita' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('leaving lets the person continue later or discard the session', async () => {
    const { user, router } = setup()

    await user.click(await screen.findByRole('button', { name: 'Marcar a série 1 como feita' }))
    await user.click(screen.getByRole('button', { name: 'Sair do treino' }))
    const dialog = await screen.findByRole('dialog', { name: 'Sair do treino?' })
    await user.click(within(dialog).getByRole('button', { name: 'Descartar treino' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/treino'))
    expect(await draftStore.load(ana.id)).toBeUndefined()
  })

  it('goes back to Treino when there is nothing to resume', async () => {
    const { router } = setup('/treino/sessao')
    await waitFor(() => expect(router.state.location.pathname).toBe('/treino'))
  })
})
