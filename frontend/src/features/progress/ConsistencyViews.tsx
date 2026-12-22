import { Dumbbell, TrendingUp, Utensils } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card, CardTitle } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { ROUTES } from '../../routes'
import { errorMessage } from '../auth/errors'
import { parseDate, share, type WeekConsistency } from './consistency'
import { useConsistency } from './useConsistency'

const hasData = (w: WeekConsistency) => w.workouts !== null || w.meals !== null

/** One line: label, "2 de 3" and a bar. */
function Row({ kind, done, planned }: { kind: 'workouts' | 'meals'; done: number; planned: number }) {
  const { t } = useTranslation()
  const Icon = kind === 'workouts' ? Dumbbell : Utensils
  const value = share(done, planned)
  const label = t(`progress.consistency.${kind}`)
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Icon className="text-muted size-4" aria-hidden />
          {label}
        </span>
        <span className="text-muted">{t('progress.consistency.ofPlanned', { done, planned })}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-valuetext={t('progress.consistency.ofPlanned', { done, planned })}
        className="bg-surface-2 h-2.5 overflow-hidden rounded-full"
      >
        <div
          className={cn('h-full rounded-full transition-[width]', value >= 100 ? 'bg-success' : 'bg-primary')}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  )
}

function WeekRows({ week }: { week: WeekConsistency }) {
  return (
    <div className="grid gap-3">
      {week.workouts && <Row kind="workouts" done={week.workouts.done} planned={week.workouts.planned} />}
      {week.meals && <Row kind="meals" done={week.meals.eaten} planned={week.meals.planned} />}
    </div>
  )
}

/** "Consistência da semana" on Hoje (SPEC 6.4); nothing for someone who does not mark anything. */
export function TodayConsistencyCard() {
  const { t } = useTranslation()
  const { weeks } = useConsistency()
  const week = weeks?.[0]
  if (!week || !hasData(week)) return null
  return (
    <Card className="grid gap-4">
      <div className="flex items-center gap-3">
        <TrendingUp className="text-primary size-7" aria-hidden />
        <CardTitle>{t('progress.consistency.weekTitle')}</CardTitle>
      </div>
      <WeekRows week={week} />
      <ButtonLink to={`${ROUTES.progress}?aba=consistencia`} variant="ghost" className="sm:w-fit">
        {t('progress.consistency.seeAll')}
      </ButtonLink>
    </Card>
  )
}

const weekFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })

/** Progresso → Consistência: the last weeks, newest first. */
export function ConsistencyTab() {
  const { t } = useTranslation()
  const { weeks, isError, error } = useConsistency()

  if (isError && !weeks) return <Alert tone="error">{errorMessage(error, t)}</Alert>
  if (!weeks) return <p className="text-muted">{t('appPages.loading')}</p>

  const shown = weeks.filter(hasData)
  if (shown.length === 0) {
    return (
      <Card className="grid gap-2">
        <CardTitle>{t('progress.consistency.emptyTitle')}</CardTitle>
        <p className="text-muted">{t('progress.consistency.emptyText')}</p>
      </Card>
    )
  }

  return (
    <div className="grid gap-4">
      <p className="text-muted text-sm">{t('progress.consistency.intro')}</p>
      <ol className="grid gap-3" aria-label={t('progress.consistency.weeks')}>
        {shown.map((week, i) => (
          <li key={week.start}>
            <Card className="grid gap-3">
              <h3 className="font-bold">
                {week.start === weeks[0].start && i === 0
                  ? t('progress.consistency.thisWeek')
                  : t('progress.consistency.weekOf', { date: weekFormat.format(parseDate(week.start)) })}
              </h3>
              <WeekRows week={week} />
            </Card>
          </li>
        ))}
      </ol>
    </div>
  )
}
