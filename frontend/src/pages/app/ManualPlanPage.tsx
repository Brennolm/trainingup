import type { TFunction } from 'i18next'
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Search, Trash2 } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { useToast } from '../../components/ui/toastContext'
import type { WeightUnit } from '../../features/auth/types'
import { errorMessage } from '../../features/auth/errors'
import { useMe } from '../../features/auth/useAuth'
import { WEEKDAYS } from '../../features/questionnaire/options'
import type { Weekday } from '../../features/questionnaire/types'
import { MUSCLES } from '../../features/workout/exerciseOptions'
import { equipmentLabel, searchable, useExercises, type Exercise } from '../../features/workout/exercisesApi'
import { inputToKg, kgToInput } from '../../features/workout/format'
import { ExerciseThumb } from '../../features/workout/PlanTab'
import { useCurrentPlan, useSetPlan } from '../../features/workout/usePlan'
import {
  workoutPlansApi,
  type ManualPlanInput,
  type WorkoutPlan,
} from '../../features/workout/workoutPlansApi'
import { ROUTES } from '../../routes'

const MAX_DAYS = 7
const MAX_EXERCISES = 12

type Row = {
  key: string
  exercise: Exercise
  sets: string
  repsMin: string
  repsMax: string
  rest: string
  load: string
}
type Day = { key: string; name: string; weekday: Weekday | ''; exercises: Row[] }

let seq = 0
const nextKey = () => String(++seq)

/** Starting point: the manual plan itself, a copy of the generated plan, or one empty workout. */
function initialDays(plan: WorkoutPlan | null, unit: WeightUnit, t: TFunction): Day[] {
  if (!plan)
    return [
      { key: nextKey(), name: t('workout.manual.dayName', { letter: 'A' }), weekday: '', exercises: [] },
    ]
  return plan.days.map((d) => ({
    key: nextKey(),
    name: d.name,
    weekday: d.weekday ?? '',
    exercises: d.exercises.map((e) => ({
      key: nextKey(),
      exercise: e.exercise,
      sets: String(e.sets),
      repsMin: String(e.reps_min),
      repsMax: String(e.reps_max),
      rest: String(e.rest_seconds),
      load: kgToInput(e.target_load_kg, unit),
    })),
  }))
}

const int = (text: string, min: number, max: number) => {
  const n = Number(text)
  return Number.isInteger(n) && n >= min && n <= max ? n : null
}

/** SPEC 5.6: the person builds their own workouts (A, B, C…), only with exercises of the base. */
export function ManualPlanPage() {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const query = useCurrentPlan()
  const unit = user?.preferences.weight_unit ?? 'kg'

  useEffect(() => {
    document.title = `${t('workout.manual.title')} · ${t('app.name')}`
  }, [t])

  if (query.isError) return <Alert tone="error">{errorMessage(query.error, t)}</Alert>
  if (!query.data || !user) return <p className="text-muted">{t('appPages.loading')}</p>
  return <Editor initial={initialDays(query.data.plan, unit, t)} unit={unit} />
}

function Editor({ initial, unit }: { initial: Day[]; unit: WeightUnit }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const setPlan = useSetPlan()
  const [days, setDays] = useState<Day[]>(initial)
  const [picking, setPicking] = useState<string | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const update = (dayKey: string, change: (d: Day) => Day) =>
    setDays((all) => all.map((d) => (d.key === dayKey ? change(d) : d)))
  const updateRow = (dayKey: string, rowKey: string, patch: Partial<Row>) =>
    update(dayKey, (d) => ({
      ...d,
      exercises: d.exercises.map((r) => (r.key === rowKey ? { ...r, ...patch } : r)),
    }))
  const move = (dayKey: string, index: number, by: number) =>
    update(dayKey, (d) => {
      const list = [...d.exercises]
      const [row] = list.splice(index, 1)
      list.splice(index + by, 0, row)
      return { ...d, exercises: list }
    })

  const rowErrors = (r: Row) => ({
    sets: int(r.sets, 1, 10) === null,
    repsMin: int(r.repsMin, 1, 50) === null,
    repsMax: int(r.repsMax, 1, 50) === null || Number(r.repsMin) > Number(r.repsMax),
    rest: int(r.rest, 15, 600) === null,
    load: r.load.trim() !== '' && inputToKg(r.load, unit) === null,
  })
  const dayInvalid = (d: Day) =>
    d.name.trim() === '' ||
    d.exercises.length === 0 ||
    d.exercises.some((r) => Object.values(rowErrors(r)).some(Boolean))
  const usedWeekdays = (except: string) => days.filter((d) => d.key !== except).map((d) => d.weekday)

  const save = async () => {
    setError(null)
    if (days.some(dayInvalid)) {
      setShowErrors(true)
      setError(t('workout.manual.fixErrors'))
      return
    }
    const input: ManualPlanInput = {
      days: days.map((d) => ({
        name: d.name.trim(),
        weekday: d.weekday || null,
        exercises: d.exercises.map((r) => ({
          exercise_id: r.exercise.id,
          sets: Number(r.sets),
          reps_min: Number(r.repsMin),
          reps_max: Number(r.repsMax),
          rest_seconds: Number(r.rest),
          target_load_kg: inputToKg(r.load, unit),
        })),
      })),
    }
    setSaving(true)
    try {
      setPlan(await workoutPlansApi.saveManual(input))
      toast({ title: t('workout.manual.saved') })
      await navigate(ROUTES.workout)
    } catch (e) {
      setError(errorMessage(e, t))
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <header className="grid gap-2">
        <Link
          to={ROUTES.workout}
          className="text-muted inline-flex min-h-11 items-center gap-2 text-sm font-semibold"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {t('nav.workout')}
        </Link>
        <h1 className="text-4xl font-extrabold uppercase italic">{t('workout.manual.title')}</h1>
        <p className="text-muted">{t('workout.manual.intro')}</p>
      </header>

      {days.map((day, dayIndex) => (
        <Card
          key={day.key}
          className="grid gap-4"
          role="group"
          aria-label={day.name || t('workout.manual.untitled')}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
            <Input
              label={t('workout.manual.name')}
              value={day.name}
              maxLength={40}
              onChange={(e) => update(day.key, (d) => ({ ...d, name: e.target.value }))}
              error={showErrors && day.name.trim() === '' ? t('workout.manual.nameRequired') : undefined}
            />
            <Select
              label={t('workout.manual.weekday')}
              value={day.weekday}
              onChange={(e) => update(day.key, (d) => ({ ...d, weekday: e.target.value as Weekday | '' }))}
              options={[
                { value: '', label: t('workout.manual.anyDay') },
                ...WEEKDAYS.filter((w) => !usedWeekdays(day.key).includes(w)).map((w) => ({
                  value: w,
                  label: t(`questionnaire.options.weekday.${w}`),
                })),
              ]}
            />
            <Button
              variant="ghost"
              onClick={() => setDays(days.filter((d) => d.key !== day.key))}
              disabled={days.length === 1}
              aria-label={t('workout.manual.removeDay', { name: day.name || dayIndex + 1 })}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>

          {day.exercises.length === 0 && (
            <p className={showErrors ? 'text-danger text-sm' : 'text-muted text-sm'}>
              {t('workout.manual.noExercises')}
            </p>
          )}
          <ol className="grid gap-3">
            {day.exercises.map((row, index) => {
              const errs = showErrors ? rowErrors(row) : null
              return (
                <li key={row.key} className="bg-surface-2 grid gap-3 rounded-xl p-3">
                  <div className="flex items-center gap-3">
                    <ExerciseThumb url={row.exercise.image_url} className="size-12" />
                    <span className="min-w-0 flex-1 font-semibold">{row.exercise.name}</span>
                    <Button
                      variant="ghost"
                      onClick={() => move(day.key, index, -1)}
                      disabled={index === 0}
                      aria-label={t('workout.manual.moveUp', { name: row.exercise.name })}
                    >
                      <ArrowUp className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => move(day.key, index, 1)}
                      disabled={index === day.exercises.length - 1}
                      aria-label={t('workout.manual.moveDown', { name: row.exercise.name })}
                    >
                      <ArrowDown className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        update(day.key, (d) => ({
                          ...d,
                          exercises: d.exercises.filter((r) => r.key !== row.key),
                        }))
                      }
                      aria-label={t('workout.manual.removeExercise', { name: row.exercise.name })}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <Input
                      label={t('workout.manual.sets')}
                      inputMode="numeric"
                      value={row.sets}
                      onChange={(e) => updateRow(day.key, row.key, { sets: e.target.value })}
                      error={errs?.sets ? t('workout.manual.range', { min: 1, max: 10 }) : undefined}
                    />
                    <Input
                      label={t('workout.manual.repsMin')}
                      inputMode="numeric"
                      value={row.repsMin}
                      onChange={(e) => updateRow(day.key, row.key, { repsMin: e.target.value })}
                      error={errs?.repsMin ? t('workout.manual.range', { min: 1, max: 50 }) : undefined}
                    />
                    <Input
                      label={t('workout.manual.repsMax')}
                      inputMode="numeric"
                      value={row.repsMax}
                      onChange={(e) => updateRow(day.key, row.key, { repsMax: e.target.value })}
                      error={errs?.repsMax ? t('workout.manual.repsOrder') : undefined}
                    />
                    <Input
                      label={t('workout.manual.rest')}
                      inputMode="numeric"
                      value={row.rest}
                      suffix="s"
                      onChange={(e) => updateRow(day.key, row.key, { rest: e.target.value })}
                      error={errs?.rest ? t('workout.manual.range', { min: 15, max: 600 }) : undefined}
                    />
                    <Input
                      label={t('workout.manual.load')}
                      inputMode="decimal"
                      value={row.load}
                      suffix={unit}
                      placeholder={t('workout.manual.optional')}
                      onChange={(e) => updateRow(day.key, row.key, { load: e.target.value })}
                      error={errs?.load ? t('workout.manual.loadError') : undefined}
                    />
                  </div>
                </li>
              )
            })}
          </ol>
          <Button
            variant="secondary"
            onClick={() => setPicking(day.key)}
            disabled={day.exercises.length >= MAX_EXERCISES}
            className="sm:w-fit"
          >
            <Plus className="size-4" aria-hidden />
            {t('workout.manual.addExercise')}
          </Button>
        </Card>
      ))}

      <Button
        variant="ghost"
        size="lg"
        disabled={days.length >= MAX_DAYS}
        onClick={() =>
          setDays([
            ...days,
            {
              key: nextKey(),
              name: t('workout.manual.dayName', { letter: String.fromCharCode(65 + days.length) }),
              weekday: '',
              exercises: [],
            },
          ])
        }
        className="sm:w-fit"
      >
        <Plus className="size-4" aria-hidden />
        {t('workout.manual.addDay')}
      </Button>

      {error && <Alert tone="error">{error}</Alert>}

      <div className="bg-bg/95 sticky bottom-20 flex flex-col-reverse gap-3 py-2 backdrop-blur sm:flex-row sm:justify-between md:bottom-0">
        <Button variant="ghost" size="lg" onClick={() => navigate(ROUTES.workout)}>
          {t('common.cancel')}
        </Button>
        <Button size="lg" onClick={save} loading={saving} className="sm:min-w-56">
          {t('workout.manual.save')}
        </Button>
      </div>

      {picking && (
        <ExercisePicker
          onClose={() => setPicking(null)}
          onPick={(exercise) => {
            update(picking, (d) => ({
              ...d,
              exercises: [
                ...d.exercises,
                { key: nextKey(), exercise, sets: '3', repsMin: '8', repsMax: '12', rest: '90', load: '' },
              ],
            }))
            setPicking(null)
          }}
        />
      )}
    </div>
  )
}

/** Only exercises of the base (SPEC 5.6): search and filter by muscle. */
function ExercisePicker({ onClose, onPick }: { onClose: () => void; onPick: (e: Exercise) => void }) {
  const { t } = useTranslation()
  const query = useExercises()
  const [search, setSearch] = useState('')
  const [muscle, setMuscle] = useState('')
  const term = searchable(useDeferredValue(search).trim())
  const results = useMemo(
    () =>
      (query.data ?? [])
        .filter(
          (e) =>
            (term === '' || searchable(e.name).includes(term)) &&
            (muscle === '' || e.primary_muscle === muscle),
        )
        .slice(0, 30),
    [query.data, term, muscle],
  )

  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title={t('workout.manual.pickTitle')}>
      <Input
        label={t('workout.library.search')}
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        suffix={<Search className="size-4" aria-hidden />}
      />
      <Select
        label={t('workout.library.muscle')}
        value={muscle}
        onChange={(e) => setMuscle(e.target.value)}
        options={[
          { value: '', label: t('workout.library.allMuscles') },
          ...MUSCLES.map((m) => ({ value: m, label: t(`exercise.muscles.${m}`) })),
        ]}
      />
      {query.isPending && <p className="text-muted">{t('appPages.loading')}</p>}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data && results.length === 0 && <p className="text-muted">{t('workout.library.empty')}</p>}
      <ul className="grid gap-2">
        {results.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onPick(e)}
              className="bg-surface-2 hover:ring-primary flex min-h-11 w-full items-center gap-3 rounded-xl p-2 text-left ring-1 ring-transparent transition-shadow"
            >
              <ExerciseThumb url={e.image_url} className="size-12" />
              <span className="grid gap-0.5">
                <span className="font-semibold">{e.name}</span>
                <span className="text-muted text-sm">
                  {t(`exercise.muscles.${e.primary_muscle}`)} · {equipmentLabel(e, t)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
