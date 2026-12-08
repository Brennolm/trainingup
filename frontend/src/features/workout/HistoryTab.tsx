import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, ChevronLeft, ChevronRight, Footprints, Trophy } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { Modal } from '../../components/ui/Modal'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { cn } from '../../lib/cn'
import type { WeightUnit } from '../auth/types'
import { errorMessage } from '../auth/errors'
import { useMe } from '../auth/useAuth'
import { formatDuration, formatLoad, formatSet, localDate } from './format'
import { LoadChart } from './LoadChart'
import { PendingSyncNotice } from './PendingSyncNotice'
import { sessionsApi, type SessionSummary } from './sessionsApi'

type View = 'sessions' | 'loads'

/** Treino → Histórico (SPEC 6.4, phase 8.7): calendar + sessions, and load progress per exercise. */
export function HistoryTab() {
  const { t } = useTranslation()
  const [view, setView] = useState<View>('sessions')
  return (
    <div className="grid gap-4">
      <PendingSyncNotice />
      <SegmentedControl<View>
        label={t('workout.history.view')}
        value={view}
        onChange={setView}
        options={[
          { value: 'sessions', label: t('workout.history.sessions') },
          { value: 'loads', label: t('workout.history.loads') },
        ]}
      />
      {view === 'sessions' ? <Sessions /> : <LoadProgress />}
    </div>
  )
}

function monthRange(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0)
  return { first, last, from: localDate(first), to: localDate(last) }
}

function Sessions() {
  const { t, i18n } = useTranslation()
  const { data: user } = useMe()
  const unit: WeightUnit = user?.preferences.weight_unit ?? 'kg'
  const [thisMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [month, setMonth] = useState(thisMonth)
  const [open, setOpen] = useState<string | null>(null)
  const { first, last, from, to } = monthRange(month)
  const query = useQuery({
    queryKey: ['workout-history', from, to],
    queryFn: () => sessionsApi.history(from, to),
  })

  // Trained days of the month (session or cardio), by local date.
  const trained = useMemo(() => {
    const days = new Set<string>()
    query.data?.sessions.forEach((s) => days.add(localDate(new Date(s.started_at))))
    query.data?.cardio.forEach((c) => days.add(c.performed_on))
    return days
  }, [query.data])

  const shift = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))
  const isCurrentMonth = month.getTime() >= thisMonth.getTime()
  const title = new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(month)
  // Monday-first grid.
  const lead = (first.getDay() + 6) % 7
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: last.getDate() }, (_, i) => i + 1)]
  const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

  return (
    <div className="grid gap-4">
      <Card className="grid gap-3">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" onClick={() => shift(-1)} aria-label={t('workout.history.previousMonth')}>
            <ChevronLeft className="size-5" aria-hidden />
          </Button>
          <h2 className="font-bold first-letter:uppercase" aria-live="polite">
            {title}
          </h2>
          <Button
            variant="ghost"
            onClick={() => shift(1)}
            disabled={isCurrentMonth}
            aria-label={t('workout.history.nextMonth')}
          >
            <ChevronRight className="size-5" aria-hidden />
          </Button>
        </div>
        <div
          className="grid grid-cols-7 gap-1 text-center text-sm"
          role="grid"
          aria-label={t('workout.history.calendar')}
        >
          {weekdays.map((w) => (
            <span key={w} className="text-muted text-xs font-semibold uppercase" aria-hidden>
              {t(`workout.history.weekdayShort.${w}`)}
            </span>
          ))}
          {cells.map((day, i) => {
            const date = day ? localDate(new Date(month.getFullYear(), month.getMonth(), day)) : ''
            const done = day !== null && trained.has(date)
            return (
              <span
                key={i}
                role={day ? 'gridcell' : undefined}
                aria-label={day ? `${day}${done ? ` · ${t('workout.history.trained')}` : ''}` : undefined}
                className={cn(
                  'grid aspect-square place-items-center rounded-lg font-semibold',
                  done ? 'bg-primary text-on-primary' : day ? 'text-text' : '',
                )}
              >
                {day}
              </span>
            )
          })}
        </div>
      </Card>

      {query.isPending && <p className="text-muted">{t('appPages.loading')}</p>}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {query.data && query.data.sessions.length === 0 && query.data.cardio.length === 0 && (
        <p className="text-muted">{t('workout.history.empty')}</p>
      )}
      {query.data && (
        <ul className="grid gap-2" aria-label={t('workout.history.sessions')}>
          {query.data.sessions.map((s) => (
            <li key={s.id}>
              <SessionRow session={s} unit={unit} onOpen={() => setOpen(s.id)} />
            </li>
          ))}
          {query.data.cardio.map((c) => (
            <li key={c.id}>
              <Card className="flex items-center gap-3">
                <Footprints className="text-primary size-6" aria-hidden />
                <div className="grid">
                  <span className="font-semibold">
                    {t('workout.history.cardioLine', {
                      type: t(`workout.cardio.types.${c.type}`),
                      minutes: c.minutes,
                    })}
                  </span>
                  <span className="text-muted text-sm">
                    {new Intl.DateTimeFormat(i18n.language, {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    }).format(new Date(`${c.performed_on}T12:00:00`))}
                  </span>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {open && <SessionDetailModal id={open} unit={unit} onClose={() => setOpen(null)} />}
    </div>
  )
}

function SessionRow({
  session,
  unit,
  onOpen,
}: {
  session: SessionSummary
  unit: WeightUnit
  onOpen: () => void
}) {
  const { t, i18n } = useTranslation()
  const date = new Intl.DateTimeFormat(i18n.language, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(session.started_at))
  const quick = session.source === 'quick_check'
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={quick}
      className="bg-surface ring-border hover:ring-primary disabled:hover:ring-border flex min-h-11 w-full items-center gap-3 rounded-2xl p-4 text-left ring-1 transition-shadow ring-inset disabled:cursor-default"
    >
      <CheckCircle2 className="text-success size-6 shrink-0" aria-hidden />
      <span className="grid min-w-0 flex-1">
        <span className="truncate font-semibold">{session.name ?? t('workout.history.untitled')}</span>
        <span className="text-muted text-sm first-letter:uppercase">
          {quick
            ? t('workout.history.quickLine', { date })
            : t('workout.history.sessionLine', {
                date,
                duration: formatDuration(session.duration_seconds, t),
                volume: formatLoad(session.volume_kg, unit, t),
              })}
        </span>
      </span>
    </button>
  )
}

function SessionDetailModal({ id, unit, onClose }: { id: string; unit: WeightUnit; onClose: () => void }) {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['workout-history', 'session', id],
    queryFn: () => sessionsApi.show(id),
  })
  const s = query.data
  const recordFor = (exerciseId: number) => s?.records.filter((r) => r.exercise_id === exerciseId) ?? []

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={s?.name ?? t('workout.history.untitled')}>
      {query.isPending && <p className="text-muted">{t('appPages.loading')}</p>}
      {query.isError && <Alert tone="error">{errorMessage(query.error, t)}</Alert>}
      {s && (
        <div className="grid gap-4">
          <p className="text-muted text-sm">
            {t('workout.history.detailLine', {
              duration: formatDuration(s.duration_seconds, t),
              volume: formatLoad(s.volume_kg, unit, t),
              sets: s.completed_sets,
            })}
          </p>
          {s.exercises.map((e) => (
            <div key={e.exercise.id} className="grid gap-1">
              <h3 className="flex items-center gap-2 font-semibold">
                {e.exercise.name}
                {recordFor(e.exercise.id).length > 0 && (
                  <span className="text-warning inline-flex items-center gap-1 text-xs font-bold uppercase">
                    <Trophy className="size-3.5" aria-hidden />
                    {t('workout.session.record')}
                  </span>
                )}
              </h3>
              <ol className="text-muted grid gap-0.5 text-sm">
                {e.sets.map((set) => (
                  <li key={set.set_number} className={cn(!set.completed && 'line-through opacity-60')}>
                    {t('workout.history.setLine', { n: set.set_number, value: formatSet(set, unit, t) })}
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {s.cardio.map((c) => (
            <p key={c.id} className="text-sm">
              {t('workout.history.cardioLine', {
                type: t(`workout.cardio.types.${c.type}`),
                minutes: c.minutes,
              })}
            </p>
          ))}
          {s.notes && (
            <div className="bg-surface-2 grid gap-1 rounded-xl p-3 text-sm">
              <span className="text-muted text-xs font-semibold uppercase">{t('workout.session.notes')}</span>
              <p className="whitespace-pre-line">{s.notes}</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

/**
 * Load progress (phase 8.7): pick an exercise → heaviest load per session + personal records.
 * Also the Cargas tab of Progresso (phase 9).
 */
export function LoadProgress() {
  const { t } = useTranslation()
  const { data: user } = useMe()
  const unit: WeightUnit = user?.preferences.weight_unit ?? 'kg'
  const list = useQuery({ queryKey: ['exercise-progress', 'list'], queryFn: sessionsApi.loggedExercises })
  const [chosen, setChosen] = useState<number | null>(null)
  const exerciseId = chosen ?? list.data?.[0]?.id ?? null
  const progress = useQuery({
    queryKey: ['exercise-progress', exerciseId],
    queryFn: () => sessionsApi.progress(exerciseId as number),
    enabled: exerciseId !== null,
  })

  if (list.isPending) return <p className="text-muted">{t('appPages.loading')}</p>
  if (list.isError) return <Alert tone="error">{errorMessage(list.error, t)}</Alert>
  if (list.data.length === 0) return <p className="text-muted">{t('workout.history.loadsEmpty')}</p>

  const records = progress.data?.records
  return (
    <div className="grid gap-4">
      <Select
        label={t('workout.history.exercise')}
        value={String(exerciseId)}
        onChange={(e) => setChosen(Number(e.target.value))}
        options={list.data.map((e) => ({ value: String(e.id), label: e.name }))}
      />
      {progress.isError && <Alert tone="error">{errorMessage(progress.error, t)}</Alert>}
      {records && (
        <div className="grid grid-cols-2 gap-2">
          <Card className="grid gap-1">
            <span className="text-muted flex items-center gap-1 text-xs font-semibold uppercase">
              <Trophy className="text-warning size-3.5" aria-hidden />
              {t('workout.history.maxLoad')}
            </span>
            <span className="text-xl font-extrabold">{formatSet(records.max_load, unit, t)}</span>
          </Card>
          <Card className="grid gap-1">
            <span className="text-muted flex items-center gap-1 text-xs font-semibold uppercase">
              <Trophy className="text-warning size-3.5" aria-hidden />
              {t('workout.history.bestSet')}
            </span>
            <span className="text-xl font-extrabold">{formatSet(records.best_set, unit, t)}</span>
          </Card>
        </div>
      )}
      {progress.data && (
        <Card className="grid gap-3">
          <CardTitle>
            {t('workout.history.chartTitle', { name: progress.data.exercise.name, unit })}
          </CardTitle>
          {progress.data.points.length === 0 ? (
            <p className="text-muted">{t('workout.history.noLoads')}</p>
          ) : (
            <LoadChart points={progress.data.points} unit={unit} />
          )}
        </Card>
      )}
    </div>
  )
}
