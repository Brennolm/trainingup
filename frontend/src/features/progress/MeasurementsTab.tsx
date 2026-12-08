import { Pencil, Ruler, Trash2 } from 'lucide-react'
import { useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { useToast } from '../../components/ui/toastContext'
import { formatMeasure, measureUnit, measureValue } from '../../lib/units'
import type { LengthUnit } from '../auth/types'
import { errorMessage } from '../auth/errors'
import { useMe } from '../auth/useAuth'
import { localDate } from '../workout/format'
import { PendingSyncNotice } from '../workout/PendingSyncNotice'
import type { MeasurementEntry, MeasurementType, MeasurementValues } from './bodyApi'
import { dayLabel, measureInput, measureLimits, parseMeasure, signed } from './format'
import { inPeriod, type Period } from './stats'
import { TrendChart } from './TrendChart'
import { useBodyActions, useMeasurements } from './useBody'
import { PeriodPicker, Stat } from './WeightTab'

const PAGE = 10

/** Progresso → Medidas (SPEC 5.8, optional): log by day, chart per measurement. */
export function MeasurementsTab() {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const unit: LengthUnit = user?.preferences.length_unit ?? 'cm'
  const readOnly = Boolean(user?.impersonation)
  const query = useMeasurements()
  const formRef = useRef<FormHandle>(null)

  if (query.isPending) return <p className="text-muted">{t('appPages.loading')}</p>
  if (query.isError) return <Alert tone="error">{errorMessage(query.error, t)}</Alert>
  const { types, entries } = query.measurements ?? { types: [], entries: [] }

  return (
    <div className="grid gap-4">
      <PendingSyncNotice />
      {query.offline && <Alert tone="warning">{t('progress.offline')}</Alert>}
      {!readOnly && <MeasurementsForm types={types} entries={entries} unit={unit} ref={formRef} />}
      {entries.length === 0 ? (
        <Card className="grid gap-2">
          <Ruler className="text-primary size-8" aria-hidden />
          <p className="text-muted">{t('progress.measurements.empty')}</p>
        </Card>
      ) : (
        <>
          <MeasurementChart types={types} entries={entries} unit={unit} />
          <MeasurementList
            types={types}
            entries={entries}
            unit={unit}
            readOnly={readOnly}
            onEdit={(date) => formRef.current?.edit(date)}
          />
        </>
      )}
    </div>
  )
}

type FormHandle = { edit: (date: string) => void }

function MeasurementsForm({
  types,
  entries,
  unit,
  ref,
}: {
  types: MeasurementType[]
  entries: MeasurementEntry[]
  unit: LengthUnit
  ref: Ref<FormHandle>
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const { saveMeasurements } = useBodyActions()
  const today = localDate()
  const valuesOf = (date: string) => {
    const entry = entries.find((e) => e.date === date)
    return Object.fromEntries(
      Object.entries(entry?.values ?? {}).map(([id, cm]) => [id, measureInput(cm, unit)]),
    )
  }
  const [date, setDate] = useState(today)
  const [texts, setTexts] = useState<Record<string, string>>(() => valuesOf(today))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const firstRef = useRef<HTMLInputElement>(null)
  const existing = entries.find((e) => e.date === date)
  // Active measurements, plus an inactive one this day already has (so it can be fixed or removed).
  const shown = types.filter((type) => type.is_active || existing?.values[type.id] !== undefined)

  const pick = (d: string) => {
    setDate(d)
    setTexts(valuesOf(d))
    setErrors({})
    setFormError(undefined)
  }

  useImperativeHandle(ref, () => ({
    edit: (d) => {
      pick(d)
      firstRef.current?.focus()
    },
  }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!date || date > today) {
      setFormError(t('progress.errors.date'))
      return
    }
    const values: MeasurementValues = {}
    const nextErrors: Record<string, string> = {}
    for (const type of shown) {
      const parsed = parseMeasure(texts[type.id] ?? '', unit)
      if (!parsed.ok) nextErrors[type.id] = t('progress.measurements.range', measureLimits(unit))
      else if (parsed.value !== null) values[type.id] = parsed.value
      else if (existing?.values[type.id] !== undefined) values[type.id] = null
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return
    if (Object.keys(values).length === 0) {
      setFormError(t('progress.measurements.nothing'))
      return
    }
    setSaving(true)
    await saveMeasurements(date, values)
    setSaving(false)
    pick(today)
    toast({ title: t('progress.measurements.saved') })
  }

  return (
    <Card>
      <form className="grid gap-3" onSubmit={submit} noValidate>
        <CardTitle>{t('progress.measurements.formTitle')}</CardTitle>
        <p className="text-muted text-sm">{t('progress.measurements.formHint')}</p>
        <Input
          label={t('progress.date')}
          type="date"
          value={date}
          max={today}
          required
          onChange={(e) => pick(e.target.value)}
          className="sm:max-w-56"
        />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shown.map((type, i) => (
            <Input
              key={type.id}
              ref={i === 0 ? firstRef : undefined}
              label={type.name}
              inputMode="decimal"
              autoComplete="off"
              suffix={measureUnit(unit)}
              value={texts[type.id] ?? ''}
              error={errors[type.id]}
              onChange={(e) => {
                setTexts({ ...texts, [type.id]: e.target.value })
                setErrors({ ...errors, [type.id]: '' })
                setFormError(undefined)
              }}
            />
          ))}
        </div>
        {formError && (
          <p className="text-danger text-sm" role="alert">
            {formError}
          </p>
        )}
        <Button type="submit" size="lg" disabled={saving} className="w-full sm:w-fit">
          {t(existing ? 'progress.update' : 'progress.save')}
        </Button>
      </form>
    </Card>
  )
}

function MeasurementChart({
  types,
  entries,
  unit,
}: {
  types: MeasurementType[]
  entries: MeasurementEntry[]
  unit: LengthUnit
}) {
  const { t, i18n } = useTranslation()
  const measured = types.filter((type) => entries.some((e) => e.values[type.id] !== undefined))
  const [chosen, setChosen] = useState<number | null>(null)
  const [period, setPeriod] = useState<Period>('all')
  const type = measured.find((m) => m.id === chosen) ?? measured[0]
  const all = type
    ? entries
        .filter((e) => e.values[type.id] !== undefined)
        .map((e) => ({ date: e.date, value: measureValue(e.values[type.id], unit) }))
    : []
  if (!type) return null
  const points = inPeriod(all, period, localDate())
  const u = measureUnit(unit)
  const format = (v: number) =>
    `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(v)} ${u}`
  const first = all[0]
  const last = all[all.length - 1]

  return (
    <Card className="grid gap-3">
      <CardTitle>{t('progress.measurements.chartTitle')}</CardTitle>
      <Select
        label={t('progress.measurements.measure')}
        value={String(type.id)}
        onChange={(e) => setChosen(Number(e.target.value))}
        options={measured.map((m) => ({ value: String(m.id), label: m.name }))}
      />
      <div className="grid grid-cols-2 gap-2">
        <Stat label={t('progress.measurements.latest')} value={format(last.value)}>
          {dayLabel(last.date, i18n.language)}
        </Stat>
        <Stat
          label={t('progress.weight.change')}
          value={`${signed(last.value - first.value, i18n.language)} ${u}`}
        >
          {all.length > 1
            ? t('progress.weight.since', { date: dayLabel(first.date, i18n.language, { year: 'numeric' }) })
            : t('progress.weight.firstOnly')}
        </Stat>
      </div>
      <PeriodPicker value={period} onChange={setPeriod} />
      {points.length === 0 ? (
        <p className="text-muted">{t('progress.noneInPeriod')}</p>
      ) : (
        <TrendChart
          points={points}
          label={t('progress.measurements.chartLabel', { name: type.name, count: points.length })}
          format={format}
          valueLabel={type.name}
        />
      )}
    </Card>
  )
}

function MeasurementList({
  types,
  entries,
  unit,
  readOnly,
  onEdit,
}: {
  types: MeasurementType[]
  entries: MeasurementEntry[]
  unit: LengthUnit
  readOnly: boolean
  onEdit: (date: string) => void
}) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const { saveMeasurements } = useBodyActions()
  const [shown, setShown] = useState(PAGE)
  const [removing, setRemoving] = useState<MeasurementEntry | null>(null)
  const newestFirst = [...entries].reverse()
  const summary = (entry: MeasurementEntry) =>
    types
      .filter((type) => entry.values[type.id] !== undefined)
      .map((type) => `${type.name} ${formatMeasure(entry.values[type.id], unit, i18n.language)}`)
      .join(' · ')

  const remove = async () => {
    if (!removing) return
    const values = Object.fromEntries(Object.keys(removing.values).map((id) => [id, null]))
    setRemoving(null)
    await saveMeasurements(removing.date, values)
    toast({ title: t('progress.measurements.removed') })
  }

  return (
    <Card className="grid gap-3">
      <CardTitle>{t('progress.entries')}</CardTitle>
      <ul className="divide-border grid divide-y" aria-label={t('progress.measurements.listLabel')}>
        {newestFirst.slice(0, shown).map((entry) => {
          const date = dayLabel(entry.date, i18n.language, { weekday: 'short', year: 'numeric' })
          return (
            <li key={entry.date} className="flex min-h-11 items-center gap-2 py-1">
              <span className="grid min-w-0 flex-1">
                <span className="text-muted text-sm first-letter:uppercase">{date}</span>
                <span className="text-sm font-semibold">{summary(entry)}</span>
              </span>
              {!readOnly && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('progress.editEntry', { date })}
                    onClick={() => onEdit(entry.date)}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('progress.removeEntry', { date })}
                    onClick={() => setRemoving(entry)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {newestFirst.length > shown && (
        <Button variant="ghost" onClick={() => setShown(shown + PAGE)} className="justify-self-start">
          {t('progress.showMore')}
        </Button>
      )}
      <Modal
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('progress.measurements.removeTitle')}
        description={
          removing
            ? t('progress.measurements.removeText', {
                date: dayLabel(removing.date, i18n.language, { year: 'numeric' }),
              })
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              {t('progress.remove')}
            </Button>
          </>
        }
      />
    </Card>
  )
}
