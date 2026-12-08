import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Pencil, Plus, Search } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Checkbox } from '../../components/ui/Checkbox'
import { MultiChoice } from '../../components/ui/ChoiceGroup'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { Tabs } from '../../components/ui/Tabs'
import { useToast } from '../../components/ui/toastContext'
import { errorMessage } from '../../features/auth/errors'
import {
  dietAdminApi,
  FOOD_CONTAINS,
  type AdminFoodInput,
  type Food,
  type FoodContains,
  type FoodGroup,
  type FoodGroupRole,
} from '../../features/diet/dietApi'
import { macrosLine } from '../../features/diet/nutrition'
import { ApiError } from '../../lib/api'
import { parseDecimal, toDecimalInput } from '../../lib/units'
import { AdminPage, Badge, Loading } from './AdminParts'

const FOODS_KEY = ['admin', 'foods'] as const
const GROUPS_KEY = ['admin', 'food-groups'] as const
const ROLES: FoodGroupRole[] = ['carb', 'protein', 'fixed']
/** The list shows this many at a time; the search narrows it down. */
const SHOWN = 50

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Admin → Alimentos (SPEC 5.3/6.5): the food base (TACO + admin) and the equivalence groups. */
export function AdminFoodsPage() {
  const { t } = useTranslation()
  return (
    <AdminPage title={t('admin.foods.title')} intro={t('admin.foods.intro')}>
      <Tabs
        items={[
          { value: 'foods', label: t('admin.foods.tabFoods'), content: <FoodsTab /> },
          { value: 'groups', label: t('admin.foods.tabGroups'), content: <GroupsTab /> },
        ]}
      />
    </AdminPage>
  )
}

function FoodsTab() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const foods = useQuery({ queryKey: FOODS_KEY, queryFn: dietAdminApi.foods })
  const groups = useQuery({ queryKey: GROUPS_KEY, queryFn: dietAdminApi.groups })
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('')
  const [editing, setEditing] = useState<Food | 'new' | null>(null)

  const filtered = useMemo(() => {
    const words = fold(search).split(/\s+/).filter(Boolean)
    return (foods.data ?? []).filter(
      (f) =>
        words.every((w) => fold(f.name).includes(w)) &&
        (group === '' || (group === 'none' ? f.group_id === null : f.group_id === Number(group))),
    )
  }, [foods.data, search, group])
  const groupName = (id: number | null) => groups.data?.find((g) => g.id === id)?.name

  if (foods.isPending || groups.isPending) return <Loading />
  if (foods.isError || groups.isError)
    return <Alert tone="error">{errorMessage(foods.error ?? groups.error, t)}</Alert>

  return (
    <div className="grid gap-4">
      <Button size="lg" className="w-full sm:w-fit" onClick={() => setEditing('new')}>
        <Plus className="size-5" aria-hidden />
        {t('admin.foods.add')}
      </Button>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={t('admin.foods.search')}
          value={search}
          suffix={<Search className="size-4" aria-hidden />}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          label={t('admin.foods.group')}
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          options={[
            { value: '', label: t('admin.foods.allGroups') },
            { value: 'none', label: t('admin.foods.noGroup') },
            ...groups.data.map((g) => ({ value: String(g.id), label: g.name })),
          ]}
        />
      </div>
      <p className="text-muted text-sm">
        {filtered.length > SHOWN
          ? t('admin.foods.showing', { shown: SHOWN, total: filtered.length })
          : t('admin.foods.count', { count: filtered.length })}
      </p>
      <ul className="grid gap-2" aria-label={t('admin.foods.tabFoods')}>
        {filtered.slice(0, SHOWN).map((food) => (
          <li key={food.id}>
            <Card className="flex items-center gap-2 py-3">
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  {food.name}
                  <Badge muted>{t(`admin.foods.source.${food.source}`)}</Badge>
                  {food.group_id !== null && <Badge>{groupName(food.group_id) ?? ''}</Badge>}
                  {!food.is_active && <Badge muted>{t('admin.foods.inactive')}</Badge>}
                </span>
                <span className="text-muted text-sm">
                  {t('diet.myFoods.per100', { line: macrosLine(food, t) })}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('admin.foods.edit', { name: food.name })}
                onClick={() => setEditing(food)}
              >
                <Pencil className="size-4" aria-hidden />
              </Button>
            </Card>
          </li>
        ))}
      </ul>
      {editing && (
        <FoodModal
          food={editing === 'new' ? null : editing}
          groups={groups.data}
          onClose={() => setEditing(null)}
          onSaved={() => void queryClient.invalidateQueries({ queryKey: FOODS_KEY })}
        />
      )}
    </div>
  )
}

const NUMBERS = [
  'kcal',
  'protein_g',
  'fat_g',
  'carbs_g',
  'fiber_g',
  'sodium_mg',
  'portion_g',
  'measure_g',
  'raw_factor',
  'sort_order',
] as const
type NumberField = (typeof NUMBERS)[number]
const REQUIRED: NumberField[] = ['kcal', 'protein_g', 'fat_g', 'carbs_g', 'sort_order']
type Errors = Partial<Record<NumberField | 'name' | 'measure' | 'measure_plural' | 'form', string>>

function FoodModal({
  food,
  groups,
  onClose,
  onSaved,
}: {
  food: Food | null
  groups: FoodGroup[]
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [name, setName] = useState(food?.name ?? '')
  const [category, setCategory] = useState(food?.category ?? '')
  const [groupId, setGroupId] = useState(food?.group_id ? String(food.group_id) : '')
  const [measure, setMeasure] = useState(food?.measure ?? '')
  const [measurePlural, setMeasurePlural] = useState(food?.measure_plural ?? '')
  const [byUnit, setByUnit] = useState(food?.by_unit ?? false)
  const [contains, setContains] = useState<FoodContains[]>(food?.contains ?? [])
  const [active, setActive] = useState(food?.is_active ?? true)
  const [numbers, setNumbers] = useState<Record<NumberField, string>>(() => {
    const value = (v: number | null | undefined, digits = 1) =>
      v === null || v === undefined ? '' : toDecimalInput(v, digits)
    return {
      kcal: value(food?.kcal),
      protein_g: value(food?.protein_g),
      fat_g: value(food?.fat_g),
      carbs_g: value(food?.carbs_g),
      fiber_g: value(food?.fiber_g),
      sodium_mg: value(food?.sodium_mg),
      portion_g: value(food?.portion_g),
      measure_g: value(food?.measure_g),
      raw_factor: value(food?.raw_factor, 2),
      sort_order: String(food?.sort_order ?? 0),
    }
  })
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found: Errors = {}
    if (!name.trim()) found.name = t('admin.foods.nameRequired')
    const parsed = {} as Record<NumberField, number | null>
    for (const field of NUMBERS) {
      parsed[field] = parseDecimal(numbers[field])
      if (parsed[field] === null && REQUIRED.includes(field)) found[field] = t('admin.foods.valueRequired')
    }
    setErrors(found)
    if (Object.keys(found).length > 0) return

    const input: AdminFoodInput = {
      name: name.trim(),
      category: category.trim() || null,
      food_group_id: groupId ? Number(groupId) : null,
      sort_order: parsed.sort_order as number,
      kcal: parsed.kcal as number,
      protein_g: parsed.protein_g as number,
      fat_g: parsed.fat_g as number,
      carbs_g: parsed.carbs_g as number,
      fiber_g: parsed.fiber_g,
      sodium_mg: parsed.sodium_mg,
      portion_g: parsed.portion_g,
      measure: measure.trim() || null,
      measure_plural: measurePlural.trim() || null,
      measure_g: parsed.measure_g,
      by_unit: byUnit,
      raw_factor: parsed.raw_factor,
      contains,
      is_active: active,
    }
    setSaving(true)
    try {
      const res = food ? await dietAdminApi.updateFood(food.id, input) : await dietAdminApi.createFood(input)
      toast({ title: res.message })
      onSaved()
      onClose()
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.errors).length > 0) {
        const fieldErrors: Errors = {}
        for (const key of ['name', 'measure', 'measure_plural', ...NUMBERS] as const) {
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

  const numberInput = (field: NumberField, suffix?: string) => (
    <Input
      label={t(`admin.foods.fields.${field}`)}
      inputMode="decimal"
      value={numbers[field]}
      suffix={suffix}
      error={errors[field]}
      onChange={(e) => setNumbers({ ...numbers, [field]: e.target.value })}
    />
  )

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t(food ? 'admin.foods.editTitle' : 'admin.foods.add')}
    >
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Input
          label={t('admin.foods.fields.name')}
          value={name}
          maxLength={120}
          error={errors.name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={t('admin.foods.fields.category')}
            value={category}
            maxLength={60}
            hint={t('admin.foods.categoryHint')}
            onChange={(e) => setCategory(e.target.value)}
          />
          <Select
            label={t('admin.foods.group')}
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            options={[
              { value: '', label: t('admin.foods.noGroup') },
              ...groups.map((g) => ({ value: String(g.id), label: g.name })),
            ]}
          />
        </div>
        <p className="text-muted text-sm">{t('admin.foods.per100Hint')}</p>
        <div className="grid grid-cols-2 gap-3">
          {numberInput('kcal', 'kcal')}
          {numberInput('protein_g', 'g')}
          {numberInput('carbs_g', 'g')}
          {numberInput('fat_g', 'g')}
          {numberInput('fiber_g', 'g')}
          {numberInput('sodium_mg', 'mg')}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {numberInput('portion_g', 'g')}
          {numberInput('sort_order')}
          <Input
            label={t('admin.foods.fields.measure')}
            value={measure}
            maxLength={40}
            error={errors.measure}
            onChange={(e) => setMeasure(e.target.value)}
          />
          <Input
            label={t('admin.foods.fields.measure_plural')}
            value={measurePlural}
            maxLength={40}
            error={errors.measure_plural}
            onChange={(e) => setMeasurePlural(e.target.value)}
          />
          {numberInput('measure_g', 'g')}
          {numberInput('raw_factor')}
        </div>
        <p className="text-muted text-sm">{t('admin.foods.rawFactorHint')}</p>
        <Checkbox
          label={t('admin.foods.fields.by_unit')}
          checked={byUnit}
          onChange={(e) => setByUnit(e.target.checked)}
        />
        <MultiChoice<FoodContains>
          label={t('admin.foods.fields.contains')}
          hint={t('admin.foods.containsHint')}
          values={contains}
          onChange={setContains}
          layout="grid"
          options={FOOD_CONTAINS.map((c) => ({ value: c, label: t(`admin.foods.contains.${c}`) }))}
        />
        {food && (
          <Checkbox
            label={t('admin.foods.active')}
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
          />
        )}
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

/** Equivalence groups (SPEC 5.3): create, rename, change the role, reorder and deactivate. */
function GroupsTab() {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: GROUPS_KEY, queryFn: dietAdminApi.groups })
  const [editing, setEditing] = useState<FoodGroup | 'new' | null>(null)
  const [moving, setMoving] = useState(false)

  const move = async (index: number, by: -1 | 1) => {
    if (!query.data) return
    const ids = query.data.map((g) => g.id)
    ;[ids[index], ids[index + by]] = [ids[index + by], ids[index]]
    setMoving(true)
    try {
      queryClient.setQueryData(GROUPS_KEY, await dietAdminApi.orderGroups(ids))
    } catch (e) {
      toast({ title: errorMessage(e, t), tone: 'error' })
    } finally {
      setMoving(false)
    }
  }

  return (
    <div className="grid gap-4">
      <p className="text-muted text-sm">{t('admin.foods.groupsIntro')}</p>
      <Button size="lg" className="w-full sm:w-fit" onClick={() => setEditing('new')}>
        <Plus className="size-5" aria-hidden />
        {t('admin.foods.addGroup')}
      </Button>
      {query.isPending && <Loading />}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data && (
        <ol className="grid gap-2" aria-label={t('admin.foods.tabGroups')}>
          {query.data.map((g, i) => (
            <li key={g.id}>
              <Card className="flex items-center gap-2 py-3">
                <span className="text-muted w-6 text-right text-sm font-semibold">{i + 1}</span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 font-semibold">
                  {g.name}
                  <Badge muted>{t(`admin.foods.roles.${g.role}`)}</Badge>
                  {!g.is_active && <Badge muted>{t('admin.foods.inactive')}</Badge>}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={i === 0 || moving}
                  aria-label={t('admin.measurements.moveUp', { name: g.name })}
                  onClick={() => void move(i, -1)}
                >
                  <ArrowUp className="size-4" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={i === query.data.length - 1 || moving}
                  aria-label={t('admin.measurements.moveDown', { name: g.name })}
                  onClick={() => void move(i, 1)}
                >
                  <ArrowDown className="size-4" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('admin.foods.editGroup', { name: g.name })}
                  onClick={() => setEditing(g)}
                >
                  <Pencil className="size-4" aria-hidden />
                </Button>
              </Card>
            </li>
          ))}
        </ol>
      )}
      {editing && (
        <GroupModal
          group={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(list) => queryClient.setQueryData(GROUPS_KEY, list)}
        />
      )}
    </div>
  )
}

function GroupModal({
  group,
  onClose,
  onSaved,
}: {
  group: FoodGroup | null
  onClose: () => void
  onSaved: (list: FoodGroup[]) => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [name, setName] = useState(group?.name ?? '')
  const [role, setRole] = useState<FoodGroupRole>(group?.role ?? 'fixed')
  const [active, setActive] = useState(group?.is_active ?? true)
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError(t('admin.foods.nameRequired'))
      return
    }
    setSaving(true)
    try {
      const res = group
        ? await dietAdminApi.updateGroup(group.id, { name: name.trim(), role, is_active: active })
        : await dietAdminApi.createGroup({ name: name.trim(), role })
      onSaved(res.data)
      toast({ title: res.message })
      onClose()
    } catch (err) {
      setError((err instanceof ApiError && err.field('name')) || errorMessage(err, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t(group ? 'admin.foods.editGroupTitle' : 'admin.foods.addGroup')}
    >
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <Input
          label={t('admin.foods.fields.name')}
          value={name}
          maxLength={60}
          error={error}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
        />
        <Select
          label={t('admin.foods.role')}
          value={role}
          onChange={(e) => setRole(e.target.value as FoodGroupRole)}
          options={ROLES.map((r) => ({ value: r, label: t(`admin.foods.roles.${r}`) }))}
        />
        <p className="text-muted text-sm">{t(`admin.foods.roleHint.${role}`)}</p>
        {group && (
          <Checkbox
            label={t('admin.foods.active')}
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
          />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={saving}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
