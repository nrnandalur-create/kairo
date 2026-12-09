import { useId } from 'react'
import { getTickerProfile } from '../data/tickerProfiles'
import { fmtCap, fmtPct, fmtPrice, fmtRatio } from '../utils/format'
import { calcMACD, calcRSI } from '../utils/indicators'
import { usePrefs } from '../hooks/usePrefs'
import DataTimestamp from './DataTimestamp'
import PricePositionBadge from './PricePositionBadge'

const quoteDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short',
})

const tone = value => value > 0 ? 'up' : value < 0 ? 'down' : undefined
const tabs = [
  ['overview', 'Overview'], ['technicals', 'Metrics'], ['analysis', 'Analysis'], ['news', 'News & options'],
]

export function ResearchTickerHeader({ ticker, market, fundamentals, bookmark, onHome }) {
  const { quote, profile, synthetic, metrics, fetchedAt, source } = market
  // The Yahoo fallback can substitute the retrieval time in the normalized
  // quote, so display it as retrieved data, not a verified quote timestamp.
  const quotedAt = source === 'finnhub' && Number.isFinite(quote.t) && quote.t > 0 && quote.t < 8.64e12 ? new Date(quote.t * 1000) : null
  const name = getTickerProfile(ticker)?.name || profile?.name
  return <header className="k-research-ticker-head">
    <button type="button" className="k-research-text-action" onClick={onHome}>‹ Market overview</button>
    <div className="k-research-ticker-id">
      <h1>{ticker}</h1>
      {name && name !== ticker && <p>{name}</p>}
      {profile?.exchange && <span className="k-research-tag">{profile.exchange}</span>}
      <div className="k-research-bookmark">{bookmark}</div>
    </div>
    <div className="k-research-price-row">
      <strong>{fmtPrice(quote.c)}</strong>
      {Number.isFinite(quote.dp) && <span className="k-research-move" data-tone={tone(quote.dp)}>{fmtPct(quote.dp)} <small>vs. prior close</small></span>}
      <PricePositionBadge currentPrice={quote.c} hi52={metrics?.metric?.['52WeekHigh']} lo52={metrics?.metric?.['52WeekLow']}
        ath={fundamentals?.priceRange?.ath} atl={fundamentals?.priceRange?.atl} athDate={fundamentals?.priceRange?.athDate} atlDate={fundamentals?.priceRange?.atlDate} />
    </div>
    <div className="k-research-freshness">
      {quotedAt ? <span>Quote as of <time dateTime={quotedAt.toISOString()}>{quoteDate.format(quotedAt)}</time> · Finnhub</span>
        : <DataTimestamp asOf={fetchedAt} source={source === 'yahoo' ? 'Yahoo Finance' : source === 'finnhub' ? 'Finnhub' : undefined} prefix="Retrieved" />}
      {synthetic && <span className="k-research-unavailable">Chart data unavailable</span>}
    </div>
  </header>
}

export function ResearchSignals({ market }) {
  const { beginnerMode } = usePrefs()
  const candles = !market.synthetic ? market.candles : null
  const rsi = candles?.length ? calcRSI(candles, 14, market.quote.c) : null
  const macd = !beginnerMode && candles?.length ? calcMACD(candles, market.quote.c) : null
  return <section className="k-research-surface k-research-signals" aria-label="Key signals">
    <h2>Key signals</h2>
    <dl>
      <div><dt>RSI (14)</dt><dd>{rsi == null ? 'Unavailable' : `${fmtRatio(rsi, 1)} · ${rsi >= 70 ? 'Overbought' : rsi <= 30 ? 'Oversold' : 'Neutral'}`}</dd></div>
      {!beginnerMode && <div><dt>MACD</dt><dd>{macd == null ? 'Unavailable' : macd.bullish ? 'Above signal line' : 'At or below signal line'}</dd></div>}
      <div><dt>Market cap</dt><dd>{fmtCap(market.profile?.marketCapitalization)}</dd></div>
    </dl>
  </section>
}

export function ResearchTabs({ selected, onChange, children }) {
  const scope = useId()
  return <>
    <div className="k-research-tabs" role="tablist" aria-label="Stock research" onKeyDown={event => {
      const index = tabs.findIndex(([id]) => id === selected)
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null
      if (next == null) return
      event.preventDefault()
      onChange(tabs[next][0])
      event.currentTarget.querySelectorAll('[role="tab"]')[next].focus()
    }}>
      {tabs.map(([id, label]) => <button type="button" role="tab" id={`${scope}-${id}`} key={id}
        aria-selected={selected === id} aria-controls={`${scope}-panel-${id}`} tabIndex={selected === id ? 0 : -1}
        onClick={() => onChange(id)}>{label}</button>)}
    </div>
    {tabs.map(([id]) => <div key={id} role="tabpanel" id={`${scope}-panel-${id}`}
      aria-labelledby={`${scope}-${id}`} hidden={id !== selected} tabIndex={0} className="k-research-panel">
      {id === selected || id === 'overview' ? children[id] : null}
    </div>)}
  </>
}
