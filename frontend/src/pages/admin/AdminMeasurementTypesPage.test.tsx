import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { MeasurementType } from '../../features/progress/bodyApi'
import { makeUser, mockApi, signedIn } from '../../test/mockApi'
import { renderRoute } from '../../test/render'

const admin = makeUser({ id: 9, name: 'Brenno Leite', role: 'admin' })
const LIST: MeasurementType[] = [
  { id: 1, name: 'Cintura', is_active: true },
  { id: 2, name: 'Pescoço', is_active: false },
  { id: 3, name: 'Braço', is_active: true },
]

function open(extra: Parameters<typeof mockApi>[0] = {}) {
  const api = mockApi({
    'GET /api/user': signedIn(admin),
    'GET /api/admin/measurement-types': { body: { data: LIST } },
    ...extra,
  })
  return { ...renderRoute('/admin/medidas'), ...api }
}

const rows = () =>
  within(screen.getByRole('list', { name: 'Medidas corporais' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent)

describe('Admin → Medidas', () => {
  it('lists the measurements in order, marking the inactive ones', async () => {
    open()
    expect(await screen.findByRole('heading', { name: 'Medidas corporais' })).toBeInTheDocument()
    await screen.findByText('Cintura')
    expect(rows()).toEqual(['1Cintura', '2PescoçoDesativada', '3Braço'])
    expect(screen.getByRole('button', { name: 'Subir Cintura' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Descer Braço' })).toBeDisabled()
    expect(screen.getAllByRole('link', { name: 'Medidas' })[0]).toHaveAttribute('href', '/admin/medidas')
  })

  it('creates a measurement', async () => {
    const { user, callsTo } = open({
      'POST /api/admin/measurement-types': {
        status: 201,
        body: { data: [...LIST, { id: 4, name: 'Panturrilha', is_active: true }], message: 'Medida criada.' },
      },
    })

    await user.click(await screen.findByRole('button', { name: 'Nova medida' }))
    const dialog = await screen.findByRole('dialog', { name: 'Nova medida' })
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(within(dialog).getByText('Informe o nome da medida.')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('Nome'), 'Panturrilha')
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText('Medida criada.')).toBeInTheDocument()
    expect(callsTo('POST /api/admin/measurement-types')[0].body).toEqual({ name: 'Panturrilha' })
    await waitFor(() => expect(rows()).toContain('4Panturrilha'))
  })

  it('shows the API error for a repeated name', async () => {
    const { user } = open({
      'POST /api/admin/measurement-types': {
        status: 422,
        body: { message: 'x', errors: { name: ['Já existe uma medida com este nome.'] } },
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Nova medida' }))
    const dialog = await screen.findByRole('dialog', { name: 'Nova medida' })
    await user.type(within(dialog).getByLabelText('Nome'), 'Cintura')
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(await within(dialog).findByText('Já existe uma medida com este nome.')).toBeInTheDocument()
  })

  it('renames and deactivates a measurement', async () => {
    const { user, callsTo } = open({
      'PUT /api/admin/measurement-types/3': {
        body: {
          data: [LIST[0], LIST[1], { id: 3, name: 'Braço direito', is_active: false }],
          message: 'Medida salva.',
        },
      },
    })

    await user.click(await screen.findByRole('button', { name: 'Editar Braço' }))
    const dialog = await screen.findByRole('dialog', { name: 'Editar medida' })
    const name = within(dialog).getByLabelText('Nome')
    await user.clear(name)
    await user.type(name, 'Braço direito')
    await user.click(within(dialog).getByLabelText('Ativa (aparece no formulário)'))
    expect(within(dialog).getByText(/Desativar não apaga nada/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }))

    expect(await screen.findByText('Medida salva.')).toBeInTheDocument()
    expect(callsTo('PUT /api/admin/measurement-types/3')[0].body).toEqual({
      name: 'Braço direito',
      is_active: false,
    })
    await waitFor(() => expect(rows()).toContain('3Braço direitoDesativada'))
  })

  it('moves a measurement up', async () => {
    const { user, callsTo } = open({
      'PUT /api/admin/measurement-types/order': { body: { data: [LIST[0], LIST[2], LIST[1]] } },
    })

    await user.click(await screen.findByRole('button', { name: 'Subir Braço' }))

    await waitFor(() => expect(rows()).toEqual(['1Cintura', '2Braço', '3PescoçoDesativada']))
    expect(callsTo('PUT /api/admin/measurement-types/order')[0].body).toEqual({ ids: [1, 3, 2] })
  })
})
