import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Checkbox } from '../../components/ui/Checkbox'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/toastContext'
import { errorMessage } from '../../features/auth/errors'
import { ApiError } from '../../lib/api'
import { measurementTypesAdminApi, type MeasurementType } from '../../features/progress/bodyApi'
import { AdminPage, Badge, Loading } from './AdminParts'

const KEY = ['admin', 'measurement-types'] as const

/**
 * Admin → Medidas (SPEC 5.8): the body measurements people can log. Create, rename, reorder and
 * deactivate; never delete (history points to them).
 */
export function AdminMeasurementTypesPage() {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: KEY, queryFn: measurementTypesAdminApi.list })
  const [editing, setEditing] = useState<MeasurementType | 'new' | null>(null)
  const [moving, setMoving] = useState(false)

  const move = async (index: number, by: -1 | 1) => {
    if (!query.data) return
    const ids = query.data.map((m) => m.id)
    ;[ids[index], ids[index + by]] = [ids[index + by], ids[index]]
    setMoving(true)
    try {
      queryClient.setQueryData(KEY, await measurementTypesAdminApi.order(ids))
    } catch (e) {
      toast({ title: errorMessage(e, t), tone: 'error' })
    } finally {
      setMoving(false)
    }
  }

  return (
    <AdminPage title={t('admin.measurements.title')} intro={t('admin.measurements.intro')}>
      <Button size="lg" className="w-full sm:w-fit" onClick={() => setEditing('new')}>
        <Plus className="size-5" aria-hidden />
        {t('admin.measurements.add')}
      </Button>
      {query.isPending && <Loading />}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data && (
        <ol className="grid gap-2" aria-label={t('admin.measurements.title')}>
          {query.data.map((m, i) => (
            <li key={m.id}>
              <Card className="flex items-center gap-2 py-3">
                <span className="text-muted w-6 text-right text-sm font-semibold">{i + 1}</span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 font-semibold">
                  {m.name}
                  {!m.is_active && <Badge muted>{t('admin.measurements.inactive')}</Badge>}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={i === 0 || moving}
                  aria-label={t('admin.measurements.moveUp', { name: m.name })}
                  onClick={() => void move(i, -1)}
                >
                  <ArrowUp className="size-4" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={i === query.data.length - 1 || moving}
                  aria-label={t('admin.measurements.moveDown', { name: m.name })}
                  onClick={() => void move(i, 1)}
                >
                  <ArrowDown className="size-4" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('admin.measurements.edit', { name: m.name })}
                  onClick={() => setEditing(m)}
                >
                  <Pencil className="size-4" aria-hidden />
                </Button>
              </Card>
            </li>
          ))}
        </ol>
      )}
      {editing && (
        <MeasurementModal
          type={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(list) => queryClient.setQueryData(KEY, list)}
        />
      )}
    </AdminPage>
  )
}

function MeasurementModal({
  type,
  onClose,
  onSaved,
}: {
  type: MeasurementType | null
  onClose: () => void
  onSaved: (list: MeasurementType[]) => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [name, setName] = useState(type?.name ?? '')
  const [active, setActive] = useState(type?.is_active ?? true)
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError(t('admin.measurements.nameRequired'))
      return
    }
    setSaving(true)
    try {
      const res = type
        ? await measurementTypesAdminApi.update(type.id, { name: name.trim(), is_active: active })
        : await measurementTypesAdminApi.create(name.trim())
      onSaved(res.data)
      toast({ title: res.message })
      onClose()
    } catch (err) {
      setError((err instanceof ApiError && err.field('name')) || errorMessage(err, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t(type ? 'admin.measurements.editTitle' : 'admin.measurements.add')}
    >
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Input
          label={t('admin.measurements.name')}
          value={name}
          maxLength={40}
          error={error}
          hint={t('admin.measurements.nameHint')}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
        />
        {type && (
          <Checkbox
            label={t('admin.measurements.active')}
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
          />
        )}
        {type && !active && <p className="text-muted text-sm">{t('admin.measurements.inactiveHint')}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={saving}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
