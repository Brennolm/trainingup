import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { useToast } from '../../components/ui/toastContext'
import { errorMessage } from '../../features/auth/errors'
import { useMe } from '../../features/auth/useAuth'
import { DietPlanView } from '../../features/diet/DietPlanTab'
import { dietApi } from '../../features/diet/dietApi'
import { formatNumber } from '../../features/diet/nutrition'
import { useSetDietPlan } from '../../features/diet/useDiet'
import { PlanView } from '../../features/workout/PlanTab'
import { useSetPlan } from '../../features/workout/usePlan'
import { workoutPlansApi } from '../../features/workout/workoutPlansApi'
import { ROUTES } from '../../routes'

const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
const formatDate = (iso: string) => dateFormat.format(new Date(iso))

type Kind = 'workout' | 'diet'

function Page({ back, title, children }: { back: string; title: string; children: ReactNode }) {
  const { t } = useTranslation()
  useEffect(() => {
    document.title = `${title} · ${t('app.name')}`
  }, [t, title])
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <Link to={back} className="text-muted hover:text-text flex h-11 w-fit items-center gap-2 font-semibold">
        <ArrowLeft className="size-5" aria-hidden />
        {t('planHistory.back')}
      </Link>
      <h1 className="text-4xl font-extrabold uppercase italic">{title}</h1>
      {children}
    </div>
  )
}

function ActiveBadge() {
  const { t } = useTranslation()
  return (
    <span className="bg-primary text-on-primary rounded-full px-3 py-1 text-xs font-bold uppercase">
      {t('planHistory.active')}
    </span>
  )
}

/** One row of the list: date, kind of plan, a summary line, "Em uso". */
function HistoryRow({
  to,
  source,
  createdAt,
  active,
  summary,
}: {
  to: string
  source: 'generated' | 'manual'
  createdAt: string
  active: boolean
  summary: string
}) {
  const { t } = useTranslation()
  return (
    <Link
      to={to}
      className="bg-surface ring-border hover:ring-muted flex min-h-11 items-center gap-3 rounded-2xl p-4 ring-1 transition-shadow ring-inset"
    >
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-bold">{formatDate(createdAt)}</span>
          {active && <ActiveBadge />}
        </span>
        <span className="text-muted text-xs font-semibold tracking-wider uppercase">
          {t(`planHistory.source.${source}`)}
        </span>
        <span className="text-muted truncate text-sm">{summary}</span>
      </span>
      <ChevronRight className="text-muted size-5 shrink-0" aria-hidden />
    </Link>
  )
}

function List({
  isPending,
  error,
  empty,
  children,
}: {
  isPending: boolean
  error: unknown
  empty: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  if (isPending) return <p className="text-muted">{t('appPages.loading')}</p>
  if (error) return <Alert tone="error">{errorMessage(error, t)}</Alert>
  if (empty) return <p className="text-muted">{t('planHistory.empty')}</p>
  return (
    <>
      <p className="text-muted">{t('planHistory.intro')}</p>
      <ul className="grid gap-3">{children}</ul>
    </>
  )
}

/** Treino → Planos anteriores (SPEC 5.10): every workout plan, newest first. */
export function WorkoutPlansPage() {
  const { t } = useTranslation()
  const query = useQuery({ queryKey: ['plan-history', 'workout'], queryFn: workoutPlansApi.history })
  return (
    <Page back={ROUTES.workout} title={t('planHistory.workoutTitle')}>
      <List isPending={query.isPending} error={query.error} empty={query.data?.length === 0}>
        {query.data?.map((p) => (
          <li key={p.id}>
            <HistoryRow
              to={`${ROUTES.workoutPlans}/${p.id}`}
              source={p.source}
              createdAt={p.created_at}
              active={p.is_active}
              summary={`${t('workout.plan.perWeek', { count: p.days_count })} · ${p.day_names.join(', ')}`}
            />
          </li>
        ))}
      </List>
    </Page>
  )
}

/** Dieta → Planos anteriores (SPEC 5.10): every diet plan, newest first. */
export function DietPlansPage() {
  const { t } = useTranslation()
  const query = useQuery({ queryKey: ['plan-history', 'diet'], queryFn: dietApi.history })
  return (
    <Page back={ROUTES.diet} title={t('planHistory.dietTitle')}>
      <List isPending={query.isPending} error={query.error} empty={query.data?.length === 0}>
        {query.data?.map((p) => (
          <li key={p.id}>
            <HistoryRow
              to={`${ROUTES.dietPlans}/${p.id}`}
              source={p.source}
              createdAt={p.created_at}
              active={p.is_active}
              summary={p.days
                .map((d) =>
                  [
                    p.days.length > 1 ? t(`diet.dayType.${d.day_type}`) : null,
                    d.kcal !== null ? `${formatNumber(d.kcal)} kcal` : null,
                    t('planHistory.meals', { count: d.meals_count }),
                  ]
                    .filter(Boolean)
                    .join(' · '),
                )
                .join(' | ')}
            />
          </li>
        ))}
      </List>
    </Page>
  )
}

/** The header of an old plan: date, kind and "Usar este plano" (Brenno: going back is allowed). */
function DetailHeader({
  kind,
  source,
  createdAt,
  active,
  onUse,
}: {
  kind: Kind
  source: 'generated' | 'manual'
  createdAt: string
  active: boolean
  onUse: () => Promise<void>
}) {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const [loading, setLoading] = useState(false)
  const use = async () => {
    setLoading(true)
    try {
      await onUse()
    } finally {
      setLoading(false)
    }
  }
  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid gap-1">
          <p className="text-muted text-xs font-semibold tracking-wider uppercase">
            {t(`planHistory.source.${source}`)}
          </p>
          <CardTitle>{t('planHistory.createdAt', { date: formatDate(createdAt) })}</CardTitle>
        </div>
        {active && <ActiveBadge />}
      </div>
      {!active && <p className="text-muted text-sm">{t(`planHistory.oldText.${kind}`)}</p>}
      {!active && !user?.impersonation && (
        <Button size="lg" onClick={use} loading={loading} className="sm:w-fit">
          {t('planHistory.use')}
        </Button>
      )}
    </Card>
  )
}

function useId() {
  const { id } = useParams()
  const n = Number(id)
  return Number.isInteger(n) && n > 0 ? n : null
}

export function WorkoutPlanDetailPage() {
  const { t } = useTranslation()
  const id = useId()
  const navigate = useNavigate()
  const toast = useToast()
  const setPlan = useSetPlan()
  const query = useQuery({
    queryKey: ['plan-history', 'workout', id],
    queryFn: () => workoutPlansApi.show(id as number),
    enabled: id !== null,
  })

  const use = async () => {
    try {
      setPlan(await workoutPlansApi.activate(id as number))
      toast({ title: t('planHistory.used') })
      void navigate(ROUTES.workout)
    } catch (e) {
      toast({ title: errorMessage(e, t), tone: 'error' })
    }
  }

  return (
    <Page back={ROUTES.workoutPlans} title={t('planHistory.workoutDetail')}>
      {id === null || query.isError ? (
        <Alert tone="error">{query.isError ? errorMessage(query.error, t) : t('planHistory.notFound')}</Alert>
      ) : !query.data ? (
        <p className="text-muted">{t('appPages.loading')}</p>
      ) : (
        <>
          <DetailHeader
            kind="workout"
            source={query.data.source}
            createdAt={query.data.created_at}
            active={query.data.is_active}
            onUse={use}
          />
          <PlanView plan={query.data} offline={false} archived />
        </>
      )}
    </Page>
  )
}

export function DietPlanDetailPage() {
  const { t } = useTranslation()
  const id = useId()
  const navigate = useNavigate()
  const toast = useToast()
  const setPlan = useSetDietPlan()
  const query = useQuery({
    queryKey: ['plan-history', 'diet', id],
    queryFn: () => dietApi.show(id as number),
    enabled: id !== null,
  })

  const use = async () => {
    try {
      setPlan(await dietApi.activate(id as number))
      toast({ title: t('planHistory.used') })
      void navigate(ROUTES.diet)
    } catch (e) {
      toast({ title: errorMessage(e, t), tone: 'error' })
    }
  }

  return (
    <Page back={ROUTES.dietPlans} title={t('planHistory.dietDetail')}>
      {id === null || query.isError ? (
        <Alert tone="error">{query.isError ? errorMessage(query.error, t) : t('planHistory.notFound')}</Alert>
      ) : !query.data ? (
        <p className="text-muted">{t('appPages.loading')}</p>
      ) : (
        <>
          <DetailHeader
            kind="diet"
            source={query.data.source}
            createdAt={query.data.created_at}
            active={query.data.is_active}
            onUse={use}
          />
          <DietPlanView plan={query.data} offline={false} archived />
        </>
      )}
    </Page>
  )
}
