import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { filledQuestionnaire } from '../../test/questionnaireFixtures'
import { renderRoute } from '../../test/render'
import { isSnoozed, snooze, SNOOZE_DAYS, type ReassessmentStatus } from './reassessment'

const ana = makeUser()
const TODAY = new Date(2026, 11, 21, 9)
const due: ReassessmentStatus = {
  due: true,
  reasons: ['time', 'weight'],
  plan_date: '2026-11-16',
  weight_change_kg: -3.4,
}

function setup(status: ReassessmentStatus, user = ana) {
  mockApi({
    'GET /api/user': signedIn(user),
    'GET /api/questionnaire': {
      body: { data: filledQuestionnaire({ completed_at: '2026-11-16T13:00:00Z' }), health_consent: true },
    },
    'GET /api/reassessment': { body: { data: status } },
  })
  return renderRoute('/hoje')
}

describe('Hoje → reavaliação sugerida', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TODAY)
  })

  it('says why and offers to update the answers or redo the questionnaire', async () => {
    setup(due)

    const notice = await screen.findByRole('region', { name: 'Hora de reavaliar' })
    expect(within(notice).getByText('Já faz 5 semanas desde o seu último plano.')).toBeInTheDocument()
    expect(within(notice).getByText('Seu peso caiu 3,4 kg desde o último plano.')).toBeInTheDocument()
    expect(within(notice).getByRole('link', { name: 'Atualizar meus dados' })).toHaveAttribute(
      'href',
      '/perfil/meus-dados',
    )
    expect(within(notice).getByRole('link', { name: 'Refazer o questionário' })).toHaveAttribute(
      'href',
      '/questionario',
    )
  })

  it("shows the weight in the person's unit", async () => {
    setup(
      { ...due, reasons: ['weight'], weight_change_kg: 3.2 },
      makeUser({ preferences: { ...ana.preferences, weight_unit: 'lb' } }),
    )

    const notice = await screen.findByRole('region', { name: 'Hora de reavaliar' })
    expect(within(notice).getByText('Seu peso subiu 7,1 lb desde o último plano.')).toBeInTheDocument()
    expect(within(notice).queryByText(/semanas desde/)).not.toBeInTheDocument()
  })

  it('"Agora não" hides it for 7 days on this device', async () => {
    const { user } = setup(due)

    await user.click(await screen.findByRole('button', { name: 'Agora não' }))

    expect(screen.queryByRole('region', { name: 'Hora de reavaliar' })).not.toBeInTheDocument()
    expect(isSnoozed(ana.id)).toBe(true)
    expect(isSnoozed(ana.id, Date.now() + SNOOZE_DAYS * 86_400_000 + 1)).toBe(false)
  })

  it('stays hidden while put off', async () => {
    snooze(ana.id)
    setup(due)

    expect(await screen.findByRole('heading', { name: /Bom dia/ })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Hora de reavaliar' })).not.toBeInTheDocument()
  })

  it('does not show when not due', async () => {
    setup({ due: false, reasons: [], plan_date: '2026-12-10', weight_change_kg: 0.5 })

    expect(await screen.findByRole('heading', { name: /Bom dia/ })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Hora de reavaliar' })).not.toBeInTheDocument()
  })

  it('"Ver como usuário": the notice without actions', async () => {
    setup(due, makeUser({ impersonation: { admin_name: 'Admin', expires_at: '2026-12-21T13:00:00Z' } }))

    const notice = await screen.findByRole('region', { name: 'Hora de reavaliar' })
    expect(within(notice).queryByRole('button')).not.toBeInTheDocument()
    expect(within(notice).queryByRole('link')).not.toBeInTheDocument()
  })
})
