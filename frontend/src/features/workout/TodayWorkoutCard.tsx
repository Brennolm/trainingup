import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Dumbbell, Moon, Play } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card } from '../../components/ui/Card'
import { ROUTES } from '../../routes'
import { useMe } from '../auth/useAuth'
import { WEEKDAYS } from '../questionnaire/options'
import { localDate, weekdayOf } from './format'
import { draftStore, outboxItems } from './offline'
import { sessionsApi } from './sessionsApi'
import { DayExerciseList } from './PlanTab'
import { useQuickCheck } from './useQuickCheck'
import type { WorkoutPlan, WorkoutPlanDay } from './workoutPlansApi'

const TITLE = 'text-2xl font-extrabold uppercase italic'

/**
 * Names of the workouts logged today: what the API has plus what is still waiting on the device
 * (a quick check made offline counts right away).
 */
function useDoneToday(userId: number | undefined, today: string) {
  return useQuery({
    queryKey: ['workout-history', 'today', today],
    enabled: userId !== undefined,
    queryFn: async () => {
      const id = userId as number
      const pending = (await outboxItems(id))
        .filter((i) => i.kind === 'session' && localDate(new Date(i.payload.started_at)) === today)
        .map((i) => (i.kind === 'session' ? i.payload.name : null))
      let logged: (string | null)[] = []
      try {
        logged = (await sessionsApi.history(today, today)).sessions.map((s) => s.name)
      } catch {
        // Offline: what is on the device is enough.
      }
      const draft = await draftStore.load(id)
      return { names: [...logged, ...pending], inProgress: draft?.name ?? null }
    },
  })
}

/** The next workout of the week after today (plans with weekdays). */
function nextDay(plan: WorkoutPlan, today: (typeof WEEKDAYS)[number]): WorkoutPlanDay | undefined {
  const start = WEEKDAYS.indexOf(today)
  for (let step = 1; step <= 7; step++) {
    const weekday = WEEKDAYS[(start + step) % 7]
    const day = plan.days.find((d) => d.weekday === weekday)
    if (day) return day
  }
  return undefined
}

/** "Hoje" (SPEC 6.4): today's workout with Iniciar and Treino feito, or rest and the next one. */
export function TodayWorkoutCard({ plan }: { plan: WorkoutPlan }) {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const readOnly = Boolean(user?.impersonation)
  const [now] = useState(() => new Date())
  const today = localDate(now)
  const weekday = weekdayOf(now)
  const status = useDoneToday(user?.id, today)
  const quickCheck = useQuickCheck()
  const [checking, setChecking] = useState(false)

  const day = plan.days.find((d) => d.weekday === weekday)
  const anyWeekday = plan.days.some((d) => d.weekday !== null)

  if (!status.data) return null

  if (status.data.inProgress) {
    return (
      <Card className="grid gap-3">
        <Dumbbell className="text-primary size-8" aria-hidden />
        <h2 className={TITLE}>{t('appPages.today.workout.inProgressTitle')}</h2>
        <p className="text-muted">
          {t('appPages.today.workout.inProgressText', { name: status.data.inProgress })}
        </p>
        {!readOnly && (
          <ButtonLink to={ROUTES.session} size="lg" className="w-full sm:w-fit">
            <Play className="size-5" aria-hidden />
            {t('appPages.today.workout.resume')}
          </ButtonLink>
        )}
      </Card>
    )
  }

  if (status.data.names.length > 0) {
    const names = status.data.names.map((n) => n ?? t('workout.history.untitled')).join(', ')
    return (
      <Card className="grid gap-3">
        <CheckCircle2 className="text-success size-8" aria-hidden />
        <h2 className={TITLE}>{t('appPages.today.workout.doneTitle')}</h2>
        <p className="text-muted">{t('appPages.today.workout.doneText', { names })}</p>
        <ButtonLink to={ROUTES.workout} variant="secondary" size="lg" className="w-full sm:w-fit">
          {t('appPages.today.openWorkout')}
        </ButtonLink>
      </Card>
    )
  }

  if (day) {
    const check = async () => {
      setChecking(true)
      await quickCheck(day)
      await status.refetch()
      setChecking(false)
    }
    return (
      <Card className="grid gap-4">
        <div className="grid gap-1">
          <p className="text-muted text-xs font-semibold tracking-wider uppercase">
            {t('appPages.today.workout.title')}
          </p>
          <h2 className={TITLE}>{day.name}</h2>
        </div>
        <DayExerciseList day={day} />
        {!readOnly && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <ButtonLink to={`${ROUTES.session}?dia=${day.id}`} size="lg" className="sm:flex-1">
              <Play className="size-5" aria-hidden />
              {t('workout.plan.start')}
            </ButtonLink>
            <Button variant="secondary" size="lg" onClick={check} loading={checking} className="sm:flex-1">
              <CheckCircle2 className="size-5" aria-hidden />
              {t('workout.plan.quickCheck')}
            </Button>
          </div>
        )}
      </Card>
    )
  }

  // No workout on this weekday: rest. A plan without weekdays lets the person pick any workout.
  const next = anyWeekday ? nextDay(plan, weekday) : undefined
  return (
    <Card className="grid gap-3">
      {anyWeekday ? (
        <>
          <Moon className="text-primary size-8" aria-hidden />
          <h2 className={TITLE}>{t('appPages.today.workout.restTitle')}</h2>
          {next?.weekday && (
            <p className="text-muted">
              {t('appPages.today.workout.next', {
                name: next.name,
                weekday: t(`questionnaire.options.weekday.${next.weekday}`),
              })}
            </p>
          )}
        </>
      ) : (
        <>
          <Dumbbell className="text-primary size-8" aria-hidden />
          <h2 className={TITLE}>{t('appPages.today.workout.pickTitle')}</h2>
          {!readOnly && (
            <ul className="grid gap-2" aria-label={t('workout.plan.days')}>
              {plan.days.map((d) => (
                <li key={d.id}>
                  <ButtonLink
                    to={`${ROUTES.session}?dia=${d.id}`}
                    variant="secondary"
                    size="lg"
                    className="w-full justify-start"
                  >
                    <Play className="size-5" aria-hidden />
                    {t('appPages.today.workout.startNamed', { name: d.name })}
                  </ButtonLink>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <ButtonLink to={ROUTES.workout} variant="ghost" size="lg" className="w-full sm:w-fit">
        {t('appPages.today.openWorkout')}
      </ButtonLink>
    </Card>
  )
}
