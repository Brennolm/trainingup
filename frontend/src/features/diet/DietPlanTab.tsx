import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Apple, CloudOff, History, Pencil, Sparkles, Utensils } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card, CardTitle } from '../../components/ui/Card'
import { Modal } from '../../components/ui/Modal'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { useToast } from '../../components/ui/toastContext'
import { ApiError } from '../../lib/api'
import { formatWeight } from '../../lib/units'
import { ROUTES } from '../../routes'
import { errorMessage } from '../auth/errors'
import { useMe } from '../auth/useAuth'
import { BlockedNotice } from '../questionnaire/BlockedNotice'
import { SECTION_SLUGS } from '../questionnaire/options'
import { useQuestionnaire } from '../questionnaire/questionnaireApi'
import { PendingSyncNotice } from '../workout/PendingSyncNotice'
import {
  dietApi,
  type DayType,
  type DietCalculation,
  type DietPlan,
  type DietPlanItem,
  type DietPlanMeal,
} from './dietApi'
import { dayMacros, dayTypeOn, formatNumber, itemMacros, macrosLine, mealMacros, quantity } from './nutrition'
import { useCurrentDietPlan, useSetDietPlan } from './useDiet'

/** Dieta → Meu plano (SPEC 6.4, phases 10.4–10.6). */
export function DietPlanTab() {
  const { t } = useTranslation()
  const query = useCurrentDietPlan()

  return (
    <div className="grid gap-4">
      <PendingSyncNotice />
      {query.isPending && <p className="text-muted">{t('appPages.loading')}</p>}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data &&
        (query.plan ? <DietPlanView plan={query.plan} offline={query.offline} /> : <NoDietPlan />)}
    </div>
  )
}

/** No plan yet: generate one from the questionnaire, or build the manual plan. */
export function NoDietPlan() {
  const { t } = useTranslation()
  const { data } = useQuestionnaire()
  const setPlan = useSetDietPlan()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const q = data?.data
  const completed = q?.completed_at != null

  const generate = async () => {
    setLoading(true)
    setError(null)
    try {
      setPlan(await dietApi.generate())
    } catch (e) {
      setError(e)
      setLoading(false)
    }
  }
  const incomplete = error instanceof ApiError && error.code === 'questionnaire_incomplete'

  return (
    <Card className="grid gap-4">
      <Utensils className="text-primary size-8" aria-hidden />
      <h2 className="text-2xl font-extrabold uppercase italic">{t('diet.plan.emptyTitle')}</h2>
      {q?.blocked ? (
        <BlockedNotice showRectify={false} />
      ) : completed ? (
        <>
          <p className="text-muted">{t('diet.plan.emptyGenerate')}</p>
          {error != null && <Alert tone="error">{errorMessage(error, t)}</Alert>}
          {incomplete && (
            <ButtonLink
              to={`${ROUTES.myData}/${SECTION_SLUGS.diet}`}
              variant="secondary"
              size="lg"
              className="sm:w-fit"
            >
              {t('diet.plan.answerDiet')}
            </ButtonLink>
          )}
          <Button size="lg" onClick={generate} loading={loading} className="sm:w-fit">
            <Sparkles className="size-5" aria-hidden />
            {t('diet.plan.generate')}
          </Button>
        </>
      ) : (
        <>
          <p className="text-muted">{t('diet.plan.emptyQuestionnaire')}</p>
          <ButtonLink to={ROUTES.questionnaire} size="lg" className="sm:w-fit">
            {t('workout.plan.answerQuestionnaire')}
          </ButtonLink>
        </>
      )}
      <ButtonLink to={ROUTES.dietManual} variant="ghost" size="lg" className="sm:w-fit">
        <Pencil className="size-4" aria-hidden />
        {t('diet.plan.buildManual')}
      </ButtonLink>
    </Card>
  )
}

/** The plan. `archived`: an old plan of the history, read-only (no header, no swaps). */
export function DietPlanView({
  plan,
  offline,
  archived = false,
}: {
  plan: DietPlan
  offline: boolean
  archived?: boolean
}) {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const readOnly = Boolean(user?.impersonation) || archived
  const [dayType, setDayType] = useState<DayType>(() => dayTypeOn(plan, new Date()))
  const day = plan.days.find((d) => d.day_type === dayType) ?? plan.days[0]
  const canSwap = plan.source === 'generated' && !offline && !readOnly

  return (
    <div className="grid gap-4">
      {offline && (
        <Alert tone="warning">
          <span className="inline-flex items-center gap-2">
            <CloudOff className="size-4" aria-hidden />
            {t('diet.plan.offline')}
          </span>
        </Alert>
      )}
      {!archived && <PlanHeader plan={plan} offline={offline} readOnly={readOnly} />}
      {plan.days.length > 1 && (
        <SegmentedControl<DayType>
          label={t('diet.plan.dayType')}
          value={day.day_type}
          onChange={setDayType}
          options={plan.days.map((d) => ({ value: d.day_type, label: t(`diet.dayType.${d.day_type}`) }))}
        />
      )}
      {plan.days.length > 1 && (
        <p className="text-muted -mt-2 text-sm">
          {t('diet.plan.trainingDays', {
            days:
              plan.training_weekdays.map((d) => t(`questionnaire.options.weekday.${d}`)).join(', ') || '—',
          })}
        </p>
      )}
      <DayTotals targets={day.targets} totals={dayMacros(day)} />
      <ol className="grid gap-4" aria-label={t('diet.plan.meals')}>
        {day.meals.map((meal) => (
          <li key={meal.id}>
            <MealCard meal={meal} canSwap={canSwap} />
          </li>
        ))}
      </ol>
      {plan.calculation && <CalculationCard calculation={plan.calculation} />}
    </div>
  )
}

/** Which plan is in use, switching to the other one, the manual plan and the person's own foods. */
function PlanHeader({ plan, offline, readOnly }: { plan: DietPlan; offline: boolean; readOnly: boolean }) {
  const { t } = useTranslation()
  const toast = useToast()
  const setPlan = useSetDietPlan()
  const [busy, setBusy] = useState(false)
  const list = useQuery({ queryKey: ['diet', 'plan', 'list'], queryFn: dietApi.list, enabled: !offline })
  const other = list.data?.find((p) => p.source !== plan.source)

  const run = async (action: () => Promise<DietPlan>, done: string) => {
    setBusy(true)
    try {
      setPlan(await action())
      toast({ title: done })
    } catch (e) {
      toast({ title: errorMessage(e, t), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="grid gap-3">
      <div className="grid gap-1">
        <p className="text-muted text-xs font-semibold tracking-wider uppercase">
          {t(`diet.plan.source.${plan.source}`)}
        </p>
        <p className="font-semibold">
          {t(plan.days.length > 1 ? 'diet.plan.splitTrainingRest' : 'diet.plan.splitSingle')}
        </p>
      </div>
      {!readOnly && !offline && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {other && (
            <Button
              variant="secondary"
              onClick={() => run(() => dietApi.activate(other.id), t('diet.plan.switched'))}
              loading={busy}
            >
              <ArrowLeftRight className="size-4" aria-hidden />
              {t(`diet.plan.use.${other.source}`)}
            </Button>
          )}
          {plan.source === 'generated' && (
            <Button
              variant="ghost"
              onClick={() => run(dietApi.generate, t('diet.plan.regenerated'))}
              disabled={busy}
            >
              <Sparkles className="size-4" aria-hidden />
              {t('diet.plan.regenerate')}
            </Button>
          )}
          <ButtonLink to={ROUTES.dietManual} variant="ghost">
            <Pencil className="size-4" aria-hidden />
            {t(plan.source === 'manual' ? 'diet.plan.editManual' : 'diet.plan.copyToManual')}
          </ButtonLink>
          <ButtonLink to={ROUTES.myFoods} variant="ghost">
            <Apple className="size-4" aria-hidden />
            {t('diet.myFoods.title')}
          </ButtonLink>
        </div>
      )}
      {!offline && (
        <ButtonLink to={ROUTES.dietPlans} variant="ghost" className="sm:w-fit">
          <History className="size-4" aria-hidden />
          {t('planHistory.link')}
        </ButtonLink>
      )}
    </Card>
  )
}

/** The day's total next to its targets (no targets: manual plan of someone without answers). */
export function DayTotals({
  targets,
  totals,
}: {
  targets: DietPlan['days'][number]['targets']
  totals: ReturnType<typeof dayMacros>
}) {
  const { t } = useTranslation()
  const rows = [
    { key: 'kcal', unit: 'kcal' },
    { key: 'protein_g', unit: 'g' },
    { key: 'carbs_g', unit: 'g' },
    { key: 'fat_g', unit: 'g' },
  ] as const
  return (
    <Card className="grid gap-3">
      <CardTitle>{t('diet.plan.dayTotal')}</CardTitle>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {rows.map(({ key, unit }) => (
          <div key={key} className="bg-surface-2 grid gap-0.5 rounded-xl p-3">
            <dt className="text-muted text-xs font-semibold tracking-wider uppercase">
              {t(`diet.macros.${key}`)}
            </dt>
            <dd className="text-lg font-bold">
              {formatNumber(totals[key])} {unit}
            </dd>
            {targets && (
              <dd className="text-muted text-xs">
                {t('diet.plan.target', { value: `${formatNumber(targets[key])} ${unit}` })}
              </dd>
            )}
          </div>
        ))}
      </dl>
    </Card>
  )
}

function MealCard({ meal, canSwap }: { meal: DietPlanMeal; canSwap: boolean }) {
  const { t } = useTranslation()
  const [swapping, setSwapping] = useState<DietPlanItem | null>(null)
  return (
    <Card className="grid gap-3">
      <div className="grid gap-0.5">
        <CardTitle>{meal.name}</CardTitle>
        <p className="text-muted text-sm">{macrosLine(mealMacros(meal), t)}</p>
      </div>
      <ul className="grid gap-2" aria-label={t('diet.plan.foodsOf', { meal: meal.name })}>
        {meal.items.map((item) => (
          <li key={item.id} className="bg-surface-2 flex items-center gap-3 rounded-xl p-3">
            <div className="grid min-w-0 flex-1 gap-0.5">
              <span className="font-semibold">{item.food.name}</span>
              <span className="text-muted text-sm">{quantity(item.food, item.grams)}</span>
              <span className="text-muted text-xs">{macrosLine(itemMacros(item), t)}</span>
            </div>
            {canSwap && item.group_id !== null && (
              <Button
                variant="ghost"
                onClick={() => setSwapping(item)}
                aria-label={t('diet.plan.swapFood', { name: item.food.name })}
              >
                <ArrowLeftRight className="size-4" aria-hidden />
                <span className="hidden sm:inline">{t('workout.plan.swap')}</span>
              </Button>
            )}
          </li>
        ))}
      </ul>
      {swapping && <SwapModal item={swapping} onClose={() => setSwapping(null)} />}
    </Card>
  )
}

/** SPEC 5.3 item 7: foods of the same group, with the quantity of equal calories. */
function SwapModal({ item, onClose }: { item: DietPlanItem; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const setPlan = useSetDietPlan()
  const [saving, setSaving] = useState<number | null>(null)
  const options = useQuery({
    queryKey: ['diet', 'alternatives', item.id],
    queryFn: () => dietApi.alternatives(item.id),
  })

  const choose = async (foodId: number) => {
    setSaving(foodId)
    try {
      setPlan(await dietApi.swap(item.id, foodId))
      toast({ title: t('diet.plan.swapped') })
      onClose()
    } catch (e) {
      toast({ title: errorMessage(e, t), tone: 'error' })
      setSaving(null)
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('diet.plan.swapTitle')}
      description={t('diet.plan.swapText', { name: item.food.name, group: item.group_name ?? '' })}
    >
      {options.isPending && <p className="text-muted">{t('appPages.loading')}</p>}
      {options.isError && <Alert tone="error">{errorMessage(options.error, t)}</Alert>}
      {options.data?.length === 0 && <p className="text-muted">{t('diet.plan.swapNone')}</p>}
      {options.data && options.data.length > 0 && (
        <ul className="grid gap-2">
          {options.data.map((o) => (
            <li key={o.food.id}>
              <button
                type="button"
                onClick={() => choose(o.food.id)}
                disabled={saving !== null}
                className="bg-surface-2 hover:ring-primary grid min-h-11 w-full gap-0.5 rounded-xl p-3 text-left ring-1 ring-transparent transition-shadow disabled:opacity-60"
              >
                <span className="font-semibold">{o.food.name}</span>
                <span className="text-muted text-sm">{quantity(o.food, o.grams)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

/** SPEC 5.2, shown so the person sees where the numbers come from. */
function CalculationCard({ calculation: c }: { calculation: DietCalculation }) {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const unit = user?.preferences.weight_unit ?? 'kg'
  const pct = new Intl.NumberFormat('pt-BR', { signDisplay: 'exceptZero', maximumFractionDigits: 1 }).format(
    c.goal_pct,
  )
  return (
    <Card className="grid gap-3">
      <CardTitle>{t('diet.calc.title')}</CardTitle>
      <ul className="text-muted grid gap-1 text-sm">
        <li>
          {c.bmr_weight_kg !== undefined && c.bmi >= 30
            ? t('diet.calc.bmrAdjusted', {
                kcal: formatNumber(c.bmr),
                weight: formatWeight(c.bmr_weight_kg, unit),
              })
            : t('diet.calc.bmr', { kcal: formatNumber(c.bmr) })}
        </li>
        <li>
          {t('diet.calc.tdee', {
            kcal: formatNumber(c.tdee),
            factor: new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(c.activity_factor),
          })}
        </li>
        <li>{t('diet.calc.goal', { pct, kcal: formatNumber(c.kcal) })}</li>
        <li>
          {t('diet.calc.protein', {
            g: c.protein_g,
            perKg: new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(c.protein_g_per_kg),
          })}
        </li>
        {c.bmi >= 30 && (
          <li>
            {t('diet.calc.reference', {
              bmi: new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(c.bmi),
              weight: formatWeight(c.reference_weight_kg, unit),
            })}
          </li>
        )}
        {c.limited_by && (
          <li className="text-text font-semibold">{t(`diet.calc.limited.${c.limited_by}`)}</li>
        )}
      </ul>
      <p className="text-muted text-xs">{t('legal.disclaimer')}</p>
    </Card>
  )
}
