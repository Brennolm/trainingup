import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/Button'
import type { WeightUnit } from '../auth/types'
import { kgToLb } from '../../lib/units'
import { formatSet, loadValue } from './format'
import type { ExerciseProgress } from './sessionsApi'

const W = 320
const H = 180
const PAD = { top: 12, right: 12, bottom: 24, left: 36 }

/** Round step for ~4 grid lines. */
function niceStep(range: number) {
  const raw = range / 4 || 1
  const mag = 10 ** Math.floor(Math.log10(raw))
  return ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag
}

/**
 * Heaviest load per session (one series, so no legend: the card title names it). Line 2px,
 * markers ≥ 8px, recessive grid; tap/hover/focus a point for its tooltip; table view for
 * screen readers and anyone who prefers numbers.
 */
export function LoadChart({ points, unit }: { points: ExerciseProgress['points']; unit: WeightUnit }) {
  const { t, i18n } = useTranslation()
  const [active, setActive] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const shortDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short' }).format(new Date(iso))

  const values = points.map((p) => (unit === 'lb' ? kgToLb(p.max_load_kg) : p.max_load_kg))
  const step = niceStep(Math.max(...values) - Math.min(...values))
  const yMin = Math.max(0, Math.floor(Math.min(...values) / step) * step - (values.length === 1 ? step : 0))
  const yMax = Math.ceil(Math.max(...values) / step) * step + (Math.max(...values) % step === 0 ? step : 0)
  const ticks: number[] = []
  for (let v = yMin; v <= yMax + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100)

  const x = (i: number) =>
    points.length === 1
      ? (PAD.left + W - PAD.right) / 2
      : PAD.left + (i * (W - PAD.left - PAD.right)) / (points.length - 1)
  const y = (v: number) => PAD.top + ((yMax - v) * (H - PAD.top - PAD.bottom)) / (yMax - yMin || 1)
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const tip = active === null ? null : points[active]

  return (
    <div className="grid gap-2">
      {!table && (
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={t('workout.history.chartLabel', { count: points.length })}
            onMouseLeave={() => setActive(null)}
          >
            {ticks.map((v) => (
              <g key={v}>
                <line
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={y(v)}
                  y2={y(v)}
                  className="stroke-border"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 6}
                  y={y(v)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-muted text-[10px]"
                >
                  {new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(v)}
                </text>
              </g>
            ))}
            <text x={x(0)} y={H - 6} textAnchor="start" className="fill-muted text-[10px]">
              {shortDate(points[0].date)}
            </text>
            {points.length > 1 && (
              <text x={x(points.length - 1)} y={H - 6} textAnchor="end" className="fill-muted text-[10px]">
                {shortDate(points[points.length - 1].date)}
              </text>
            )}
            {active !== null && (
              <line
                x1={x(active)}
                x2={x(active)}
                y1={PAD.top}
                y2={H - PAD.bottom}
                className="stroke-muted"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            )}
            <path d={path} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" />
            {values.map((v, i) => (
              <g key={points[i].session_id}>
                <circle cx={x(i)} cy={y(v)} r={4.5} className="fill-primary stroke-surface" strokeWidth={2} />
                {/* Bigger invisible hit target, also reachable by keyboard. */}
                <circle
                  cx={x(i)}
                  cy={y(v)}
                  r={14}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`${shortDate(points[i].date)}: ${loadValue(points[i].max_load_kg, unit)} ${unit}`}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(i)}
                  className="cursor-pointer focus:outline-none"
                />
              </g>
            ))}
          </svg>
          {tip && active !== null && (
            <div
              role="status"
              className="bg-surface ring-border pointer-events-none absolute top-0 grid -translate-x-1/2 gap-0.5 rounded-lg px-3 py-2 text-xs shadow-lg ring-1"
              style={{ left: `${(x(active) / W) * 100}%` }}
            >
              <span className="text-muted">{shortDate(tip.date)}</span>
              <span className="font-bold">
                {t('workout.history.tipMax', {
                  value: formatSet({ load_kg: tip.max_load_kg, reps: tip.reps_at_max }, unit, t),
                })}
              </span>
              <span>{t('workout.history.tipBest', { value: formatSet(tip.best_set, unit, t) })}</span>
            </div>
          )}
        </div>
      )}
      {table && (
        <table className="w-full text-sm">
          <caption className="sr-only">{t('workout.history.chartLabel', { count: points.length })}</caption>
          <thead>
            <tr className="text-muted text-left text-xs uppercase">
              <th className="py-1 font-semibold">{t('workout.history.date')}</th>
              <th className="py-1 font-semibold">{t('workout.history.maxLoad')}</th>
              <th className="py-1 font-semibold">{t('workout.history.bestSet')}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.session_id} className="border-border border-t">
                <td className="py-1.5">{shortDate(p.date)}</td>
                <td className="py-1.5 font-semibold">
                  {formatSet({ load_kg: p.max_load_kg, reps: p.reps_at_max }, unit, t)}
                </td>
                <td className="py-1.5">{formatSet(p.best_set, unit, t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Button variant="ghost" onClick={() => setTable(!table)} className="justify-self-start">
        {t(table ? 'workout.history.showChart' : 'workout.history.showTable')}
      </Button>
    </div>
  )
}
