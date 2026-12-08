import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/toastContext'
import { errorMessage } from '../../features/auth/errors'
import { useMe } from '../../features/auth/useAuth'
import { dietApi, type Food, type OwnFoodInput } from '../../features/diet/dietApi'
import { macrosLine } from '../../features/diet/nutrition'
import { ApiError } from '../../lib/api'
import { parseDecimal, toDecimalInput } from '../../lib/units'
import { ROUTES } from '../../routes'

const KEY = ['diet', 'my-foods'] as const

/** SPEC 5.4: a person's own foods (label values), visible only to them, usable in the manual plan. */
export function MyFoodsPage() {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { data: user } = useMe()
  const readOnly = Boolean(user?.impersonation)
  const query = useQuery({ queryKey: KEY, queryFn: dietApi.myFoods })
  const [editing, setEditing] = useState<Food | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Food | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    document.title = `${t('diet.myFoods.title')} · ${t('app.name')}`
  }, [t])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: KEY })
    void queryClient.invalidateQueries({ queryKey: ['diet', 'foods'] })
  }

  const remove = async (food: Food) => {
    setBusy(true)
    try {
      await dietApi.deleteMyFood(food.id)
      toast({ title: t('diet.myFoods.deleted') })
      refresh()
      setDeleting(null)
    } catch (e) {
      toast({ title: errorMessage(e, t), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <ButtonLink to={ROUTES.diet} variant="ghost" className="w-fit">
        <ArrowLeft className="size-4" aria-hidden />
        {t('nav.diet')}
      </ButtonLink>
      <header className="grid gap-1">
        <h1 className="text-4xl font-extrabold uppercase italic">{t('diet.myFoods.title')}</h1>
        <p className="text-muted">{t('diet.myFoods.intro')}</p>
      </header>
      {!readOnly && (
        <Button size="lg" className="w-full sm:w-fit" onClick={() => setEditing('new')}>
          <Plus className="size-5" aria-hidden />
          {t('diet.myFoods.add')}
        </Button>
      )}
      {query.isPending && <p className="text-muted">{t('appPages.loading')}</p>}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data?.length === 0 && <p className="text-muted">{t('diet.myFoods.empty')}</p>}
      {query.data && query.data.length > 0 && (
        <ul className="grid gap-2" aria-label={t('diet.myFoods.title')}>
          {query.data.map((food) => (
            <li key={food.id}>
              <Card className="flex items-center gap-2 py-3">
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="font-semibold">{food.name}</span>
                  <span className="text-muted text-sm">
                    {t('diet.myFoods.per100', { line: macrosLine(food, t) })}
                  </span>
                </span>
                {!readOnly && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('diet.myFoods.edit', { name: food.name })}
                      onClick={() => setEditing(food)}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('diet.myFoods.delete', { name: food.name })}
                      onClick={() => setDeleting(food)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <OwnFoodModal
          food={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
      <Modal
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('diet.myFoods.deleteTitle')}
        description={t('diet.myFoods.deleteText', { name: deleting?.name ?? '' })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={busy} onClick={() => deleting && void remove(deleting)}>
              {t('diet.myFoods.deleteConfirm')}
            </Button>
          </>
        }
      />
    </div>
  )
}

const FIELDS = ['portion_g', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sodium_mg'] as const
type Field = (typeof FIELDS)[number]
const OPTIONAL: Field[] = ['fiber_g', 'sodium_mg']

/** The label values of one portion, back from the 100 g the API keeps. */
function initialValues(food: Food | null): Record<Field, string> {
  const portion = food?.label_portion_g ?? 100
  const of = (v: number | null) => (food && v !== null ? toDecimalInput((v * portion) / 100) : '')
  return {
    portion_g: food ? toDecimalInput(portion) : '',
    kcal: of(food?.kcal ?? null),
    protein_g: of(food?.protein_g ?? null),
    carbs_g: of(food?.carbs_g ?? null),
    fat_g: of(food?.fat_g ?? null),
    fiber_g: of(food?.fiber_g ?? null),
    sodium_mg: of(food?.sodium_mg ?? null),
  }
}

function OwnFoodModal({
  food,
  onClose,
  onSaved,
}: {
  food: Food | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [name, setName] = useState(food?.name ?? '')
  const [values, setValues] = useState(() => initialValues(food))
  const [errors, setErrors] = useState<Partial<Record<Field | 'name' | 'form', string>>>({})
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found: typeof errors = {}
    if (!name.trim()) found.name = t('diet.myFoods.nameRequired')
    const parsed = {} as Record<Field, number | null>
    for (const field of FIELDS) {
      const n = parseDecimal(values[field])
      if (n === null && !OPTIONAL.includes(field)) found[field] = t('diet.myFoods.valueRequired')
      else if (n !== null && n < 0) found[field] = t('diet.myFoods.valueRequired')
      parsed[field] = n
    }
    setErrors(found)
    if (Object.keys(found).length > 0) return

    const input: OwnFoodInput = {
      name: name.trim(),
      portion_g: parsed.portion_g as number,
      kcal: parsed.kcal as number,
      protein_g: parsed.protein_g as number,
      carbs_g: parsed.carbs_g as number,
      fat_g: parsed.fat_g as number,
      fiber_g: parsed.fiber_g,
      sodium_mg: parsed.sodium_mg,
    }
    setSaving(true)
    try {
      const res = food ? await dietApi.updateMyFood(food.id, input) : await dietApi.createMyFood(input)
      toast({ title: res.message })
      onSaved()
      onClose()
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.errors).length > 0) {
        const fieldErrors: typeof errors = {}
        for (const key of ['name', ...FIELDS] as const) {
          const message = err.field(key)
          if (message) fieldErrors[key] = message
        }
        if (Object.keys(fieldErrors).length === 0) fieldErrors.form = errorMessage(err, t)
        setErrors(fieldErrors)
      } else {
        setErrors({ form: errorMessage(err, t) })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t(food ? 'diet.myFoods.editTitle' : 'diet.myFoods.add')}
      description={t('diet.myFoods.formHint')}
    >
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Input
          label={t('diet.myFoods.name')}
          value={name}
          maxLength={120}
          error={errors.name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map((field) => (
            <Input
              key={field}
              label={t(`diet.myFoods.fields.${field}`)}
              inputMode="decimal"
              value={values[field]}
              suffix={field === 'kcal' ? 'kcal' : field === 'sodium_mg' ? 'mg' : 'g'}
              error={errors[field]}
              onChange={(e) => setValues({ ...values, [field]: e.target.value })}
            />
          ))}
        </div>
        {errors.form && <Alert tone="error">{errors.form}</Alert>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
