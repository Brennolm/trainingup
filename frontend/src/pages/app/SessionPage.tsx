import { useQueryClient } from '@tanstack/react-query'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Timer,
  TrendingUp,
  TriangleAlert,
  Trophy,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Card, CardTitle } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { Textarea } from '../../components/ui/Textarea'
import type { WeightUnit } from '../../features/auth/types'
import { errorMessage } from '../../features/auth/errors'
import { useMe } from '../../features/auth/useAuth'
import {
  clock,
  formatDuration,
  formatLoad,
  formatSet,
  inputToKg,
  kgToInput,
  newId,
  prescription,
  shouldAddLoad,
} from '../../features/workout/format'
import {
  draftStore,
  enqueue,
  useOutboxSync,
  WORKOUT_QUERY_KEYS,
  type DraftExercise,
  type DraftSet,
  type SessionDraft,
} from '../../features/workout/offline'
import { ExerciseThumb } from '../../features/workout/PlanTab'
import type { SessionPayload } from '../../features/workout/sessionsApi'
import { useCurrentPlan } from '../../features/workout/usePlan'
import {
  CARDIO_TYPES,
  type CardioType,
  type WorkoutPlanDay,
  type WorkoutPlanExercise,
} from '../../features/workout/workoutPlansApi'
import { cn } from '../../lib/cn'
import { ROUTES } from '../../routes'

/** Prefilled with the last session (SPEC 5.7); without one, the target load and the bottom of the range. */
function buildDraft(day: WorkoutPlanDay, unit: WeightUnit): SessionDraft {
  return {
    id: newId(),
    dayId: day.id,
    name: day.name,
    startedAt: new Date().toISOString(),
    exercises: day.exercises.map((item) => ({
      item,
      sets: Array.from({ length: item.sets }, (_, i) => {
        const last = item.last?.sets[i] ?? item.last?.sets.at(-1)
        return {
          load: kgToInput(last ? last.load_kg : item.target_load_kg, unit),
          reps: String(last?.reps ?? item.reps_min),
          done: false,
        }
      }),
    })),
    current: 0,
    notes: '',
    cardio: null,
    restEndsAt: null,
    restTotal: 0,
  }
}

const SET_INPUT =
  'bg-surface-2 ring-border text-text placeholder:text-muted focus:ring-primary h-12 w-full min-w-0 rounded-xl px-3 text-center text-lg font-semibold tabular-nums ring-1 ring-inset focus:ring-2 focus:outline-none'

type RecordFlag = { maxLoad: boolean; bestSet: boolean }

/** Beats the best marks known before this session (the first time is not a record). */
function recordOf(item: WorkoutPlanExercise, set: DraftSet, unit: WeightUnit): RecordFlag | null {
  const kg = inputToKg(set.load, unit)
  const reps = Number(set.reps)
  if (!set.done || !item.best || kg === null || !(reps > 0)) return null
  const maxLoad = kg > item.best.max_load.load_kg
  const bestSet = kg * reps > item.best.best_set.load_kg * item.best.best_set.reps
  return maxLoad || bestSet ? { maxLoad, bestSet } : null
}

/** Filled in (a load and reps) but not checked: probably done, the person just forgot the ✓. */
function looksDone(set: DraftSet, unit: WeightUnit): boolean {
  return !set.done && inputToKg(set.load, unit) !== null && Number(set.reps) > 0
}

function markFilledAsDone(draft: SessionDraft, unit: WeightUnit): SessionDraft {
  return {
    ...draft,
    exercises: draft.exercises.map((e) => ({
      ...e,
      sets: e.sets.map((s) => (looksDone(s, unit) ? { ...s, done: true } : s)),
    })),
  }
}

function toPayload(draft: SessionDraft, unit: WeightUnit): SessionPayload {
  const minutes = draft.cardio ? Number(draft.cardio.minutes) : 0
  return {
    source: 'full',
    workout_plan_day_id: draft.dayId,
    name: draft.name,
    started_at: draft.startedAt,
    finished_at: new Date().toISOString(),
    notes: draft.notes.trim() || null,
    exercises: draft.exercises.map((e) => ({
      exercise_id: e.item.exercise.id,
      sets: e.sets.map((s) => ({
        load_kg: inputToKg(s.load, unit),
        reps: Math.max(0, Math.min(200, Math.trunc(Number(s.reps)) || 0)),
        completed: s.done,
      })),
    })),
    cardio:
      draft.cardio && Number.isInteger(minutes) && minutes >= 1 && minutes <= 600
        ? { type: draft.cardio.type, minutes }
        : null,
  }
}

type Summary = {
  name: string
  durationSeconds: number
  volumeKg: number
  doneSets: number
  records: { name: string; flag: RecordFlag; set: DraftSet }[]
  queued: boolean
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [active])
  return now
}

/** Treino → Sessão ativa (SPEC 6.4, 5.7; phases 8.5 and 8.6): full screen, works offline. */
export function SessionPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const { data: user } = useMe()
  const plan = useCurrentPlan()
  useOutboxSync(user?.id)
  const unit: WeightUnit = user?.preferences.weight_unit ?? 'kg'
  const dayId = params.get('dia') ? Number(params.get('dia')) : null

  const [draft, setDraft] = useState<SessionDraft | null | undefined>(undefined)
  const [conflict, setConflict] = useState<SessionDraft | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  const [confirmFilled, setConfirmFilled] = useState(0)
  const loaded = useRef(false)

  useEffect(() => {
    document.title = `${t('workout.session.title')} · ${t('app.name')}`
  }, [t])

  // Resume the session in progress, or start the chosen day.
  useEffect(() => {
    if (!user || loaded.current || (dayId !== null && !plan.data && !plan.isError)) return
    loaded.current = true
    void (async () => {
      const saved = await draftStore.load(user.id)
      const day = plan.data?.plan?.days.find((d) => d.id === dayId)
      if (saved && (dayId === null || saved.dayId === dayId)) setDraft(saved)
      else if (saved && day) setConflict(saved)
      else if (day) setDraft(buildDraft(day, unit))
      else setDraft(null)
    })()
  }, [user, plan.data, plan.isError, dayId, unit])

  // Every change is kept on the device right away.
  useEffect(() => {
    if (user && draft) void draftStore.save(user.id, draft)
  }, [user, draft])

  const change = useCallback((fn: (d: SessionDraft) => SessionDraft) => setDraft((d) => (d ? fn(d) : d)), [])

  if (summary) return <SessionSummary summary={summary} unit={unit} />
  if (conflict) {
    const day = plan.data?.plan?.days.find((d) => d.id === dayId)
    return (
      <div className="mx-auto grid max-w-xl gap-4 p-4">
        <Card className="grid gap-4">
          <CardTitle>{t('workout.session.conflictTitle')}</CardTitle>
          <p className="text-muted">{t('workout.session.conflictText', { name: conflict.name })}</p>
          <Button
            size="lg"
            onClick={() => {
              setDraft(conflict)
              setConflict(null)
            }}
          >
            {t('workout.session.resume', { name: conflict.name })}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            onClick={() => {
              if (day) setDraft(buildDraft(day, unit))
              setConflict(null)
            }}
          >
            {t('workout.session.discardAndStart', { name: day?.name ?? '' })}
          </Button>
        </Card>
      </div>
    )
  }
  if (draft === null) return <Navigate to={ROUTES.workout} replace />
  if (draft === undefined) {
    return plan.isError ? (
      <Alert tone="error">{errorMessage(plan.error, t)}</Alert>
    ) : (
      <p className="text-muted p-4">{t('appPages.loading')}</p>
    )
  }

  /**
   * `ask`: first asks about sets filled in without ✓; `mark`: counts them as done; `keep`: as they are.
   * `force` skips the "no set checked" question.
   */
  const finish = async (filled: 'ask' | 'mark' | 'keep' = 'ask', force = false) => {
    if (!user) return
    const unchecked = draft.exercises.flatMap((e) => e.sets).filter((s) => looksDone(s, unit)).length
    if (filled === 'ask' && unchecked > 0) {
      setConfirmFilled(unchecked)
      return
    }
    const session = filled === 'mark' ? markFilledAsDone(draft, unit) : draft
    if (session !== draft) setDraft(session)
    const doneSets = session.exercises.flatMap((e) => e.sets).filter((s) => s.done)
    if (!force && doneSets.length === 0) {
      setConfirmEmpty(true)
      return
    }
    const payload = toPayload(session, unit)
    const records = session.exercises.flatMap((e) => {
      const flags = e.sets.map((s) => ({ set: s, flag: recordOf(e.item, s, unit) })).filter((r) => r.flag)
      // One line per exercise: its strongest set.
      const top = flags.sort(
        (a, b) => (inputToKg(b.set.load, unit) ?? 0) - (inputToKg(a.set.load, unit) ?? 0),
      )[0]
      return top?.flag ? [{ name: e.item.exercise.name, flag: top.flag, set: top.set }] : []
    })
    const result: Summary = {
      name: session.name,
      durationSeconds: (Date.parse(payload.finished_at) - Date.parse(payload.started_at)) / 1000,
      volumeKg: payload.exercises
        .flatMap((e) => e.sets)
        .filter((s) => s.completed)
        .reduce((sum, s) => sum + (s.load_kg ?? 0) * s.reps, 0),
      doneSets: doneSets.length,
      records,
      queued: true,
    }
    await draftStore.clear(user.id)
    const sent = await enqueue(user.id, { kind: 'session', id: session.id, payload })
    if (sent > 0) WORKOUT_QUERY_KEYS.forEach((k) => void queryClient.invalidateQueries({ queryKey: k }))
    setSummary({ ...result, queued: sent === 0 })
  }

  const discard = async () => {
    if (user) await draftStore.clear(user.id)
    await navigate(ROUTES.workout, { replace: true })
  }

  return (
    <ActiveSession
      draft={draft}
      unit={unit}
      change={change}
      onFinish={() => finish()}
      onLeave={() => setLeaving(true)}
    >
      <Modal
        open={leaving}
        onOpenChange={setLeaving}
        title={t('workout.session.leaveTitle')}
        description={t('workout.session.leaveText')}
        footer={
          <>
            <Button variant="danger" onClick={discard}>
              {t('workout.session.discard')}
            </Button>
            <Button onClick={() => navigate(ROUTES.workout)}>{t('workout.session.later')}</Button>
          </>
        }
      />
      <Modal
        open={confirmFilled > 0}
        onOpenChange={(open) => !open && setConfirmFilled(0)}
        title={t('workout.session.filledTitle')}
        description={t('workout.session.filledText', { count: confirmFilled })}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirmFilled(0)
                void finish('keep')
              }}
            >
              {t('workout.session.filledKeep')}
            </Button>
            <Button
              onClick={() => {
                setConfirmFilled(0)
                void finish('mark')
              }}
            >
              {t('workout.session.filledMark')}
            </Button>
          </>
        }
      />
      <Modal
        open={confirmEmpty}
        onOpenChange={setConfirmEmpty}
        title={t('workout.session.emptyTitle')}
        description={t('workout.session.emptyText')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmEmpty(false)}>
              {t('workout.session.keepGoing')}
            </Button>
            <Button
              onClick={() => {
                setConfirmEmpty(false)
                void finish('keep', true)
              }}
            >
              {t('workout.session.finishAnyway')}
            </Button>
          </>
        }
      />
    </ActiveSession>
  )
}

function ActiveSession({
  draft,
  unit,
  change,
  onFinish,
  onLeave,
  children,
}: {
  draft: SessionDraft
  unit: WeightUnit
  change: (fn: (d: SessionDraft) => SessionDraft) => void
  onFinish: () => void
  onLeave: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const now = useNow(true)
  const resting = draft.restEndsAt !== null && draft.restEndsAt > now
  const restLeft = draft.restEndsAt === null ? 0 : (draft.restEndsAt - now) / 1000
  const exercise = draft.exercises[draft.current]
  const wasResting = useRef(false)

  // End of rest: a short vibration where the phone allows it.
  useEffect(() => {
    if (wasResting.current && !resting) navigator.vibrate?.([200, 100, 200])
    wasResting.current = resting
  }, [resting])

  const setSet = (setIndex: number, patch: Partial<DraftSet>) =>
    change((d) => ({
      ...d,
      exercises: d.exercises.map((e, i) =>
        i === d.current ? { ...e, sets: e.sets.map((s, j) => (j === setIndex ? { ...s, ...patch } : s)) } : e,
      ),
    }))

  const toggle = (setIndex: number) => {
    const done = !exercise.sets[setIndex].done
    setSet(setIndex, { done })
    // SPEC 5.7: checking a set starts the rest timer.
    if (done) {
      const rest = exercise.item.rest_seconds
      change((d) => ({ ...d, restEndsAt: Date.now() + rest * 1000, restTotal: rest }))
    }
  }

  const go = (index: number) => change((d) => ({ ...d, current: index }))

  return (
    <div className="bg-bg min-h-dvh pb-40">
      <header className="bg-bg/95 border-border sticky top-0 z-20 flex items-center gap-2 border-b px-3 py-2 backdrop-blur">
        <Button variant="ghost" onClick={onLeave} aria-label={t('workout.session.leave')}>
          <X className="size-5" aria-hidden />
        </Button>
        <div className="grid min-w-0 flex-1">
          <span className="truncate font-bold">{draft.name}</span>
          <span className="text-muted inline-flex items-center gap-1 text-sm tabular-nums">
            <Clock className="size-3.5" aria-hidden />
            <span aria-label={t('workout.session.elapsed')}>
              {clock((now - Date.parse(draft.startedAt)) / 1000)}
            </span>
          </span>
        </div>
        <Button onClick={onFinish}>{t('workout.session.finish')}</Button>
      </header>

      <main className="mx-auto grid max-w-xl gap-4 p-4">
        <nav aria-label={t('workout.session.exercises')} className="-mx-4 overflow-x-auto px-4">
          <ol className="flex gap-2">
            {draft.exercises.map((e, i) => {
              const complete = e.sets.every((s) => s.done)
              return (
                <li key={e.item.id}>
                  <button
                    type="button"
                    onClick={() => go(i)}
                    aria-current={i === draft.current ? 'step' : undefined}
                    aria-label={t('workout.session.goTo', { index: i + 1, name: e.item.exercise.name })}
                    className={cn(
                      'grid size-11 place-items-center rounded-full text-sm font-bold ring-1 ring-inset',
                      i === draft.current
                        ? 'bg-primary text-on-primary ring-primary'
                        : complete
                          ? 'bg-success/15 text-success ring-success/40'
                          : 'bg-surface-2 text-muted ring-border',
                    )}
                  >
                    {complete && i !== draft.current ? <Check className="size-4" aria-hidden /> : i + 1}
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>

        <ExerciseCard
          key={exercise.item.id}
          entry={exercise}
          index={draft.current}
          total={draft.exercises.length}
          unit={unit}
          onSet={setSet}
          onToggle={toggle}
          onAddSet={() =>
            change((d) => ({
              ...d,
              exercises: d.exercises.map((e, i) =>
                i === d.current
                  ? { ...e, sets: [...e.sets, { ...(e.sets.at(-1) ?? { load: '', reps: '' }), done: false }] }
                  : e,
              ),
            }))
          }
        />

        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="lg"
            className="flex-1"
            disabled={draft.current === 0}
            onClick={() => go(draft.current - 1)}
          >
            <ChevronLeft className="size-5" aria-hidden />
            {t('workout.session.previous')}
          </Button>
          <Button
            variant="secondary"
            size="lg"
            className="flex-1"
            disabled={draft.current === draft.exercises.length - 1}
            onClick={() => go(draft.current + 1)}
          >
            {t('workout.session.next')}
            <ChevronRight className="size-5" aria-hidden />
          </Button>
        </div>

        <CardioSection draft={draft} change={change} />

        <Textarea
          label={t('workout.session.notes')}
          value={draft.notes}
          maxLength={1000}
          onChange={(e) => change((d) => ({ ...d, notes: e.target.value }))}
        />

        <Button size="lg" onClick={onFinish}>
          {t('workout.session.finish')}
        </Button>
      </main>

      {resting && (
        <div
          role="timer"
          aria-label={t('workout.session.rest')}
          className="bg-surface ring-border fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] ring-1"
        >
          <Timer className="text-primary size-6" aria-hidden />
          <div className="grid flex-1">
            <span className="text-muted text-xs font-semibold uppercase">{t('workout.session.rest')}</span>
            <span className="text-3xl font-extrabold tabular-nums">{clock(restLeft)}</span>
          </div>
          <Button
            variant="secondary"
            onClick={() => change((d) => ({ ...d, restEndsAt: (d.restEndsAt ?? Date.now()) + 15_000 }))}
          >
            {t('workout.session.plus15')}
          </Button>
          <Button variant="ghost" onClick={() => change((d) => ({ ...d, restEndsAt: null }))}>
            {t('workout.session.skipRest')}
          </Button>
        </div>
      )}
      {children}
    </div>
  )
}

function ExerciseCard({
  entry,
  index,
  total,
  unit,
  onSet,
  onToggle,
  onAddSet,
}: {
  entry: DraftExercise
  index: number
  total: number
  unit: WeightUnit
  onSet: (i: number, patch: Partial<DraftSet>) => void
  onToggle: (i: number) => void
  onAddSet: () => void
}) {
  const { t } = useTranslation()
  const { item } = entry

  return (
    <Card className="grid gap-4">
      <div className="flex items-center gap-3">
        <ExerciseThumb url={item.exercise.image_url} className="size-20" />
        <div className="grid gap-0.5">
          <span className="text-muted text-xs font-semibold uppercase">
            {t('workout.session.position', { index: index + 1, total })}
          </span>
          <h1 className="text-xl leading-tight font-extrabold">{item.exercise.name}</h1>
          <span className="text-muted text-sm">{prescription(item, t)}</span>
        </div>
      </div>

      {item.exercise.caution && (
        <p className="bg-warning/10 flex gap-2 rounded-xl p-3 text-sm">
          <TriangleAlert className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold">{t('exercise.fields.caution')}:</span> {item.exercise.caution}
          </span>
        </p>
      )}
      <div className="bg-surface-2 grid gap-1 rounded-xl p-3 text-sm">
        <span className="text-muted text-xs font-semibold uppercase">{t('workout.session.lastTime')}</span>
        {item.last ? (
          <span className="font-semibold">
            {item.last.sets.map((s) => formatSet(s, unit, t)).join(' · ')}
          </span>
        ) : (
          <span className="text-muted">{t('workout.session.firstTime')}</span>
        )}
        {item.target_load_kg !== null && (
          <span className="text-muted">
            {t('workout.plan.targetLoad', { load: formatLoad(item.target_load_kg, unit, t) })}
          </span>
        )}
      </div>
      {shouldAddLoad(item) && (
        <p className="text-success flex items-center gap-2 text-sm font-semibold">
          <TrendingUp className="size-4" aria-hidden />
          {t('workout.session.addLoad')}
        </p>
      )}

      <div
        className="text-muted grid grid-cols-[3rem_1fr_1fr_3rem] gap-2 px-2 text-xs font-semibold uppercase"
        aria-hidden
      >
        <span>{t('workout.session.set')}</span>
        <span>{t('workout.session.load', { unit })}</span>
        <span>{t('workout.session.reps')}</span>
        <span />
      </div>
      <ol className="-mt-2 grid gap-2" aria-label={t('workout.session.sets')}>
        {entry.sets.map((set, i) => {
          const record = recordOf(item, set, unit)
          const label = t('workout.session.setN', { n: i + 1 })
          return (
            <li
              key={i}
              className={cn(
                'grid grid-cols-[3rem_1fr_1fr_3rem] items-center gap-2 rounded-xl p-2 transition-colors',
                set.done && 'bg-success/10',
              )}
            >
              <span className="text-muted text-center text-sm font-bold">{i + 1}</span>
              <input
                aria-label={`${label} · ${t('workout.session.load', { unit })}`}
                inputMode="decimal"
                value={set.load}
                placeholder={t('workout.session.bodyweightShort')}
                onChange={(e) => onSet(i, { load: e.target.value })}
                className={SET_INPUT}
              />
              <input
                aria-label={`${label} · ${t('workout.session.reps')}`}
                inputMode="numeric"
                value={set.reps}
                onChange={(e) => onSet(i, { reps: e.target.value })}
                className={SET_INPUT}
              />
              <button
                type="button"
                onClick={() => onToggle(i)}
                aria-pressed={set.done}
                aria-label={t(set.done ? 'workout.session.uncheck' : 'workout.session.check', { n: i + 1 })}
                className={cn(
                  'grid size-12 place-items-center rounded-xl ring-1 transition-colors ring-inset',
                  set.done
                    ? 'bg-success text-on-primary ring-success'
                    : 'bg-surface-2 text-muted ring-border',
                )}
              >
                <Check className="size-6" aria-hidden />
              </button>
              {record && (
                <span className="text-warning col-span-4 flex items-center gap-1 pl-12 text-sm font-bold">
                  <Trophy className="size-4" aria-hidden />
                  {t('workout.session.record')}
                </span>
              )}
            </li>
          )
        })}
      </ol>
      <Button variant="ghost" onClick={onAddSet} className="sm:w-fit">
        <Plus className="size-4" aria-hidden />
        {t('workout.session.addSet')}
      </Button>
    </Card>
  )
}

function CardioSection({
  draft,
  change,
}: {
  draft: SessionDraft
  change: (fn: (d: SessionDraft) => SessionDraft) => void
}) {
  const { t } = useTranslation()
  if (!draft.cardio) {
    return (
      <Button
        variant="ghost"
        className="sm:w-fit"
        onClick={() => change((d) => ({ ...d, cardio: { type: 'walking', minutes: '20' } }))}
      >
        <Plus className="size-4" aria-hidden />
        {t('workout.session.addCardio')}
      </Button>
    )
  }
  const cardio = draft.cardio
  return (
    <Card className="grid gap-3">
      <div className="flex items-center justify-between">
        <CardTitle>{t('workout.cardio.title')}</CardTitle>
        <Button variant="ghost" onClick={() => change((d) => ({ ...d, cardio: null }))}>
          {t('workout.session.removeCardio')}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Select
          label={t('workout.cardio.type')}
          value={cardio.type}
          onChange={(e) =>
            change((d) => ({ ...d, cardio: { ...cardio, type: e.target.value as CardioType } }))
          }
          options={CARDIO_TYPES.map((c) => ({ value: c, label: t(`workout.cardio.types.${c}`) }))}
        />
        <Input
          label={t('workout.cardio.minutes')}
          inputMode="numeric"
          suffix="min"
          value={cardio.minutes}
          onChange={(e) => change((d) => ({ ...d, cardio: { ...cardio, minutes: e.target.value } }))}
        />
      </div>
    </Card>
  )
}

/** SPEC 5.7: duration, total volume (Σ load × reps) and records. */
function SessionSummary({ summary, unit }: { summary: Summary; unit: WeightUnit }) {
  const { t } = useTranslation()
  return (
    <div className="mx-auto grid max-w-xl gap-4 p-4">
      <Card className="grid gap-4">
        <Trophy className="text-primary size-10" aria-hidden />
        <h1 className="text-3xl font-extrabold uppercase italic">{t('workout.summary.title')}</h1>
        <p className="text-muted">{summary.name}</p>
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div className="bg-surface-2 grid gap-1 rounded-xl p-3">
            <dt className="text-muted text-xs uppercase">{t('workout.summary.duration')}</dt>
            <dd className="font-bold">{formatDuration(summary.durationSeconds, t)}</dd>
          </div>
          <div className="bg-surface-2 grid gap-1 rounded-xl p-3">
            <dt className="text-muted text-xs uppercase">{t('workout.summary.volume')}</dt>
            <dd className="font-bold">{formatLoad(summary.volumeKg, unit, t)}</dd>
          </div>
          <div className="bg-surface-2 grid gap-1 rounded-xl p-3">
            <dt className="text-muted text-xs uppercase">{t('workout.summary.sets')}</dt>
            <dd className="font-bold">{summary.doneSets}</dd>
          </div>
        </dl>
        {summary.records.length > 0 && (
          <div className="grid gap-2">
            <h2 className="flex items-center gap-2 font-bold">
              <Trophy className="text-warning size-5" aria-hidden />
              {t('workout.summary.records', { count: summary.records.length })}
            </h2>
            <ul className="grid gap-1 text-sm">
              {summary.records.map((r) => (
                <li key={r.name}>
                  <span className="font-semibold">{r.name}</span> ·{' '}
                  {formatSet({ load_kg: inputToKg(r.set.load, unit), reps: Number(r.set.reps) }, unit, t)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {summary.queued && <Alert tone="warning">{t('workout.summary.queued')}</Alert>}
        <ButtonLink to={ROUTES.workout} size="lg">
          {t('workout.summary.back')}
        </ButtonLink>
      </Card>
    </div>
  )
}
