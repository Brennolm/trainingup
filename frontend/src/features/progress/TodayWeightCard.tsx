import { Scale } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { useToast } from '../../components/ui/toastContext'
import { formatWeight } from '../../lib/units'
import { ROUTES } from '../../routes'
import type { WeightUnit } from '../auth/types'
import { useMe } from '../auth/useAuth'
import { localDate } from '../workout/format'
import { parseWeight, weightInput, weightLimits } from './format'
import { useBodyActions, useWeights } from './useBody'

/** "Peso de hoje" on Hoje (SPEC 6.4): quick log, works offline like the rest of Progresso. */
export function TodayWeightCard() {
  const { t } = useTranslation()
  const toast = useToast()
  const { data: user } = useMe()
  const unit: WeightUnit = user?.preferences.weight_unit ?? 'kg'
  const readOnly = Boolean(user?.impersonation)
  const { weights } = useWeights()
  const { saveWeight } = useBodyActions()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  if (!weights) return null

  const today = localDate()
  const logged = weights.find((w) => w.date === today)
  const previous = [...weights].reverse().find((w) => w.date < today)
  if (readOnly && !logged) return null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const parsed = parseWeight(text, unit)
    if (!parsed.ok) {
      setError(t(`progress.weight.errors.${parsed.error}`, weightLimits(unit)))
      return
    }
    setSaving(true)
    await saveWeight(today, parsed.value)
    setSaving(false)
    setEditing(false)
    toast({ title: t('progress.weight.saved', { value: formatWeight(parsed.value, unit) }) })
  }

  const showForm = !readOnly && (!logged || editing)
  return (
    <Card className="grid gap-3">
      <div className="flex items-center gap-3">
        <Scale className="text-primary size-7 shrink-0" aria-hidden />
        <h2 className="flex-1 text-2xl font-extrabold uppercase italic">{t('progress.today.title')}</h2>
      </div>
      {logged && !editing && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-3xl font-extrabold">{formatWeight(logged.weight_kg, unit)}</p>
          {!readOnly && (
            <Button
              variant="secondary"
              onClick={() => {
                setText(weightInput(logged.weight_kg, unit))
                setError(undefined)
                setEditing(true)
              }}
            >
              {t('progress.today.change')}
            </Button>
          )}
        </div>
      )}
      {showForm && (
        <form className="flex items-start gap-2" onSubmit={submit} noValidate>
          <Input
            label={t('progress.today.label')}
            inputMode="decimal"
            autoComplete="off"
            suffix={unit}
            value={text}
            error={error}
            hint={
              previous
                ? t('progress.today.previous', { value: formatWeight(previous.weight_kg, unit) })
                : undefined
            }
            onChange={(e) => {
              setText(e.target.value)
              setError(undefined)
            }}
            className="flex-1"
          />
          <Button type="submit" size="lg" disabled={saving} className="mt-7">
            {t('progress.save')}
          </Button>
        </form>
      )}
      <ButtonLink to={ROUTES.progress} variant="ghost" className="justify-self-start">
        {t('progress.today.seeProgress')}
      </ButtonLink>
    </Card>
  )
}
