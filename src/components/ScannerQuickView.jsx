import { useEffect, useId, useRef, useState } from 'react'
import { fetchWatchlistEarnings } from '../services/watchlistQuotes'
import { marketDate } from '../utils/watchlistBriefing'
import { compareScannerBenchmark, describeScannerEarnings, explainScannerMatch, scannerSessionLabel } from '../utils/scannerQuickContext'
import { formatMetric } from '../../lib/scannerRules.js'

const secondary = 'k-scan-button'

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
    <figure className="k-scan-chart">
      <figcaption className="text-[11px] text-[var(--c-text-muted)]">Last {view.length} completed closes</figcaption>
      <svg aria-hidden="true" viewBox="0 0 200 72" preserveAspectRatio="none" className="mt-1 block h-20 w-full text-[var(--c-text-muted)]">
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

function signedMetric(value, unit) {
  const displayed = Math.abs(value) < .005 ? 0 : value
  return `${displayed > 0 ? '+' : ''}${displayed.toFixed(2)}${unit}`
}

function Benchmark({ comparison }) {
  return <div className="border-t border-[var(--c-border)] pt-2">
    <h4 className="text-xs font-bold text-[var(--c-text)]">vs. SPY</h4>
    {comparison ? (
      <>
        <p className="mt-1 text-xs tabular-nums leading-relaxed text-[var(--c-text)]">
          Stock {signedMetric(comparison.stockMove, '%')} · SPY {signedMetric(comparison.spyMove, '%')} · gap {signedMetric(comparison.relative, ' pp')}
        </p>
        <p className="text-[11px] leading-relaxed text-[var(--c-text-muted)]">
          {scannerSessionLabel(comparison.previousSession, { long: false })} to {scannerSessionLabel(comparison.session, { long: false })} close-to-close · Yahoo Finance
        </p>
      </>
    ) : <p className="mt-1 text-xs leading-relaxed text-[var(--c-text-muted)]">No date-matched SPY return in this snapshot.</p>}
  </div>
}

function EarningsContext({ ticker, snapshotCalendar }) {
  const [calendar, setCalendar] = useState(null)
  const [phase, setPhase] = useState('idle')
  const controller = useRef(null)
  const today = marketDate()
  const onDemand = calendar?.from === today
  const context = describeScannerEarnings(ticker, onDemand ? calendar : snapshotCalendar, today)
  useEffect(() => () => controller.current?.abort(), [])

  async function checkCalendar() {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setPhase('loading')
    try {
      const result = await fetchWatchlistEarnings({ signal: request.signal })
      if (request.signal.aborted) return
      if (result.from !== marketDate()) { setPhase('error'); return }
      setCalendar(result)
      setPhase('idle')
    } catch {
      if (!request.signal.aborted) setPhase('error')
    }
  }

  return <div className="border-t border-[var(--c-border)] pt-2">
    <h4 className="text-xs font-bold text-[var(--c-text)]">Upcoming earnings</h4>
    <p aria-live="polite" className="mt-1 text-xs leading-relaxed text-[var(--c-text-muted)]">
      {context?.status === 'dated' ? <>
        Listed for <time dateTime={context.date}>{scannerSessionLabel(context.date)}</time>{context.timing ? `, ${context.timing}` : ''}. Date may change.
      </> : context?.status === 'listed' ? <>
        Listed by <time dateTime={context.through}>{scannerSessionLabel(context.through)}</time>; exact date unavailable in this snapshot.
      </> : context?.status === 'none-listed' ? <>
        None listed through <time dateTime={context.through}>{scannerSessionLabel(context.through)}</time>.
      </> : 'No current earnings calendar in this snapshot.'}
      {phase === 'loading' && ' Checking the calendar…'}
      {phase === 'error' && ' The latest calendar couldn’t be loaded.'}
    </p>
    {context && <p className="text-[11px] text-[var(--c-text-muted)]">Finnhub · {onDemand ? '14-day calendar' : 'scan calendar'}</p>}
    {(!onDemand || phase === 'error') &&
      <button type="button" disabled={phase === 'loading'} className={secondary + ' mt-1'} onClick={checkCalendar}>
        {phase === 'loading' ? 'Checking…' : phase === 'error' ? 'Retry 14-day calendar' : 'Check 14-day calendar'}
      </button>}
  </div>
}

export default function ScannerQuickView({ stock, session, setup, benchmark, earnings, position, count, onBack, onPrevious, onNext, onAnalyze }) {
  const headingId = useId()
  if (!stock) return null
  const rawDate = stock.candle_date || session
  const asOf = scannerSessionLabel(rawDate)
  const hasPosition = Number.isInteger(count) && count > 0 && Number.isInteger(position) && position >= 0 && position < count
  const reasons = Array.isArray(stock.reasons) ? stock.reasons : []

  return (
    <section className="k-scanner-quick-view min-w-0 k-scan-inspect-content" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <button type="button" className={secondary} onClick={onBack}><Arrow reverse />Back to results</button>
        {hasPosition && <span className="text-xs tabular-nums text-[var(--c-text-muted)]">{position + 1} of {count} matches</span>}
      </div>

      <div className="space-y-1">
        {stock.sector && <p className="k-research-sector text-[11px] font-semibold">{stock.sector}</p>}
        <h3 id={headingId} tabIndex={-1} data-scanner-quick-heading className="break-words text-xl font-bold leading-tight text-[var(--c-text-strong)]">{stock.ticker}</h3>
        {stock.name && <p className="break-words text-sm text-[var(--c-text)]">{stock.name}</p>}
        <p className="k-scan-price">{formatMetric('price', stock.price)}</p>
        <p className="text-xs text-[var(--c-text-muted)]">{asOf ? <><time dateTime={rawDate}>{asOf}</time> close</> : 'Closing date unavailable'}</p>
      </div>

      <div className="rounded-lg border border-[var(--k-panel-edge)] bg-[var(--c-input-bg)] p-2.5">
        <h4 className="text-xs font-bold text-[var(--c-text)]">Why this stock, and why now?</h4>
        <p className="mt-1 text-sm leading-relaxed text-[var(--c-text)]">{explainScannerMatch(stock, setup, reasons)}</p>
      </div>
      <CloseChart values={stock.spark} />
      <dl className="k-scan-metrics">
        {metrics.map(([field, label]) => (
          <div key={field} className="k-scan-metric">
            <dt className="text-[11px] text-[var(--c-text-muted)]">{label}</dt>
            <dd className="k-scan-movement break-words text-sm font-semibold tabular-nums text-[var(--c-text)]"
              data-tone={field === 'change' ? stock[field] > 0 ? 'up' : stock[field] < 0 ? 'down' : undefined : undefined}>{field === 'change' && Number.isFinite(stock[field]) && stock[field] > 0 ? '+' : ''}{formatMetric(field, stock[field])}</dd>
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

      <Benchmark comparison={compareScannerBenchmark(stock, benchmark)} />
      <EarningsContext ticker={stock.ticker} snapshotCalendar={earnings} />

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--c-border)] pt-2">
        <button type="button" className={secondary} aria-label="Previous match" onClick={onPrevious} disabled={!hasPosition || position === 0}><Arrow reverse />Previous</button>
        <button type="button" className={secondary} aria-label="Next match" onClick={onNext} disabled={!hasPosition || position >= count - 1}>Next<Arrow /></button>
        <button type="button" className="k-primary k-scan-primary flex-1" onClick={() => onAnalyze(stock.ticker)}>Full analysis</button>
      </div>
    </section>
  )
}
