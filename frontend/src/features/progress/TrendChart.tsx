import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/Button'
import { daysBetween } from './stats'

const W = 320
const H = 180
const PAD = { top: 12, right: 12, bottom: 24, left: 36 }

/** Values already in the person's unit; `trend` is the 7-day average (weight only). */
export type TrendPoint = { date: string; value: number; trend?: number }

type Props = {
  points: TrendPoint[]
  /** Accessible name of the chart and caption of the table. */
  label: string
  format: (value: number) => string
  /** Legend and column names. With `trendLabel`, the trend is the line and the days are dots. */
  valueLabel: string
  trendLabel?: string
}

/** Round step for ~4 grid lines. */
function niceStep(range: number) {
  const raw = range / 4 || 1
  const mag = 10 ** Math.floor(Math.log10(raw))
  return ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag
}

/**
 * Line over time (x by date, so gaps between entries show). With a trend: the moving average is
 * the line, in front, and each day is a lighter dot (SPEC 5.8). Tap/hover/focus a point for its
 * tooltip; table view for screen readers and anyone who prefers numbers.
 */
export function TrendChart({ points, label, format, valueLabel, trendLabel }: Props) {
  const { t, i18n } = useTranslation()
  const [active, setActive] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const withTrend = trendLabel !== undefined
  const shortDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short' }).format(
      new Date(`${iso}T12:00:00`),
    )

  const all = points.flatMap((p) => (p.trend === undefined ? [p.value] : [p.value, p.trend]))
  const lo = Math.min(...all)
  const hi = Math.max(...all)
  const step = niceStep(hi - lo)
  const yMin = Math.floor(lo / step) * step - (hi === lo ? step : 0)
  const yMax = Math.ceil(hi / step) * step + (hi === lo || hi % step === 0 ? step : 0)
  const ticks: number[] = []
  for (let v = yMin; v <= yMax + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100)

  const span = daysBetween(points[0].date, points[points.length - 1].date)
  const x = (i: number) =>
    span === 0
      ? (PAD.left + W - PAD.right) / 2
      : PAD.left + (daysBetween(points[0].date, points[i].date) * (W - PAD.left - PAD.right)) / span
  const y = (v: number) => PAD.top + ((yMax - v) * (H - PAD.top - PAD.bottom)) / (yMax - yMin || 1)
  const line = (pick: (p: TrendPoint) => number) =>
    points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(pick(p)).toFixed(1)}`).join(' ')
  const tip = active === null ? null : points[active]
  const number = (v: number) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(v)

  return (
    <div className="grid gap-2">
      {withTrend && !table && (
        <ul className="text-muted flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-hidden>
          <li className="flex items-center gap-1.5">
            <span className="bg-primary h-0.5 w-4 rounded-full" />
            {trendLabel}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="bg-primary size-2 rounded-full opacity-40" />
            {valueLabel}
          </li>
        </ul>
      )}
      {!table && (
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={label}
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
                  {number(v)}
                </text>
              </g>
            ))}
            <text x={x(0)} y={H - 6} textAnchor="start" className="fill-muted text-[10px]">
              {shortDate(points[0].date)}
            </text>
            {span > 0 && (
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
            {withTrend ? (
              <>
                {points.map((p, i) => (
                  <circle key={p.date} cx={x(i)} cy={y(p.value)} r={3} className="fill-primary opacity-40" />
                ))}
                <path
                  d={line((p) => p.trend ?? p.value)}
                  fill="none"
                  className="stroke-primary"
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                <path
                  d={line((p) => p.value)}
                  fill="none"
                  className="stroke-primary"
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
                {points.map((p, i) => (
                  <circle
                    key={p.date}
                    cx={x(i)}
                    cy={y(p.value)}
                    r={4.5}
                    className="fill-primary stroke-surface"
                    strokeWidth={2}
                  />
                ))}
              </>
            )}
            {active !== null && withTrend && tip?.trend !== undefined && (
              <circle
                cx={x(active)}
                cy={y(tip.trend)}
                r={4.5}
                className="fill-primary stroke-surface"
                strokeWidth={2}
              />
            )}
            {/* Bigger invisible hit targets, also reachable by keyboard. */}
            {points.map((p, i) => (
              <circle
                key={`hit-${p.date}`}
                cx={x(i)}
                cy={y(p.trend ?? p.value)}
                r={12}
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-label={`${shortDate(p.date)}: ${format(p.value)}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(i)}
                className="cursor-pointer focus:outline-none"
              />
            ))}
          </svg>
          {tip && active !== null && (
            <div
              role="status"
              className="bg-surface ring-border pointer-events-none absolute top-0 grid -translate-x-1/2 gap-0.5 rounded-lg px-3 py-2 text-xs whitespace-nowrap shadow-lg ring-1"
              style={{ left: `${Math.min(85, Math.max(15, (x(active) / W) * 100))}%` }}
            >
              <span className="text-muted">{shortDate(tip.date)}</span>
              <span className="font-bold">{format(tip.value)}</span>
              {tip.trend !== undefined && (
                <span>{t('progress.chart.tipTrend', { value: format(tip.trend) })}</span>
              )}
            </div>
          )}
        </div>
      )}
      {table && (
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{label}</caption>
            <thead>
              <tr className="text-muted text-left text-xs uppercase">
                <th className="py-1 font-semibold">{t('progress.chart.date')}</th>
                <th className="py-1 font-semibold">{valueLabel}</th>
                {withTrend && <th className="py-1 font-semibold">{trendLabel}</th>}
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.date} className="border-border border-t">
                  <td className="py-1.5">{shortDate(p.date)}</td>
                  <td className="py-1.5 font-semibold">{format(p.value)}</td>
                  {withTrend && <td className="py-1.5">{p.trend === undefined ? '—' : format(p.trend)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Button variant="ghost" onClick={() => setTable(!table)} className="justify-self-start">
        {t(table ? 'progress.chart.showChart' : 'progress.chart.showTable')}
      </Button>
    </div>
  )
}
