import { Check, Utensils, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card, CardTitle } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { ROUTES } from '../../routes'
import { errorMessage } from '../auth/errors'
import { useMe } from '../auth/useAuth'
import { localDate } from '../workout/format'
import type { DietPlan, MealCheckStatus } from './dietApi'
import { dayOn, macrosLine, mealMacros } from './nutrition'
import { useCheckMeal, useCurrentDietPlan, useMealChecks } from './useDiet'

/**
 * SPEC 6.4 / 5.9: today's meals with "comi / não comi". Works offline (the answer is queued).
 * `compact` is the card on "Hoje": meal names and the foods in one line.
 */
export function MealChecklist({ plan, compact = false }: { plan: DietPlan; compact?: boolean }) {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const readOnly = Boolean(user?.impersonation)
  const [now] = useState(() => new Date())
  const date = localDate(now)
  const day = dayOn(plan, now)
  const { checks, isError, error } = useMealChecks()
  const check = useCheckMeal()
  if (!day) return null

  const statusOf = (mealId: number) =>
    checks?.find((c) => c.date === date && c.meal_id === mealId)?.status ?? null
  const eaten = day.meals.filter((m) => statusOf(m.id) === 'eaten').length

  return (
    <div className="grid gap-3">
      <p className="text-muted text-sm">
        {t('diet.today.progress', { eaten, count: day.meals.length })}
        {day.day_type !== 'all' && ` · ${t(`diet.dayType.${day.day_type}`)}`}
      </p>
      {isError && checks === undefined && <Alert tone="error">{errorMessage(error, t)}</Alert>}
      <ol className="grid gap-2" aria-label={t('diet.today.meals')}>
        {day.meals.map((meal) => {
          const status = statusOf(meal.id)
          const set = (value: MealCheckStatus) => void check(date, meal, status === value ? null : value)
          return (
            <li
              key={meal.id}
              className={cn(
                'bg-surface-2 grid gap-2 rounded-xl p-3 sm:flex sm:items-center sm:gap-3',
                status === 'eaten' && 'ring-success/40 ring-1 ring-inset',
              )}
            >
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-semibold">{meal.name}</span>
                <span className="text-muted truncate text-sm">
                  {meal.items.map((i) => i.food.name).join(' · ')}
                </span>
                {!compact && <span className="text-muted text-xs">{macrosLine(mealMacros(meal), t)}</span>}
              </div>
              {!readOnly && (
                <div className="grid grid-cols-2 gap-2 sm:flex">
                  <CheckButton
                    active={status === 'eaten'}
                    tone="success"
                    onClick={() => set('eaten')}
                    label={t('diet.today.eaten')}
                    aria={t('diet.today.eatenMeal', { meal: meal.name })}
                  />
                  <CheckButton
                    active={status === 'skipped'}
                    tone="danger"
                    onClick={() => set('skipped')}
                    label={t('diet.today.skipped')}
                    aria={t('diet.today.skippedMeal', { meal: meal.name })}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function CheckButton({
  active,
  tone,
  onClick,
  label,
  aria,
}: {
  active: boolean
  tone: 'success' | 'danger'
  onClick: () => void
  label: string
  aria: string
}) {
  const Icon = tone === 'success' ? Check : X
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={aria}
      className={cn(
        'inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors',
        active
          ? tone === 'success'
            ? 'bg-success text-on-primary'
            : 'bg-danger text-on-primary'
          : 'bg-surface text-text hover:bg-border',
      )}
    >
      <Icon className="size-4" aria-hidden />
      {label}
    </button>
  )
}

/** Dieta → Hoje. */
export function DietTodayTab() {
  const { t } = useTranslation()
  const query = useCurrentDietPlan()
  if (query.isPending) return <p className="text-muted">{t('appPages.loading')}</p>
  if (query.isError) return <Alert tone="error">{errorMessage(query.error, t)}</Alert>
  if (!query.plan) return <p className="text-muted">{t('diet.today.noPlan')}</p>
  return (
    <Card className="grid gap-3">
      <CardTitle>{t('diet.today.title')}</CardTitle>
      <MealChecklist plan={query.plan} />
    </Card>
  )
}

/** "Refeições do dia" on Hoje (SPEC 6.4); nothing until there is a diet plan. */
export function TodayMealsCard() {
  const { t } = useTranslation()
  const { plan } = useCurrentDietPlan()
  if (!plan) return null
  return (
    <Card className="grid gap-3">
      <div className="flex items-center gap-3">
        <Utensils className="text-primary size-7" aria-hidden />
        <CardTitle>{t('diet.today.cardTitle')}</CardTitle>
      </div>
      <MealChecklist plan={plan} compact />
      <ButtonLink to={ROUTES.diet} variant="ghost" className="sm:w-fit">
        {t('diet.today.openPlan')}
      </ButtonLink>
    </Card>
  )
}
