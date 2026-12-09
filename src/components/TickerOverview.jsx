import { useEffect, useState } from 'react'
import { getTickerProfile } from '../data/tickerProfiles'
import { tickerHoldings } from '../data/tickerHoldings'

const dateLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

export default function TickerOverview({ ticker, marketProfile, onSearch, compact = false }) {
  const local = getTickerProfile(ticker)
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (local) return
    const controller = new AbortController()
    fetch(`/api/search?action=overview&symbol=${encodeURIComponent(ticker)}`, { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (!controller.signal.aborted) setResult({ ticker, profile: data?.profile }) })
      .catch(() => { if (!controller.signal.aborted) setResult({ ticker, profile: null }) })
    return () => controller.abort()
  }, [ticker, local])

  const profile = local ?? (result?.ticker === ticker ? result.profile : null)
  const holdings = Object.hasOwn(tickerHoldings, ticker) ? tickerHoldings[ticker] : null
  const isIndex = profile?.type === 'Index'
  const fund = ['ETF', 'Fund', 'ETN'].includes(profile?.type)
  const theme = profile?.theme || marketProfile?.finnhubIndustry
  const weight = holdings ? holdings.rows.reduce((sum, row) => sum + row.weight, 0) : null
  const name = profile?.name || marketProfile?.name || ticker

  return (
    <section aria-labelledby="ticker-overview" className="k-research-surface k-research-company min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[var(--c-text-faint)]">
        {!compact && <span className="text-[var(--c-text)]">At a glance</span>}
        {profile?.type && <span className="rounded-md border border-[var(--c-border-strong)] px-1.5 py-0.5">{profile.type}</span>}
        {isIndex && <span>Benchmark, not directly investable</span>}
      </div>
      <h2 id="ticker-overview" className="mt-2 text-lg font-bold text-[var(--c-text-strong)]">{compact ? (fund ? "What it holds" : "What it does") : name}</h2>
      {theme && <p className="mt-1 text-sm font-semibold text-[var(--c-text)]">{[profile?.sector, theme].filter((item, i, all) => item && all.indexOf(item) === i).join(' · ')}</p>}
      {profile?.summary
        ? <p className="mt-2 text-sm leading-relaxed text-[var(--c-text)] max-w-3xl">{profile.summary}</p>
        : <p role="status" className="mt-2 text-sm text-[var(--c-text-faint)]">{result?.ticker !== ticker ? 'Loading overview…' : 'A full description isn’t available for this ticker.'}</p>}
      {holdings && (
        <details open={isIndex || undefined} className="mt-4 border-t border-[var(--c-border)] pt-3">
          <summary className="cursor-pointer rounded-md text-sm text-[var(--c-text)]">
            <span className="font-semibold">{isIndex ? 'Top constituents' : 'Top holdings'}</span>
            <span className="ml-2 text-[var(--c-text-faint)]">Top {holdings.rows.length}: {weight.toFixed(1)}% of {isIndex ? 'index' : 'fund'}</span>
            <span className="block mt-1 text-xs text-[var(--c-text-faint)]">
              Snapshot as of <time dateTime={holdings.asOf}>{dateLabel.format(new Date(holdings.asOf))}</time>. Weights change.
            </span>
          </summary>
          <ul className="mt-2 grid sm:grid-cols-2 gap-x-8">
            {holdings.rows.map(row => (
              <li key={row.symbol} className="flex items-baseline justify-between gap-3 py-1.5 border-b border-[var(--c-border)] text-sm">
                <span className="min-w-0 text-[var(--c-text)]">{row.name} <span className="text-xs text-[var(--c-text-faint)]">{row.symbol}</span></span>
                <span className="shrink-0 font-mono text-[var(--c-text)]">{row.weight.toFixed(2)}%</span>
              </li>
            ))}
          </ul>
          <a className="mt-3 inline-block text-xs text-[var(--c-text)] underline underline-offset-4" target="_blank" rel="noreferrer" href={holdings.url}>{holdings.source} ↗</a>
        </details>
      )}
      {!holdings && (fund || isIndex) && <p className="mt-3 text-xs text-[var(--c-text-faint)]">No verified weight snapshot on Kairo for this ticker. {profile.sourceUrl ? 'See the source for holdings.' : ''}</p>}
      {(profile?.funds?.length > 0 || profile?.benchmark) && (
        <div className="flex flex-wrap items-center gap-2 mt-3 text-xs text-[var(--c-text-faint)]">
          {profile.funds ? 'ETFs that track this index:' : 'Tracks:'}
          {(profile.funds ?? [profile.benchmark]).map(s => (
            <button key={s} type="button" onClick={() => onSearch(s)} className="rounded-md border border-[var(--c-border-strong)] px-2 py-1 text-[var(--c-text)] hover:bg-[var(--c-hover-bg)]">
              {profile.benchmark ? (getTickerProfile(s)?.name ?? s) : s}
            </button>
          ))}
        </div>
      )}
      {profile?.sourceUrl && (
        <a className="mt-3 inline-block text-xs text-[var(--c-text)] underline underline-offset-4" target="_blank" rel="noreferrer" href={profile.sourceUrl}>
          {profile.source ?? (isIndex ? 'Index provider' : 'Fund issuer')} ↗
        </a>
      )}
    </section>
  )
}
