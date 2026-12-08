import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { useToast } from '../../components/ui/toastContext'
import { errorMessage } from '../../features/auth/errors'
import {
  dietAdminApi,
  type Food,
  type FoodGroup,
  type MealTemplate,
  type MealTemplateMeal,
  type MealTemplateSlot,
} from '../../features/diet/dietApi'
import { ApiError } from '../../lib/api'
import { AdminPage, Loading } from './AdminParts'

const MEALS = ['3', '4', '5', '6'] as const
/** Same limit as App\Support\MealTemplateRules. */
const MAX_SLOTS = 8
const TEMPLATES_KEY = ['admin', 'meal-templates']

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const when = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : '')

/**
 * Admin → Moldes de refeição (SPEC 5.3 item 3, 6.5): one template per number of meals. Each meal
 * has a share of the day's calories and slots (a group plus an optional preferred food).
 */
export function AdminMealTemplatesPage() {
  const { t } = useTranslation()
  const templates = useQuery({ queryKey: TEMPLATES_KEY, queryFn: dietAdminApi.templates })
  const groups = useQuery({ queryKey: ['admin', 'food-groups'], queryFn: dietAdminApi.groups })
  const foods = useQuery({ queryKey: ['admin', 'foods'], queryFn: dietAdminApi.foods })
  const [meals, setMeals] = useState<(typeof MEALS)[number]>('5')
  const template = templates.data?.find((x) => x.meals_per_day === Number(meals))
  const error = templates.error ?? groups.error ?? foods.error

  return (
    <AdminPage title={t('admin.mealTemplates.title')} intro={t('admin.mealTemplates.intro')}>
      {error && <Alert tone="error">{errorMessage(error, t)}</Alert>}
      {!error && (!templates.data || !groups.data || !foods.data) && <Loading />}
      {templates.data && groups.data && foods.data && (
        <div className="grid gap-4">
          <Card>
            <SegmentedControl
              label={t('admin.mealTemplates.meals')}
              value={meals}
              onChange={setMeals}
              options={MEALS.map((m) => ({ value: m, label: m }))}
            />
          </Card>
          {template ? (
            <TemplateEditor
              key={`${template.meals_per_day}-${template.version}`}
              template={template}
              groups={groups.data}
              foods={foods.data}
            />
          ) : (
            <Alert tone="error">{t('admin.templates.missing')}</Alert>
          )}
        </div>
      )}
    </AdminPage>
  )
}

function TemplateEditor({
  template,
  groups,
  foods,
}: {
  template: MealTemplate
  groups: FoodGroup[]
  foods: Food[]
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [meals, setMeals] = useState<MealTemplateMeal[]>(() => structuredClone(template.meals))
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const changed = JSON.stringify(meals) !== JSON.stringify(template.meals)
  const total = meals.reduce((sum, m) => sum + (Number(m.kcal_pct) || 0), 0)
  const groupBySlug = new Map(groups.map((g) => [g.slug, g]))

  const updateMeal = (m: number, change: (meal: MealTemplateMeal) => MealTemplateMeal) =>
    setMeals((all) => all.map((meal, i) => (i === m ? change(meal) : meal)))
  const updateSlot = (m: number, s: number, change: Partial<MealTemplateSlot>) =>
    updateMeal(m, (meal) => ({
      ...meal,
      slots: meal.slots.map((x, i) => (i === s ? { ...x, ...change } : x)),
    }))

  const invalid = total !== 100 || meals.some((m) => !m.name.trim() || !(m.kcal_pct >= 1))

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (invalid) {
      setShowErrors(true)
      setError(total !== 100 ? t('admin.mealTemplates.pctTotal', { total }) : t('admin.templates.fixErrors'))
      return
    }
    setSaving(true)
    try {
      const res = await dietAdminApi.saveTemplate(template.meals_per_day, { meals })
      toast({ title: res.message })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: TEMPLATES_KEY }),
        queryClient.invalidateQueries({ queryKey: [...TEMPLATES_KEY, template.meals_per_day] }),
      ])
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (Object.values(err.errors)[0]?.[0] ?? errorMessage(err, t))
          : errorMessage(err, t),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} noValidate className="grid gap-4">
      <div className="grid gap-1">
        <h2 className="text-2xl font-extrabold uppercase italic">
          {t('admin.templates.version', { version: template.version })}
        </h2>
        <p className="text-muted text-sm">
          {template.author
            ? t('admin.templates.savedBy', { date: when(template.created_at), author: template.author })
            : t('admin.templates.initial', { date: when(template.created_at) })}
        </p>
        <p className="text-muted text-sm">{t('admin.mealTemplates.slotsHint')}</p>
        <p className={total === 100 ? 'text-muted text-sm' : 'text-danger text-sm font-semibold'}>
          {t('admin.mealTemplates.total', { total })}
        </p>
      </div>

      {meals.map((meal, m) => (
        <Card key={m} className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <Input
              label={t('admin.mealTemplates.mealName', { n: m + 1 })}
              value={meal.name}
              maxLength={40}
              onChange={(e) => updateMeal(m, (x) => ({ ...x, name: e.target.value }))}
              error={showErrors && !meal.name.trim() ? t('admin.templates.nameRequired') : undefined}
            />
            <Input
              label={t('admin.mealTemplates.pct')}
              inputMode="numeric"
              suffix="%"
              value={String(meal.kcal_pct || '')}
              onChange={(e) =>
                updateMeal(m, (x) => ({ ...x, kcal_pct: Number(e.target.value.replace(/\D/g, '')) }))
              }
              error={showErrors && !(meal.kcal_pct >= 1) ? t('admin.mealTemplates.pctRequired') : undefined}
            />
          </div>
          <ol
            className="grid gap-3"
            aria-label={t('admin.mealTemplates.slotsOf', { meal: meal.name || m + 1 })}
          >
            {meal.slots.map((slot, s) => {
              const group = groupBySlug.get(slot.group)
              const options = foods.filter((f) => f.slug && f.is_active && f.group_id === group?.id)
              return (
                <li
                  key={s}
                  className="bg-surface-2 grid gap-3 rounded-xl p-3 sm:grid-cols-[2rem_1fr_1fr_auto] sm:items-end"
                >
                  <span className="text-muted font-semibold sm:pb-3">{s + 1}.</span>
                  <Select
                    label={t('admin.mealTemplates.group')}
                    value={slot.group}
                    onChange={(e) => updateSlot(m, s, { group: e.target.value, food: null })}
                    options={groups.map((g) => ({
                      value: g.slug,
                      label: g.is_active ? g.name : `${g.name} (${t('admin.foods.inactive')})`,
                    }))}
                  />
                  <Select
                    label={t('admin.mealTemplates.food')}
                    value={slot.food ?? ''}
                    onChange={(e) => updateSlot(m, s, { food: e.target.value || null })}
                    options={[
                      { value: '', label: t('admin.mealTemplates.anyFood') },
                      ...options.map((f) => ({ value: f.slug as string, label: f.name })),
                    ]}
                  />
                  <Button
                    variant="ghost"
                    aria-label={t('admin.mealTemplates.removeSlot', { n: s + 1, meal: meal.name })}
                    disabled={meal.slots.length <= 1}
                    onClick={() => updateMeal(m, (x) => ({ ...x, slots: x.slots.filter((_, i) => i !== s) }))}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </li>
              )
            })}
          </ol>
          <Button
            variant="secondary"
            disabled={meal.slots.length >= MAX_SLOTS}
            onClick={() =>
              updateMeal(m, (x) => ({
                ...x,
                slots: [...x.slots, { group: groups[0]?.slug ?? '', food: null }],
              }))
            }
            className="justify-self-start"
          >
            <Plus className="size-4" aria-hidden />
            {t('admin.templates.addSlot')}
          </Button>
        </Card>
      ))}

      {error && <Alert tone="error">{error}</Alert>}

      <div className="bg-bg/95 sticky bottom-20 flex flex-col-reverse gap-3 py-2 backdrop-blur sm:flex-row sm:justify-between md:bottom-0">
        <Button variant="ghost" disabled={!changed} onClick={() => setMeals(structuredClone(template.meals))}>
          <RotateCcw className="size-4" aria-hidden />
          {t('admin.templates.discard')}
        </Button>
        <Button type="submit" size="lg" loading={saving} disabled={!changed} className="sm:min-w-48">
          {t('admin.templates.save')}
        </Button>
      </div>

      <History mealsPerDay={template.meals_per_day} />
    </form>
  )
}

function History({ mealsPerDay }: { mealsPerDay: number }) {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: [...TEMPLATES_KEY, mealsPerDay],
    queryFn: () => dietAdminApi.versions(mealsPerDay),
  })

  return (
    <Card className="grid gap-3">
      <CardTitle>{t('admin.templates.history')}</CardTitle>
      {query.isPending && <Loading />}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data && (
        <ul className="grid gap-2 text-sm" aria-label={t('admin.templates.history')}>
          {query.data.map((v) => (
            <li key={v.version} className="flex flex-wrap gap-x-2">
              <span className="font-semibold">{t('admin.templates.version', { version: v.version })}</span>
              <span className="text-muted">
                {v.author
                  ? t('admin.templates.savedBy', { date: when(v.created_at), author: v.author })
                  : t('admin.templates.initial', { date: when(v.created_at) })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
