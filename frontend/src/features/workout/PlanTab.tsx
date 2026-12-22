import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeftRight,
  CheckCircle2,
  CloudOff,
  Dumbbell,
  Footprints,
  History,
  Pencil,
  Play,
  Sparkles,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card, CardTitle } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { useToast } from '../../components/ui/toastContext'
import { ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { ROUTES } from '../../routes'
import { errorMessage } from '../auth/errors'
import { useMe } from '../auth/useAuth'
import { BlockedNotice } from '../questionnaire/BlockedNotice'
import { SECTION_SLUGS } from '../questionnaire/options'
import { useQuestionnaire } from '../questionnaire/questionnaireApi'
import { equipmentLabel } from './exercisesApi'
import { formatLoad, localDate, newId, prescription, weekdayOf } from './format'
import { enqueue, WORKOUT_QUERY_KEYS } from './offline'
import { useQuickCheck } from './useQuickCheck'
import { PendingSyncNotice } from './PendingSyncNotice'
import { useCurrentPlan, useSetPlan } from './usePlan'
import {
  CARDIO_TYPES,
  workoutPlansApi,
  type CardioPlan,
  type CardioType,
  type WorkoutPlan,
  type WorkoutPlanDay,
  type WorkoutPlanExercise,
} from './workoutPlansApi'

/** Treino → Meu plano (SPEC 6.4, phase 8.4): the week, swap, manual plan, start or check a workout. */
export function PlanTab() {
  const { t } = useTranslation()
  const query = useCurrentPlan()

  return (
    <div className="grid gap-4">
      <PendingSyncNotice />
      {query.isPending && <p className="text-muted">{t('appPages.loading')}</p>}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data &&
        (query.data.plan ? <PlanView plan={query.data.plan} offline={query.data.offline} /> : <NoPlan />)}
    </div>
  )
}

/** No plan yet: generate one (questionnaire done before 8.3 included) or build the manual plan. */
function NoPlan() {
  const { t } = useTranslation()
  const { data } = useQuestionnaire()
  const setPlan = useSetPlan()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const q = data?.data
  const completed = q?.completed_at != null

  const generate = async () => {
    setLoading(true)
    setError(null)
    try {
      setPlan(await workoutPlansApi.generate())
    } catch (e) {
      setError(e)
      setLoading(false)
    }
  }
  const incomplete = error instanceof ApiError && error.code === 'questionnaire_incomplete'

  return (
    <Card className="grid gap-4">
      <Dumbbell className="text-primary size-8" aria-hidden />
      <h2 className="text-2xl font-extrabold uppercase italic">{t('workout.plan.emptyTitle')}</h2>
      {q?.blocked ? (
        <BlockedNotice showRectify={false} />
      ) : completed ? (
        <>
          <p className="text-muted">{t('workout.plan.emptyGenerate')}</p>
          {error != null && <Alert tone="error">{errorMessage(error, t)}</Alert>}
          {incomplete && (
            <ButtonLink
              to={`${ROUTES.myData}/${SECTION_SLUGS.training}`}
              variant="secondary"
              size="lg"
              className="sm:w-fit"
            >
              {t('workout.plan.answerTraining')}
            </ButtonLink>
          )}
          <Button size="lg" onClick={generate} loading={loading} className="sm:w-fit">
            <Sparkles className="size-5" aria-hidden />
            {t('workout.plan.generate')}
          </Button>
        </>
      ) : (
        <>
          <p className="text-muted">{t('workout.plan.emptyQuestionnaire')}</p>
          <ButtonLink to={ROUTES.questionnaire} size="lg" className="sm:w-fit">
            {t('workout.plan.answerQuestionnaire')}
          </ButtonLink>
        </>
      )}
      <ButtonLink to={ROUTES.manualPlan} variant="ghost" size="lg" className="sm:w-fit">
        <Pencil className="size-4" aria-hidden />
        {t('workout.plan.buildManual')}
      </ButtonLink>
    </Card>
  )
}

/**
 * The plan: header, workouts of the week and cardio. `archived`: an old plan of the history,
 * read-only (no header, start, check or swap).
 */
export function PlanView({
  plan,
  offline,
  archived = false,
}: {
  plan: WorkoutPlan
  offline: boolean
  archived?: boolean
}) {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const readOnly = Boolean(user?.impersonation) || archived
  const [today] = useState(() => weekdayOf(new Date()))

  return (
    <div className="grid gap-4">
      {offline && (
        <Alert tone="warning">
          <span className="inline-flex items-center gap-2">
            <CloudOff className="size-4" aria-hidden />
            {t('workout.plan.offline')}
          </span>
        </Alert>
      )}
      {!archived && <PlanHeader plan={plan} offline={offline} readOnly={readOnly} />}
      <ul className="grid gap-4" aria-label={t('workout.plan.days')}>
        {plan.days.map((day) => (
          <li key={day.id}>
            <DayCard
              day={day}
              isToday={day.weekday === today}
              canSwap={plan.source === 'generated' && !offline && !readOnly}
              readOnly={readOnly}
            />
          </li>
        ))}
      </ul>
      {plan.cardio && <CardioCard cardio={plan.cardio} readOnly={readOnly} />}
    </div>
  )
}

/** Which plan is in use, switching to the other one and editing the manual plan. */
function PlanHeader({ plan, offline, readOnly }: { plan: WorkoutPlan; offline: boolean; readOnly: boolean }) {
  const { t } = useTranslation()
  const toast = useToast()
  const setPlan = useSetPlan()
  const [switching, setSwitching] = useState(false)
  const list = useQuery({
    queryKey: ['workout-plan', 'list'],
    queryFn: workoutPlansApi.list,
    enabled: !offline,
  })
  const other = list.data?.find((p) => p.source !== plan.source)

  const run = async (action: () => Promise<WorkoutPlan>, done: string) => {
    setSwitching(true)
    try {
      setPlan(await action())
      toast({ title: done })
    } catch (e) {
      toast({ title: errorMessage(e, t), tone: 'error' })
    } finally {
      setSwitching(false)
    }
  }
  const switchTo = (id: number) => run(() => workoutPlansApi.activate(id), t('workout.plan.switched'))

  return (
    <Card className="grid gap-3">
      <div className="grid gap-1">
        <p className="text-muted text-xs font-semibold tracking-wider uppercase">
          {t(`workout.plan.source.${plan.source}`)}
        </p>
        <p className="font-semibold">{t('workout.plan.perWeek', { count: plan.days.length })}</p>
      </div>
      {!readOnly && !offline && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {other && (
            <Button variant="secondary" onClick={() => switchTo(other.id)} loading={switching}>
              <ArrowLeftRight className="size-4" aria-hidden />
              {t(`workout.plan.use.${other.source}`)}
            </Button>
          )}
          {plan.source === 'generated' && (
            <Button
              variant="ghost"
              onClick={() => run(workoutPlansApi.generate, t('workout.plan.regenerated'))}
              disabled={switching}
            >
              <Sparkles className="size-4" aria-hidden />
              {t('workout.plan.regenerate')}
            </Button>
          )}
          <ButtonLink to={ROUTES.manualPlan} variant="ghost">
            <Pencil className="size-4" aria-hidden />
            {t(plan.source === 'manual' ? 'workout.plan.editManual' : 'workout.plan.copyToManual')}
          </ButtonLink>
        </div>
      )}
      {!offline && (
        <ButtonLink to={ROUTES.workoutPlans} variant="ghost" className="sm:w-fit">
          <History className="size-4" aria-hidden />
          {t('planHistory.link')}
        </ButtonLink>
      )}
    </Card>
  )
}

function DayCard({
  day,
  isToday,
  canSwap,
  readOnly,
}: {
  day: WorkoutPlanDay
  isToday: boolean
  canSwap: boolean
  readOnly: boolean
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [swapping, setSwapping] = useState<WorkoutPlanExercise | null>(null)
  const quickCheck = useQuickCheck()

  return (
    <Card className={cn('grid gap-4', isToday && 'ring-primary ring-2')}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-0.5">
          <CardTitle>{day.name}</CardTitle>
          {day.weekday && (
            <p className="text-muted text-sm">{t(`questionnaire.options.weekday.${day.weekday}`)}</p>
          )}
        </div>
        {isToday && (
          <span className="bg-primary text-on-primary rounded-full px-3 py-1 text-xs font-bold uppercase">
            {t('workout.plan.today')}
          </span>
        )}
      </div>
      <DayExerciseList day={day} onSwap={canSwap ? setSwapping : undefined} />
      {!readOnly && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button size="lg" onClick={() => navigate(`${ROUTES.session}?dia=${day.id}`)} className="sm:flex-1">
            <Play className="size-5" aria-hidden />
            {t('workout.plan.start')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => quickCheck(day)} className="sm:flex-1">
            <CheckCircle2 className="size-5" aria-hidden />
            {t('workout.plan.quickCheck')}
          </Button>
        </div>
      )}
      {swapping && <SwapModal item={swapping} onClose={() => setSwapping(null)} />}
    </Card>
  )
}

/** The exercises of a workout: image, name, sets × reps · rest, target load (Meu plano and Hoje). */
export function DayExerciseList({
  day,
  onSwap,
}: {
  day: WorkoutPlanDay
  onSwap?: (item: WorkoutPlanExercise) => void
}) {
  const { t } = useTranslation()
  return (
    <ol className="grid gap-2" aria-label={t('workout.session.exercises')}>
      {day.exercises.map((item) => (
        <li key={item.id} className="bg-surface-2 flex items-center gap-3 rounded-xl p-2 pr-3">
          <ExerciseThumb url={item.exercise.image_url} />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className="font-semibold">{item.exercise.name}</span>
            <span className="text-muted text-sm">{prescription(item, t)}</span>
            {item.target_load_kg !== null && <TargetLoad kg={item.target_load_kg} />}
          </div>
          {onSwap && (
            <Button
              variant="ghost"
              onClick={() => onSwap(item)}
              aria-label={t('workout.plan.swapExercise', { name: item.exercise.name })}
            >
              <ArrowLeftRight className="size-4" aria-hidden />
              <span className="hidden sm:inline">{t('workout.plan.swap')}</span>
            </Button>
          )}
        </li>
      ))}
    </ol>
  )
}

function TargetLoad({ kg }: { kg: number }) {
  const { t } = useTranslation()
  const { data: user } = useMe()
  return (
    <span className="text-muted text-sm">
      {t('workout.plan.targetLoad', { load: formatLoad(kg, user?.preferences.weight_unit ?? 'kg', t) })}
    </span>
  )
}

export function ExerciseThumb({ url, className }: { url: string | null; className?: string }) {
  return url ? (
    <img
      src={url}
      alt=""
      loading="lazy"
      className={cn('size-14 shrink-0 rounded-lg object-cover', className)}
    />
  ) : (
    <span className={cn('bg-surface grid size-14 shrink-0 place-items-center rounded-lg', className)}>
      <Dumbbell className="text-muted size-6" aria-hidden />
    </span>
  )
}

/** SPEC 5.5 item 6: only exercises of the same pattern and muscle that suit the person. */
function SwapModal({ item, onClose }: { item: WorkoutPlanExercise; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const setPlan = useSetPlan()
  const [saving, setSaving] = useState<number | null>(null)
  const options = useQuery({
    queryKey: ['workout-plan', 'alternatives', item.id],
    queryFn: () => workoutPlansApi.alternatives(item.id),
  })

  const choose = async (exerciseId: number) => {
    setSaving(exerciseId)
    try {
      setPlan(await workoutPlansApi.swap(item.id, exerciseId))
      toast({ title: t('workout.plan.swapped') })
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
      title={t('workout.plan.swapTitle')}
      description={t('workout.plan.swapText', { name: item.exercise.name })}
    >
      {options.isPending && <p className="text-muted">{t('appPages.loading')}</p>}
      {options.isError && <Alert tone="error">{errorMessage(options.error, t)}</Alert>}
      {options.data?.length === 0 && <p className="text-muted">{t('workout.plan.swapNone')}</p>}
      {options.data && options.data.length > 0 && (
        <ul className="grid gap-2">
          {options.data.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => choose(e.id)}
                disabled={saving !== null}
                className="bg-surface-2 hover:ring-primary flex min-h-11 w-full items-center gap-3 rounded-xl p-2 text-left ring-1 ring-transparent transition-shadow disabled:opacity-60"
              >
                <ExerciseThumb url={e.image_url} />
                <span className="grid gap-0.5">
                  <span className="font-semibold">{e.name}</span>
                  <span className="text-muted text-sm">{equipmentLabel(e, t)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

/** SPEC 5.5 item 8: suggested cardio, and logging it on its own (cardio days). */
function CardioCard({ cardio, readOnly }: { cardio: CardioPlan; readOnly: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const days = cardio.days.map((d) => t(`questionnaire.options.weekday.${d}`)).join(', ')

  return (
    <Card className="grid gap-3">
      <div className="flex items-center gap-3">
        <Footprints className="text-primary size-7" aria-hidden />
        <CardTitle>{t('workout.cardio.title')}</CardTitle>
      </div>
      <p className="font-semibold">
        {t('workout.cardio.summary', {
          type: t(`workout.cardio.types.${cardio.type}`),
          count: cardio.sessions,
          minutes: cardio.minutes,
          intensity: t(`workout.cardio.intensity.${cardio.intensity}`),
        })}
      </p>
      <p className="text-muted text-sm">{t('workout.cardio.days', { days })}</p>
      {!readOnly && (
        <Button variant="secondary" size="lg" onClick={() => setOpen(true)} className="sm:w-fit">
          {t('workout.cardio.log')}
        </Button>
      )}
      {open && <CardioLogModal defaults={cardio} onClose={() => setOpen(false)} />}
    </Card>
  )
}

function CardioLogModal({ defaults, onClose }: { defaults: CardioPlan; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { data: user } = useMe()
  const [type, setType] = useState<CardioType>(defaults.type)
  const [minutes, setMinutes] = useState(String(defaults.minutes))
  const [error, setError] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const value = Number(minutes)
    if (!Number.isInteger(value) || value < 1 || value > 600) {
      setError(t('workout.cardio.minutesError'))
      return
    }
    if (!user) return
    setSaving(true)
    const sent = await enqueue(user.id, {
      kind: 'cardio',
      id: newId(),
      payload: { performed_on: localDate(), type, minutes: value },
    })
    if (sent > 0) WORKOUT_QUERY_KEYS.forEach((k) => void queryClient.invalidateQueries({ queryKey: k }))
    toast({ title: t('workout.cardio.logged') })
    onClose()
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('workout.cardio.logTitle')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={saving}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <Select
        label={t('workout.cardio.type')}
        value={type}
        onChange={(e) => setType(e.target.value as CardioType)}
        options={CARDIO_TYPES.map((c) => ({ value: c, label: t(`workout.cardio.types.${c}`) }))}
      />
      <Input
        label={t('workout.cardio.minutes')}
        inputMode="numeric"
        value={minutes}
        onChange={(e) => setMinutes(e.target.value)}
        suffix="min"
        error={error}
      />
    </Modal>
  )
}
