import { EARNINGS_WINDOW_DAYS, RECENT_ALERT_DAYS, selectWatchlistBriefing } from '../utils/watchlistBriefing'

const MONEY = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const TIMING = { bmo: 'Before open', amc: 'After close', dmh: 'During market hours' }
const MAX_ROWS = 3

function Summary({ title, tone, children }) {
  return (
    <section className="min-w-0 rounded-xl border border-[var(--c-border)] bg-[var(--c-input-bg)] p-3">
      <h3 className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--c-text-faint)]">
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: tone }} />
        {title}
      </h3>
      {children}
    </section>
  )
}

function Note({ children }) {
  return <p className="py-1.5 text-[11px] leading-relaxed text-[var(--c-text-faint)]">{children}</p>
}

function SummaryList({ items, onSelect, renderDetails }) {
  return (
    <>
      <ul className="divide-y divide-[var(--c-border)]">
        {items.slice(0, MAX_ROWS).map(item => (
          <li key={item.symbol}>
            <button
              type="button"
              onClick={() => onSelect(item.symbol)}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-1.5 text-left hover:bg-[var(--c-hover-bg)] focus-visible:outline-2 focus-visible:outline-[#22B585]"
              title={`Analyze ${item.symbol}`}
            >
              <span className="shrink-0 font-mono text-xs font-bold text-[var(--c-text)]">{item.symbol}</span>
              {renderDetails(item)}
            </button>
          </li>
        ))}
      </ul>
      {items.length > MAX_ROWS && <Note>Showing {MAX_ROWS} of {items.length}.</Note>}
    </>
  )
}

export default function WatchlistBriefing({ rows, watchlistLoading, watchlistError, quotes, calendar, onSelect }) {
  const { alerts, earnings, movers, unavailableAlertCount } =
    selectWatchlistBriefing(rows, quotes.data ?? [], calendar.data)
  const staleQuotes = quotes.status === 'error' && quotes.data != null
  const staleCalendar = calendar.status === 'error' && calendar.data != null

  return (
    <section aria-labelledby="watchlist-briefing-title" className="glass-card k-briefing relative w-full overflow-hidden rounded-xl p-4 sm:p-6">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-[#22B585]/60 via-[#22B585]/15 to-transparent" />
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="mb-1 text-[9px] font-bold uppercase tracking-[0.19em] text-[var(--k-up)]">Your market briefing</p>
          <h2 id="watchlist-briefing-title" className="text-xl font-semibold tracking-tight text-[var(--c-text-strong)] sm:text-2xl">Watchlist briefing</h2>
        </div>
        {!watchlistLoading && !watchlistError && rows.length > 0 && (
          <span className="rounded-full border border-[var(--c-border)] px-2 py-1 text-[10px] text-[var(--c-text-faint)]">
            {rows.length} saved {rows.length === 1 ? 'ticker' : 'tickers'}
          </span>
        )}
      </header>
      {watchlistLoading ? <p role="status"><span className="text-xs text-[var(--c-text-faint)]">Loading your watchlist…</span></p>
        : watchlistError ? <Note>Your saved watchlist couldn’t load. Refresh to try again.</Note>
        : !rows.length ? <Note>Search for a ticker and bookmark it to see its alerts, earnings dates, and price moves here.</Note>
        : (
          <>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              <Summary title="Triggered price alerts" tone="#e3a234">
                {alerts.length ? (
                  <SummaryList items={alerts} onSelect={onSelect} renderDetails={alert => (
                    <span className="text-right">
                      <span className="block text-[11px] font-semibold tabular-nums text-[var(--c-text)]">
                        {alert.direction === 'above' ? 'At or above' : 'At or below'} {MONEY.format(alert.threshold)}
                      </span>
                      <span className="block text-[10px] text-[var(--c-text-faint)]">
                        {alert.met ? (staleQuotes ? 'Met on last quote' : 'Threshold met') : 'Triggered recently'}
                      </span>
                    </span>
                  )} />
                ) : <Note>{
                  !rows.some(r => Number(r.alert_price) > 0) ? 'No watchlist price alerts set.'
                  : quotes.status === 'loading' ? 'Checking alert thresholds…'
                  : quotes.status === 'error' || unavailableAlertCount ? 'Some alert thresholds couldn’t be checked.'
                  : `No thresholds met or recorded triggers in the last ${RECENT_ALERT_DAYS} days.`
                }</Note>}
                {alerts.length > 0 && unavailableAlertCount > 0 && <Note>Some alert quotes are unavailable.</Note>}
              </Summary>

              <Summary title="Upcoming earnings" tone="#22B585">
                {earnings.length ? (
                  <SummaryList items={earnings} onSelect={onSelect} renderDetails={event => (
                    <span className="text-right">
                      <time dateTime={event.date} className="block text-[11px] font-semibold tabular-nums text-[var(--c-text)]">{DATE.format(new Date(event.date))}</time>
                      {TIMING[event.hour] && <span className="block text-[10px] text-[var(--c-text-faint)]">{TIMING[event.hour]}</span>}
                    </span>
                  )} />
                ) : <Note>{
                  calendar.status === 'loading' ? 'Loading earnings dates…'
                  : calendar.status === 'error' ? 'Earnings calendar is temporarily unavailable.'
                  : `No dates listed in the next ${EARNINGS_WINDOW_DAYS} days.`
                }</Note>}
                {staleCalendar && earnings.length > 0 && <Note>Showing the last available calendar.</Note>}
              </Summary>

              <Summary title="Biggest price moves" tone="#22B585">
                {movers.length ? (
                  <SummaryList items={movers} onSelect={onSelect} renderDetails={quote => (
                    <span className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5 tabular-nums">
                      <span className="text-[11px] text-[var(--c-text-faint)]">{MONEY.format(quote.price)}</span>
                      <span className={`text-xs font-bold ${quote.changePct > 0 ? 'text-[var(--k-up)]' : quote.changePct < 0 ? 'text-[var(--k-down)]' : 'text-[var(--c-text)]'}`}>
                        {quote.changePct > 0 ? '+' : ''}{quote.changePct.toFixed(2)}%
                      </span>
                    </span>
                  )} />
                ) : <Note>{quotes.status === 'loading' ? 'Loading prices…' : 'Watchlist price moves are unavailable.'}</Note>}
                {movers.length > 0 && (staleQuotes || movers.length < rows.length) && (
                  <Note>{staleQuotes ? 'Showing the last available quotes.' : `Quotes available for ${movers.length} of ${rows.length} tickers.`}</Note>
                )}
              </Summary>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-[var(--c-text-faint)]">
              Prices and earnings from Finnhub. Moves are versus the prior close; earnings dates can change.
            </p>
          </>
        )}
    </section>
  )
}
