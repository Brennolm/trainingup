import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { useToast } from '../../components/ui/toastContext'
import {
  adminApi,
  type TemplateDay,
  type TemplateGoal,
  type TemplateSlot,
  type WorkoutTemplate,
} from '../../features/admin/adminApi'
import { errorMessage } from '../../features/auth/errors'
import { MUSCLES, PATTERNS, type Muscle, type Pattern } from '../../features/workout/exerciseOptions'
import { AdminPage, Loading } from './AdminParts'

const FREQUENCIES = ['2', '3', '4', '5', '6'] as const
const GOALS: TemplateGoal[] = ['lose_fat', 'maintain', 'gain_muscle']
/** Same limits as App\Support\WorkoutTemplateRules. */
const MIN_SLOTS = 4
const MAX_SLOTS = 7
const TEMPLATES_KEY = ['admin', 'workout-templates']

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const when = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : '')

/** Admin → Moldes de treino (SPEC 5.5 item 3, 6.5): one template per weekly frequency and goal. */
export function AdminWorkoutTemplatesPage() {
  const { t } = useTranslation()
  const query = useQuery({ queryKey: TEMPLATES_KEY, queryFn: adminApi.workoutTemplates })
  const [frequency, setFrequency] = useState<(typeof FREQUENCIES)[number]>('3')
  const [goal, setGoal] = useState<TemplateGoal>('maintain')
  const template = query.data?.find((x) => x.frequency === Number(frequency) && x.goal === goal)

  return (
    <AdminPage title={t('admin.templates.title')} intro={t('admin.templates.intro')}>
      {query.isPending && <Loading />}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data && (
        <div className="grid gap-4">
          <Card className="grid gap-4">
            <SegmentedControl
              label={t('admin.templates.frequency')}
              value={frequency}
              onChange={setFrequency}
              options={FREQUENCIES.map((f) => ({
                value: f,
                label: t('admin.templates.perWeek', { count: Number(f) }),
              }))}
            />
            <SegmentedControl
              label={t('admin.templates.goal')}
              value={goal}
              onChange={setGoal}
              options={GOALS.map((g) => ({ value: g, label: t(`questionnaire.options.goal.${g}`) }))}
            />
          </Card>
          {template ? (
            // A new key resets the form when another template (or a new version) is shown.
            <TemplateEditor
              key={`${template.frequency}-${template.goal}-${template.version}`}
              template={template}
            />
          ) : (
            <Alert tone="error">{t('admin.templates.missing')}</Alert>
          )}
        </div>
      )}
    </AdminPage>
  )
}

function TemplateEditor({ template }: { template: WorkoutTemplate }) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [days, setDays] = useState<TemplateDay[]>(() => structuredClone(template.days))
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const changed = JSON.stringify(days) !== JSON.stringify(template.days)

  const updateDay = (d: number, change: (day: TemplateDay) => TemplateDay) =>
    setDays((all) => all.map((day, i) => (i === d ? change(day) : day)))
  const updateSlots = (d: number, change: (slots: TemplateSlot[]) => TemplateSlot[]) =>
    updateDay(d, (day) => ({ ...day, slots: change(day.slots) }))
  const move = (slots: TemplateSlot[], from: number, to: number) => {
    const next = [...slots]
    ;[next[from], next[to]] = [next[to], next[from]]
    return next
  }

  const nameMissing = (day: TemplateDay) => day.name.trim() === ''
  const muscleMissing = (slot: TemplateSlot) => slot.pattern === 'isolation' && !slot.muscle
  const invalid = days.some((day) => nameMissing(day) || day.slots.some(muscleMissing))

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (invalid) {
      setShowErrors(true)
      setError(t('admin.templates.fixErrors'))
      return
    }
    setSaving(true)
    try {
      const res = await adminApi.saveTemplate(template.frequency, template.goal, days)
      toast({ title: res.message })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: TEMPLATES_KEY }),
        queryClient.invalidateQueries({ queryKey: [...TEMPLATES_KEY, template.frequency, template.goal] }),
      ])
    } catch (err) {
      setError(errorMessage(err, t))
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
        <p className="text-muted text-sm">{t('admin.templates.slotsHint')}</p>
      </div>

      {days.map((day, d) => (
        <Card key={d} className="grid gap-4">
          <Input
            label={t('admin.templates.dayName', { n: d + 1 })}
            value={day.name}
            maxLength={40}
            onChange={(e) => updateDay(d, (x) => ({ ...x, name: e.target.value }))}
            error={showErrors && nameMissing(day) ? t('admin.templates.nameRequired') : undefined}
          />
          <ol className="grid gap-3" aria-label={t('admin.templates.slotsOf', { day: day.name || d + 1 })}>
            {day.slots.map((slot, s) => (
              <li
                key={s}
                className="bg-surface-2 grid gap-3 rounded-xl p-3 sm:grid-cols-[2rem_1fr_1fr_auto] sm:items-end"
              >
                <span className="text-muted font-semibold sm:pb-3">{s + 1}.</span>
                <Select
                  label={t('admin.templates.pattern')}
                  value={slot.pattern}
                  onChange={(e) =>
                    updateSlots(d, (all) =>
                      all.map((x, i) => (i === s ? { ...x, pattern: e.target.value as Pattern } : x)),
                    )
                  }
                  options={PATTERNS.map((p) => ({ value: p, label: t(`exercise.patterns.${p}`) }))}
                />
                <Select
                  label={t('admin.templates.muscle')}
                  value={slot.muscle ?? ''}
                  onChange={(e) =>
                    updateSlots(d, (all) =>
                      all.map((x, i) =>
                        i === s ? { ...x, muscle: (e.target.value || null) as Muscle | null } : x,
                      ),
                    )
                  }
                  options={[
                    {
                      value: '',
                      label: t(
                        slot.pattern === 'isolation'
                          ? 'admin.templates.pickMuscle'
                          : 'admin.templates.anyMuscle',
                      ),
                    },
                    ...MUSCLES.map((m) => ({ value: m, label: t(`exercise.muscles.${m}`) })),
                  ]}
                  error={showErrors && muscleMissing(slot) ? t('admin.templates.isolationMuscle') : undefined}
                />
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    aria-label={t('admin.templates.up', { n: s + 1 })}
                    disabled={s === 0}
                    onClick={() => updateSlots(d, (all) => move(all, s, s - 1))}
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={t('admin.templates.down', { n: s + 1 })}
                    disabled={s === day.slots.length - 1}
                    onClick={() => updateSlots(d, (all) => move(all, s, s + 1))}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={t('admin.templates.remove', { n: s + 1 })}
                    disabled={day.slots.length <= MIN_SLOTS}
                    onClick={() => updateSlots(d, (all) => all.filter((_, i) => i !== s))}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          <Button
            variant="secondary"
            disabled={day.slots.length >= MAX_SLOTS}
            onClick={() => updateSlots(d, (all) => [...all, { pattern: 'core', muscle: null }])}
            className="justify-self-start"
          >
            <Plus className="size-4" aria-hidden />
            {t('admin.templates.addSlot')}
          </Button>
        </Card>
      ))}

      {error && <Alert tone="error">{error}</Alert>}

      <div className="bg-bg/95 sticky bottom-20 flex flex-col-reverse gap-3 py-2 backdrop-blur sm:flex-row sm:justify-between md:bottom-0">
        <Button variant="ghost" disabled={!changed} onClick={() => setDays(structuredClone(template.days))}>
          <RotateCcw className="size-4" aria-hidden />
          {t('admin.templates.discard')}
        </Button>
        <Button type="submit" size="lg" loading={saving} disabled={!changed} className="sm:min-w-48">
          {t('admin.templates.save')}
        </Button>
      </div>

      <History template={template} />
    </form>
  )
}

function History({ template }: { template: WorkoutTemplate }) {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: [...TEMPLATES_KEY, template.frequency, template.goal],
    queryFn: () => adminApi.templateVersions(template.frequency, template.goal),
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
