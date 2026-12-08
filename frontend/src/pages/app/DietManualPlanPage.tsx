import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { useToast } from '../../components/ui/toastContext'
import { errorMessage } from '../../features/auth/errors'
import { useMe } from '../../features/auth/useAuth'
import { DayTotals } from '../../features/diet/DietPlanTab'
import { dietApi, type DayType, type DietPlan, type Food, type Macros } from '../../features/diet/dietApi'
import { foodMacros, macrosLine, measureText, sumMacros } from '../../features/diet/nutrition'
import { useCurrentDietPlan, useSetDietPlan } from '../../features/diet/useDiet'
import { ApiError } from '../../lib/api'
import { parseDecimal, toDecimalInput } from '../../lib/units'
import { ROUTES } from '../../routes'

type DraftItem = { key: number; food: Food; grams: string }
type DraftMeal = { key: number; name: string; items: DraftItem[] }
type Split = 'single' | 'split'
type Draft = { split: Split; days: { all: DraftMeal[]; training: DraftMeal[]; rest: DraftMeal[] } }

let nextKey = 1
const key = () => nextKey++

const copyMeals = (meals: DraftMeal[]): DraftMeal[] =>
  meals.map((m) => ({ ...m, key: key(), items: m.items.map((i) => ({ ...i, key: key() })) }))

/** Starting point: the active plan (the manual one, or a copy of the generated one), or one empty meal. */
function initialDraft(plan: DietPlan | null, firstMeal: string): Draft {
  const empty = (): DraftMeal[] => [{ key: key(), name: firstMeal, items: [] }]
  if (!plan) return { split: 'single', days: { all: empty(), training: empty(), rest: empty() } }
  const meals = (type: DayType): DraftMeal[] => {
    const day = plan.days.find((d) => d.day_type === type)
    return day
      ? day.meals.map((m) => ({
          key: key(),
          name: m.name,
          items: m.items.map((i) => ({ key: key(), food: i.food, grams: toDecimalInput(i.grams) })),
        }))
      : empty()
  }
  const split = plan.days.some((d) => d.day_type === 'all') ? 'single' : 'split'
  const all = split === 'single' ? meals('all') : meals('training')
  return {
    split,
    days: {
      all,
      training: split === 'split' ? meals('training') : copyMeals(all),
      rest: split === 'split' ? meals('rest') : copyMeals(all),
    },
  }
}

/** Search ignoring case and accents ("feijao" finds "Feijão"). */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** SPEC 5.4 / phase 10.6: the manual diet plan, one day for every day or training + rest days. */
export function DietManualPlanPage() {
  const { t } = useTranslation()
  const current = useCurrentDietPlan()
  const targets = useQuery({ queryKey: ['diet', 'targets'], queryFn: dietApi.targets })
  const foods = useQuery({ queryKey: ['diet', 'foods'], queryFn: dietApi.foods })

  useEffect(() => {
    document.title = `${t('diet.manual.title')} · ${t('app.name')}`
  }, [t])

  const error = current.error ?? targets.error ?? foods.error
  const ready = current.data && targets.data !== undefined && foods.data

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <ButtonLink to={ROUTES.diet} variant="ghost" className="w-fit">
        <ArrowLeft className="size-4" aria-hidden />
        {t('nav.diet')}
      </ButtonLink>
      <header className="grid gap-1">
        <h1 className="text-4xl font-extrabold uppercase italic">{t('diet.manual.title')}</h1>
        <p className="text-muted">{t('diet.manual.intro')}</p>
      </header>
      {error && <Alert tone="error">{errorMessage(error, t)}</Alert>}
      {!error && !ready && <p className="text-muted">{t('appPages.loading')}</p>}
      {ready && (
        <Editor
          plan={current.plan}
          targets={targets.data ?? null}
          foods={foods.data}
          offline={current.offline}
        />
      )}
    </div>
  )
}

function Editor({
  plan,
  targets,
  foods,
  offline,
}: {
  plan: DietPlan | null
  targets: Awaited<ReturnType<typeof dietApi.targets>>
  foods: Food[]
  offline: boolean
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const navigate = useNavigate()
  const setPlan = useSetDietPlan()
  const { data: user } = useMe()
  const [draft, setDraft] = useState(() => initialDraft(plan, t('diet.manual.mealName', { n: 1 })))
  const [dayType, setDayType] = useState<DayType>(draft.split === 'single' ? 'all' : 'training')
  const [picking, setPicking] = useState<number | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const readOnly = Boolean(user?.impersonation)

  const meals = draft.days[dayType]
  const setMeals = (type: DayType, next: DraftMeal[]) =>
    setDraft((d) => ({ ...d, days: { ...d.days, [type]: next } }))
  const updateMeal = (mealKey: number, change: (m: DraftMeal) => DraftMeal) =>
    setMeals(
      dayType,
      meals.map((m) => (m.key === mealKey ? change(m) : m)),
    )

  const changeSplit = (split: Split) => {
    setDraft((d) =>
      split === 'split'
        ? { split, days: { ...d.days, training: copyMeals(d.days.all), rest: copyMeals(d.days.all) } }
        : { split, days: { ...d.days, all: copyMeals(d.days.training) } },
    )
    setDayType(split === 'single' ? 'all' : 'training')
  }

  const dayTypes: DayType[] = draft.split === 'single' ? ['all'] : ['training', 'rest']
  const gramsOf = (item: DraftItem) => parseDecimal(item.grams)
  const invalidGrams = (item: DraftItem) => {
    const g = gramsOf(item)
    return g === null || g < 1 || g > 2000
  }
  const mealTotals = (meal: DraftMeal): Macros =>
    sumMacros(meal.items.map((i) => foodMacros(i.food, invalidGrams(i) ? 0 : (gramsOf(i) as number))))
  const dayTarget = targets ? targets[dayType] : null

  const save = async () => {
    setShowErrors(true)
    setError(null)
    const bad = dayTypes.some((type) =>
      draft.days[type].some((m) => !m.name.trim() || m.items.length === 0 || m.items.some(invalidGrams)),
    )
    if (bad) {
      setError(t('diet.manual.fixErrors'))
      return
    }
    setSaving(true)
    try {
      const saved = await dietApi.saveManual({
        days: dayTypes.map((type) => ({
          day_type: type,
          meals: draft.days[type].map((m) => ({
            name: m.name.trim(),
            items: m.items.map((i) => ({ food_id: i.food.id, grams: gramsOf(i) as number })),
          })),
        })),
      })
      setPlan(saved)
      toast({ title: t('diet.manual.saved') })
      navigate(ROUTES.diet)
    } catch (e) {
      setError(
        e instanceof ApiError ? (Object.values(e.errors)[0]?.[0] ?? errorMessage(e, t)) : errorMessage(e, t),
      )
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-4">
      {offline && <Alert tone="warning">{t('diet.manual.offline')}</Alert>}
      {!targets && <Alert tone="info">{t('diet.manual.noTargets')}</Alert>}
      <SegmentedControl<Split>
        label={t('diet.manual.split')}
        value={draft.split}
        onChange={changeSplit}
        options={[
          { value: 'single', label: t('diet.manual.single') },
          { value: 'split', label: t('diet.manual.trainingRest') },
        ]}
      />
      {draft.split === 'split' && (
        <SegmentedControl<DayType>
          label={t('diet.plan.dayType')}
          value={dayType}
          onChange={setDayType}
          options={dayTypes.map((d) => ({ value: d, label: t(`diet.dayType.${d}`) }))}
        />
      )}
      <DayTotals targets={dayTarget} totals={sumMacros(meals.map(mealTotals))} />

      <ol className="grid gap-4" aria-label={t('diet.plan.meals')}>
        {meals.map((meal, index) => (
          <li key={meal.key}>
            <Card className="grid gap-3">
              <div className="flex items-end gap-2">
                <Input
                  label={t('diet.manual.mealLabel', { n: index + 1 })}
                  value={meal.name}
                  maxLength={40}
                  className="flex-1"
                  error={showErrors && !meal.name.trim() ? t('diet.manual.mealNameRequired') : undefined}
                  onChange={(e) => updateMeal(meal.key, (m) => ({ ...m, name: e.target.value }))}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={meals.length === 1}
                  aria-label={t('diet.manual.removeMeal', { name: meal.name || index + 1 })}
                  onClick={() =>
                    setMeals(
                      dayType,
                      meals.filter((m) => m.key !== meal.key),
                    )
                  }
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
              <p className="text-muted text-sm">{macrosLine(mealTotals(meal), t)}</p>
              {meal.items.length === 0 && showErrors && (
                <p className="text-danger text-sm">{t('diet.manual.mealEmpty')}</p>
              )}
              <ul className="grid gap-2" aria-label={t('diet.plan.foodsOf', { meal: meal.name })}>
                {meal.items.map((item) => {
                  const grams = gramsOf(item)
                  const measure = grams !== null && !invalidGrams(item) ? measureText(item.food, grams) : null
                  return (
                    <li key={item.key} className="bg-surface-2 flex items-start gap-2 rounded-xl p-3">
                      <div className="grid min-w-0 flex-1 gap-2">
                        <span className="font-semibold">
                          {item.food.name}
                          {item.food.is_own && (
                            <span className="text-muted ml-2 text-xs font-normal">
                              {t('diet.manual.own')}
                            </span>
                          )}
                        </span>
                        <Input
                          label={t('diet.manual.grams', { name: item.food.name })}
                          inputMode="decimal"
                          suffix="g"
                          value={item.grams}
                          hint={measure ?? undefined}
                          error={showErrors && invalidGrams(item) ? t('diet.manual.gramsError') : undefined}
                          onChange={(e) =>
                            updateMeal(meal.key, (m) => ({
                              ...m,
                              items: m.items.map((i) =>
                                i.key === item.key ? { ...i, grams: e.target.value } : i,
                              ),
                            }))
                          }
                        />
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('diet.manual.removeFood', { name: item.food.name })}
                        onClick={() =>
                          updateMeal(meal.key, (m) => ({
                            ...m,
                            items: m.items.filter((i) => i.key !== item.key),
                          }))
                        }
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </li>
                  )
                })}
              </ul>
              <Button variant="secondary" onClick={() => setPicking(meal.key)} className="sm:w-fit">
                <Plus className="size-4" aria-hidden />
                {t('diet.manual.addFood')}
              </Button>
            </Card>
          </li>
        ))}
      </ol>
      <Button
        variant="secondary"
        size="lg"
        disabled={meals.length >= 8}
        className="sm:w-fit"
        onClick={() =>
          setMeals(dayType, [
            ...meals,
            { key: key(), name: t('diet.manual.mealName', { n: meals.length + 1 }), items: [] },
          ])
        }
      >
        <Plus className="size-5" aria-hidden />
        {t('diet.manual.addMeal')}
      </Button>

      {error && <Alert tone="error">{error}</Alert>}
      {!readOnly && (
        <Button size="lg" onClick={save} loading={saving} disabled={offline} className="sm:w-fit sm:min-w-56">
          {t('diet.manual.save')}
        </Button>
      )}

      {picking !== null && (
        <FoodPicker
          foods={foods}
          onClose={() => setPicking(null)}
          onPick={(food) => {
            const grams = food.portion_g ?? food.label_portion_g ?? 100
            updateMeal(picking, (m) => ({
              ...m,
              items: [...m.items, { key: key(), food, grams: toDecimalInput(grams) }],
            }))
            setPicking(null)
          }}
        />
      )}
    </div>
  )
}

/** Any food of the base or the person's own, searched on the device. */
function FoodPicker({
  foods,
  onPick,
  onClose,
}: {
  foods: Food[]
  onPick: (f: Food) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const results = useMemo(() => {
    const words = fold(search).split(/\s+/).filter(Boolean)
    const matches = foods.filter((f) => words.every((w) => fold(f.name).includes(w)))
    // Own foods first, then the base.
    return [...matches.filter((f) => f.is_own), ...matches.filter((f) => !f.is_own)].slice(0, 40)
  }, [foods, search])

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('diet.manual.pickTitle')}>
      <Input
        label={t('diet.manual.search')}
        value={search}
        suffix={<Search className="size-4" aria-hidden />}
        onChange={(e) => setSearch(e.target.value)}
      />
      <p className="text-muted text-sm">
        {t('diet.manual.pickHint')}{' '}
        <Link to={ROUTES.myFoods} className="text-primary font-semibold underline">
          {t('diet.myFoods.title')}
        </Link>
      </p>
      {results.length === 0 && <p className="text-muted">{t('diet.manual.noResults')}</p>}
      <ul className="grid max-h-[50vh] gap-2 overflow-y-auto" aria-label={t('diet.manual.results')}>
        {results.map((food) => (
          <li key={food.id}>
            <button
              type="button"
              onClick={() => onPick(food)}
              className="bg-surface-2 hover:ring-primary grid min-h-11 w-full gap-0.5 rounded-xl p-3 text-left ring-1 ring-transparent transition-shadow"
            >
              <span className="font-semibold">
                {food.name}
                {food.is_own && (
                  <span className="text-muted ml-2 text-xs font-normal">{t('diet.manual.own')}</span>
                )}
              </span>
              <span className="text-muted text-xs">
                {t('diet.myFoods.per100', { line: macrosLine(food, t) })}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
