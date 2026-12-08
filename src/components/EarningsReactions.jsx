import { useEffect, useState } from 'react'
import { validateTicker } from '../../lib/validate'
import { MAX_REACTION_SYMBOLS, REACTION_LOOKBACK } from '../utils/earningsReactionLimits'

const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const when = { bmo: 'Before the open', dmh: 'During trading', amc: 'After the close' }
const formatDate = value => dateLabel.format(new Date(`${value}T00:00:00Z`))
const signed = (x, unit) => `${x > 0 ? '+' : ''}${x.toFixed(2)}${unit}`
const eps = x => Number.isFinite(x) ? x.toFixed(2) : '—'
const revenue = x => Number.isFinite(x) ? compactNumber.format(x) : '—'
const tone = x => x > 0 ? 'text-[var(--k-up)]' : x < 0 ? 'text-[var(--k-down)]' : 'text-[var(--c-text)]'

function EarningsCard({ event, onSelect }) {
  const reaction = event.reaction
  return (
    <article className="min-w-0 rounded-xl border border-[var(--c-border)] bg-[var(--c-input-bg)] p-3 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-mono text-sm font-bold text-[var(--c-text)]">
          {onSelect ? (
            <button type="button" className="cursor-pointer hover:text-[var(--k-accent)]" onClick={() => onSelect(event.symbol)}
              aria-label={`Analyze ${event.symbol}`}>{event.symbol}</button>
          ) : event.symbol}
        </h3>
        <p className="text-[11px] text-[var(--c-text-faint)]">
          <time dateTime={event.date}>{formatDate(event.date)}</time>{event.hour && ` · ${when[event.hour]}`}
        </p>
      </div>
      <table className="mt-3 w-full text-right text-xs tabular-nums">
        <thead className="text-[10px] text-[var(--c-text-faint)]">
          <tr>
            <th className="text-left font-normal" scope="col"><span className="sr-only">Metric</span></th>
            <th className="font-semibold" scope="col">Reported</th>
            <th className="font-semibold" scope="col">Estimate</th>
          </tr>
        </thead>
        <tbody className="text-[var(--c-text)]">
          <tr>
            <th scope="row" className="py-1 text-left font-medium">EPS</th>
            <td>{eps(event.epsActual)}</td><td>{eps(event.epsEstimate)}</td>
          </tr>
          <tr>
            <th scope="row" className="py-1 text-left font-medium">Revenue</th>
            <td>{revenue(event.revenueActual)}</td><td>{revenue(event.revenueEstimate)}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-2 border-t border-[var(--c-border)] pt-2">
        {reaction.status === 'ready' ? (
          <>
            <p className="text-[11px] text-[var(--c-text-faint)]">
              Regular close · <time dateTime={reaction.sessionDate}>{formatDate(reaction.sessionDate)}</time>
            </p>
            <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs tabular-nums">
              <strong className={tone(reaction.stockPct)}>{signed(reaction.stockPct, '%')}</strong>
              <span className="text-[var(--c-text-faint)]">SPY {signed(reaction.spyPct, '%')}</span>
              <span className={tone(reaction.differencePp)}>{signed(reaction.differencePp, ' pp')} vs SPY</span>
            </p>
          </>
        ) : (
          <p className="text-[11px] text-[var(--c-text-faint)]">
            {reaction.status === 'timing-unknown' ? 'Release timing unavailable; price reaction not calculated.'
              : reaction.status === 'pending' ? 'Price reaction pending a completed session and daily close data.'
                : 'Matching daily closes unavailable.'}
          </p>
        )}
      </div>
    </article>
  )
}

export default function EarningsReactions({ tickers, onSelect }) {
  const symbols = [...new Set((tickers ?? []).map(validateTicker).filter(Boolean))]
  const key = symbols.slice(0, MAX_REACTION_SYMBOLS).sort().join(',')
  const [snapshot, setSnapshot] = useState(null)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    fetch(`/api/insights?kind=earnings-reactions&symbols=${encodeURIComponent(key)}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Earnings unavailable')
        const data = await response.json()
        if (!Array.isArray(data.cards)) throw new Error('Earnings unavailable')
        if (!controller.signal.aborted) setSnapshot({ key, data })
      })
      .catch(() => {
        if (!controller.signal.aborted) setSnapshot({ key, error: true })
      })
    return () => controller.abort()
  }, [key])

  if (!key) return null
  const local = snapshot?.key === key ? snapshot : null
  const cards = local?.data?.cards ?? []
  return (
    <section aria-labelledby="earnings-reaction-title" className="glass-card w-full rounded-xl p-4 sm:p-6">
      <header className="mb-3">
        <p className="mb-1 text-[9px] font-bold uppercase tracking-[0.19em] text-[var(--k-up)]">Watchlist research</p>
        <h2 id="earnings-reaction-title" className="text-xl font-semibold tracking-tight text-[var(--c-text-strong)] sm:text-2xl">Earnings reactions</h2>
        <p className="mt-1 text-xs text-[var(--c-text-faint)]">Reported results and how shares moved versus SPY.</p>
      </header>
      {!local ? <p role="status" className="text-xs text-[var(--c-text-faint)]">Loading recent earnings…</p> :
        local.error ? <p role="status" className="text-xs text-[var(--c-text-faint)]">Earnings reports are temporarily unavailable.</p> :
          cards.length ? (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {cards.map(event => <EarningsCard key={event.symbol} event={event} onSelect={onSelect} />)}
            </div>
          ) : <p className="text-xs text-[var(--c-text-faint)]">No reported results found in the last {REACTION_LOOKBACK} days.</p>}
      {symbols.length > MAX_REACTION_SYMBOLS && (
        <p className="mt-2 text-[11px] text-[var(--c-text-faint)]">Checks your first {MAX_REACTION_SYMBOLS} supported symbols.</p>
      )}
      {local?.data?.omitted > 0 && <p className="mt-2 text-[11px] text-[var(--c-text-faint)]">Showing the {cards.length} most recent reports.</p>}
      {cards.length > 0 && <p className="mt-3 text-[11px] leading-relaxed text-[var(--c-text-faint)]">
        Results: <a className="underline underline-offset-2" href="https://finnhub.io/docs/api/earnings-calendar" target="_blank" rel="noopener noreferrer">Finnhub</a>.
        Closes: <a className="underline underline-offset-2" href="https://finance.yahoo.com/quote/SPY/history/" target="_blank" rel="noopener noreferrer">Yahoo Finance</a>.
        {' '}Moves are close-to-close and can include other market news. Session moves appear after the session date ends in New York.
      </p>}
    </section>
  )
}
