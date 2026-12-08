import { Pencil, Scale, Trash2 } from 'lucide-react'
import { useImperativeHandle, useMemo, useRef, useState, type FormEvent, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { useToast } from '../../components/ui/toastContext'
import { formatWeight, weightValue } from '../../lib/units'
import type { WeightUnit } from '../auth/types'
import { errorMessage } from '../auth/errors'
import { useMe } from '../auth/useAuth'
import { localDate } from '../workout/format'
import { PendingSyncNotice } from '../workout/PendingSyncNotice'
import type { BodyWeight } from './bodyApi'
import { dayLabel, parseWeight, signed, weightInput, weightLimits } from './format'
import { inPeriod, movingAverage, type Period } from './stats'
import { TrendChart } from './TrendChart'
import { useBodyActions, useWeights } from './useBody'

const PAGE = 10

/** Progresso → Peso (SPEC 5.8, 6.4): log, 7-day moving average chart and total change. */
export function WeightTab() {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const unit: WeightUnit = user?.preferences.weight_unit ?? 'kg'
  const readOnly = Boolean(user?.impersonation)
  const query = useWeights()
  const formRef = useRef<WeightFormHandle>(null)

  if (query.isPending) return <p className="text-muted">{t('appPages.loading')}</p>
  if (query.isError) return <Alert tone="error">{errorMessage(query.error, t)}</Alert>
  const weights = query.weights ?? []

  return (
    <div className="grid gap-4">
      <PendingSyncNotice />
      {query.offline && <Alert tone="warning">{t('progress.offline')}</Alert>}
      {!readOnly && <WeightForm weights={weights} unit={unit} ref={formRef} />}
      {weights.length === 0 ? (
        <Card className="grid gap-2">
          <Scale className="text-primary size-8" aria-hidden />
          <p className="text-muted">{t('progress.weight.empty')}</p>
        </Card>
      ) : (
        <>
          <Summary weights={weights} unit={unit} />
          <WeightChart weights={weights} unit={unit} />
          <WeightList
            weights={weights}
            unit={unit}
            readOnly={readOnly}
            onEdit={(w) => formRef.current?.edit(w)}
          />
        </>
      )}
    </div>
  )
}

type WeightFormHandle = { edit: (w: BodyWeight) => void }

function WeightForm({
  weights,
  unit,
  ref,
}: {
  weights: BodyWeight[]
  unit: WeightUnit
  ref: Ref<WeightFormHandle>
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const { saveWeight } = useBodyActions()
  const today = localDate()
  const [date, setDate] = useState(today)
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const existing = weights.find((w) => w.date === date)

  useImperativeHandle(ref, () => ({
    edit: (w) => {
      setDate(w.date)
      setText(weightInput(w.weight_kg, unit))
      setError(undefined)
      inputRef.current?.focus()
    },
  }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const parsed = parseWeight(text, unit)
    if (!parsed.ok) {
      setError(t(`progress.weight.errors.${parsed.error}`, weightLimits(unit)))
      return
    }
    if (!date || date > today) {
      setError(t('progress.errors.date'))
      return
    }
    setSaving(true)
    await saveWeight(date, parsed.value)
    setSaving(false)
    setText('')
    setDate(today)
    toast({ title: t('progress.weight.saved', { value: formatWeight(parsed.value, unit) }) })
  }

  return (
    <Card>
      <form className="grid gap-3" onSubmit={submit} noValidate>
        <CardTitle>{t('progress.weight.formTitle')}</CardTitle>
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={t('progress.date')}
            type="date"
            value={date}
            max={today}
            required
            onChange={(e) => setDate(e.target.value)}
          />
          <Input
            ref={inputRef}
            label={t('progress.weight.label')}
            inputMode="decimal"
            autoComplete="off"
            suffix={unit}
            value={text}
            error={error}
            onChange={(e) => {
              setText(e.target.value)
              setError(undefined)
            }}
          />
        </div>
        {existing && (
          <p className="text-muted text-sm">
            {t('progress.weight.replaces', { value: formatWeight(existing.weight_kg, unit) })}
          </p>
        )}
        <Button type="submit" size="lg" disabled={saving} className="w-full sm:w-fit">
          {t(existing ? 'progress.update' : 'progress.save')}
        </Button>
      </form>
    </Card>
  )
}

function Summary({ weights, unit }: { weights: BodyWeight[]; unit: WeightUnit }) {
  const { t, i18n } = useTranslation()
  const points = movingAverage(weights)
  const last = points[points.length - 1]
  const first = points[0]
  const change = weightValue(last.weight_kg, unit) - weightValue(first.weight_kg, unit)
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <Stat label={t('progress.weight.current')} value={formatWeight(last.weight_kg, unit)}>
        {dayLabel(last.date, i18n.language)}
      </Stat>
      <Stat label={t('progress.weight.average')} value={formatWeight(last.average_kg, unit)}>
        {t('progress.weight.averageHint')}
      </Stat>
      <Stat label={t('progress.weight.change')} value={`${signed(change, i18n.language)} ${unit}`}>
        {points.length > 1
          ? t('progress.weight.since', { date: dayLabel(first.date, i18n.language, { year: 'numeric' }) })
          : t('progress.weight.firstOnly')}
      </Stat>
    </div>
  )
}

export function Stat({
  label,
  value,
  children,
}: {
  label: string
  value: string
  children?: React.ReactNode
}) {
  return (
    <Card className="grid content-start gap-1">
      <span className="text-muted text-xs font-semibold uppercase">{label}</span>
      <span className="text-xl font-extrabold">{value}</span>
      {children && <span className="text-muted text-xs">{children}</span>}
    </Card>
  )
}

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const { t } = useTranslation()
  return (
    <SegmentedControl<Period>
      label={t('progress.period.label')}
      value={value}
      onChange={onChange}
      options={(['30', '90', '365', 'all'] as const).map((p) => ({
        value: p,
        label: t(`progress.period.${p}`),
      }))}
    />
  )
}

function WeightChart({ weights, unit }: { weights: BodyWeight[]; unit: WeightUnit }) {
  const { t, i18n } = useTranslation()
  const [period, setPeriod] = useState<Period>('90')
  const points = useMemo(
    () =>
      inPeriod(movingAverage(weights), period, localDate()).map((p) => ({
        date: p.date,
        value: weightValue(p.weight_kg, unit),
        trend: weightValue(p.average_kg, unit),
      })),
    [weights, period, unit],
  )
  const format = (v: number) =>
    `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(v)} ${unit}`

  return (
    <Card className="grid gap-3">
      <CardTitle>{t('progress.weight.chartTitle', { unit })}</CardTitle>
      <PeriodPicker value={period} onChange={setPeriod} />
      {points.length === 0 ? (
        <p className="text-muted">{t('progress.noneInPeriod')}</p>
      ) : (
        <TrendChart
          points={points}
          label={t('progress.weight.chartLabel', { count: points.length })}
          format={format}
          valueLabel={t('progress.weight.daily')}
          trendLabel={t('progress.weight.average')}
        />
      )}
    </Card>
  )
}

function WeightList({
  weights,
  unit,
  readOnly,
  onEdit,
}: {
  weights: BodyWeight[]
  unit: WeightUnit
  readOnly: boolean
  onEdit: (w: BodyWeight) => void
}) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const { saveWeight } = useBodyActions()
  const [shown, setShown] = useState(PAGE)
  const [removing, setRemoving] = useState<BodyWeight | null>(null)
  const newestFirst = [...weights].reverse()

  const remove = async () => {
    if (!removing) return
    setRemoving(null)
    await saveWeight(removing.date, null)
    toast({ title: t('progress.weight.removed') })
  }

  return (
    <Card className="grid gap-3">
      <CardTitle>{t('progress.entries')}</CardTitle>
      <ul className="divide-border grid divide-y" aria-label={t('progress.weight.listLabel')}>
        {newestFirst.slice(0, shown).map((w) => {
          const date = dayLabel(w.date, i18n.language, { weekday: 'short', year: 'numeric' })
          return (
            <li key={w.date} className="flex min-h-11 items-center gap-2 py-1">
              <span className="text-muted flex-1 text-sm first-letter:uppercase">{date}</span>
              <span className="font-semibold">{formatWeight(w.weight_kg, unit)}</span>
              {!readOnly && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('progress.editEntry', { date })}
                    onClick={() => onEdit(w)}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('progress.removeEntry', { date })}
                    onClick={() => setRemoving(w)}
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
        title={t('progress.weight.removeTitle')}
        description={
          removing
            ? t('progress.weight.removeText', {
                value: formatWeight(removing.weight_kg, unit),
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
