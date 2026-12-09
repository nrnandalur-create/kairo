import { useId } from 'react'
import { formatMetric } from '../../lib/scannerRules.js'

const dateFormatter = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const secondary = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--c-border-strong)] px-2.5 text-xs font-semibold text-[var(--c-text)] hover:bg-[var(--c-hover-bg)] disabled:opacity-45 disabled:cursor-default'

function Arrow({ reverse = false }) {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none">
    <path d={reverse ? 'M9.5 4 5.5 8 9.5 12' : 'M6.5 4 10.5 8 6.5 12'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

function CloseChart({ values }) {
  if (!Array.isArray(values) || values.length < 2 || !values.every(Number.isFinite)) return null
  const view = values.slice(-20)
  const lo = Math.min(...view), hi = Math.max(...view)
  const points = view.map((v, i) => [6 + 188 * i / (view.length - 1), hi === lo ? 38 : 62 - 49 * (v - lo) / (hi - lo)])
  const line = points.map(p => p.join(',')).join(' ')
  const [endX, endY] = points.at(-1)
  return (
    <figure className="rounded-lg border border-[var(--c-border)] bg-[var(--c-input-bg)] p-2.5">
      <figcaption className="text-[11px] text-[var(--c-text-muted)]">Last {view.length} completed closes</figcaption>
      <svg aria-hidden="true" viewBox="0 0 200 72" preserveAspectRatio="none" className="mt-1 block h-20 w-full text-[var(--k-accent)]">
        <path d="M6 24H194 M6 48H194 M6 68H194" stroke="currentColor" strokeOpacity=".16" fill="none" vectorEffect="non-scaling-stroke" />
        <polygon points={`6,68 ${line} 194,68`} fill="currentColor" fillOpacity=".10" />
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <line x1={endX} x2={endX} y1={endY} y2={endY} stroke="currentColor" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
    </figure>
  )
}

const metrics = [
  ['rsi', 'RSI (14)'],
  ['change', '1-day change'],
  ['relativeVolume', 'Relative volume (20d)'],
  ['dollarVolume', 'Avg. dollar volume (20d)'],
]

export default function ScannerQuickView({ stock, session, position, count, onBack, onPrevious, onNext, onAnalyze }) {
  const headingId = useId()
  if (!stock) return null
  const rawDate = stock.candle_date || session
  const closeDate = typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(rawDate + 'T12:00:00Z') : null
  const asOf = closeDate && Number.isFinite(+closeDate) ? dateFormatter.format(closeDate) : null
  const hasPosition = Number.isInteger(count) && count > 0 && Number.isInteger(position) && position >= 0 && position < count
  const reasons = Array.isArray(stock.reasons) ? stock.reasons : []

  return (
    <section className="k-scanner-quick-view min-w-0 space-y-3 rounded-xl border border-[var(--k-panel-edge)] bg-[var(--c-card)] p-3 sm:p-4" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <button type="button" className={secondary} onClick={onBack}><Arrow reverse />Back to results</button>
        {hasPosition && <span className="text-xs tabular-nums text-[var(--c-text-muted)]">{position + 1} of {count} matches</span>}
      </div>

      <div className="space-y-1">
        {stock.sector && <p className="text-[11px] font-semibold text-[var(--c-text-muted)]">{stock.sector}</p>}
        <h3 id={headingId} tabIndex={-1} data-scanner-quick-heading className="break-words text-xl font-bold leading-tight text-[var(--c-text-strong)]">{stock.ticker}</h3>
        {stock.name && <p className="break-words text-sm text-[var(--c-text)]">{stock.name}</p>}
        <p className="mt-2 text-lg font-semibold tabular-nums text-[var(--c-text-strong)]">{formatMetric('price', stock.price)}</p>
        <p className="text-xs text-[var(--c-text-muted)]">{asOf ? <><time dateTime={rawDate}>{asOf}</time> close</> : 'Closing date unavailable'}</p>
      </div>

      <CloseChart values={stock.spark} />
      <dl className="grid grid-cols-2 gap-2">
        {metrics.map(([field, label]) => (
          <div key={field} className="min-w-0 rounded-lg border border-[var(--c-border)] bg-[var(--c-input-bg)] p-2">
            <dt className="text-[11px] text-[var(--c-text-muted)]">{label}</dt>
            <dd className="break-words text-sm font-semibold tabular-nums text-[var(--c-text)]">{field === 'change' && Number.isFinite(stock[field]) && stock[field] > 0 ? '+' : ''}{formatMetric(field, stock[field])}</dd>
          </div>
        ))}
      </dl>

      <div className="border-t border-[var(--c-border)] pt-2">
        <h4 className="text-xs font-bold text-[var(--c-text)]">Why it matched</h4>
        {reasons.length ? (
          <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--c-text-muted)]">
            {reasons.map((reason, i) => <li key={i}>{reason}</li>)}
          </ul>
        ) : <p className="mt-1 text-xs leading-relaxed text-[var(--c-text-muted)]">Included in the selected universe.</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--c-border)] pt-2">
        <button type="button" className={secondary} aria-label="Previous match" onClick={onPrevious} disabled={!hasPosition || position === 0}><Arrow reverse />Previous</button>
        <button type="button" className={secondary} aria-label="Next match" onClick={onNext} disabled={!hasPosition || position >= count - 1}>Next<Arrow /></button>
        <button type="button" className="k-primary inline-flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg bg-[#22B585] px-3 text-xs font-bold" onClick={() => onAnalyze(stock.ticker)}>Full analysis</button>
      </div>
    </section>
  )
}
