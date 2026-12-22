import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card } from '../../components/ui/Card'
import { formatWeight } from '../../lib/units'
import { ROUTES } from '../../routes'
import { useMe } from '../auth/useAuth'
import { parseDate } from '../progress/consistency'
import { useReassessment } from './reassessment'

/** SPEC 5.10 / 6.4 "Avisos": reassessment suggested on Hoje, with why and what to do. */
export function ReassessmentNotice() {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const { status, putOff } = useReassessment()
  const [now] = useState(() => Date.now())
  if (!status || !user) return null
  const readOnly = Boolean(user.impersonation)

  const lines: string[] = []
  if (status.reasons.includes('time') && status.plan_date) {
    const days = Math.floor((now - parseDate(status.plan_date).getTime()) / 86_400_000)
    lines.push(t('reassessment.time', { count: Math.max(1, Math.floor(days / 7)) }))
  }
  if (status.reasons.includes('weight') && status.weight_change_kg !== null) {
    const change = formatWeight(Math.abs(status.weight_change_kg), user.preferences.weight_unit)
    lines.push(
      t(status.weight_change_kg < 0 ? 'reassessment.weightDown' : 'reassessment.weightUp', { change }),
    )
  }

  return (
    <Card
      className="ring-primary/40 grid gap-3 ring-1 ring-inset"
      role="region"
      aria-label={t('reassessment.title')}
    >
      <div className="flex items-center gap-3">
        <RefreshCw className="text-primary size-7 shrink-0" aria-hidden />
        <h2 className="text-xl font-extrabold uppercase italic">{t('reassessment.title')}</h2>
      </div>
      {lines.map((line) => (
        <p key={line} className="text-muted">
          {line}
        </p>
      ))}
      <p className="text-muted">{t('reassessment.text')}</p>
      {!readOnly && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <ButtonLink to={ROUTES.myData} size="lg">
            {t('reassessment.editData')}
          </ButtonLink>
          <ButtonLink to={ROUTES.questionnaire} variant="secondary" size="lg">
            {t('reassessment.redo')}
          </ButtonLink>
          <Button variant="ghost" size="lg" onClick={putOff}>
            {t('reassessment.later')}
          </Button>
        </div>
      )}
    </Card>
  )
}
