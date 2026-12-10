import TickerSearch from './TickerSearch'

export default function WorkspaceIntro({ guest, recentTickers, onSearch, onScan, onTrack, onTour, onShowBrief, searchQuotaLabel }) {
  const recent = recentTickers.slice(0, 4)
  return (
    <section className={`k-research-intro ${guest ? 'k-research-intro-guest' : ''}`} aria-labelledby="workspace-heading">
      <div className="k-research-lead">
        {guest && <p className="k-research-kicker">Market research</p>}
        <h1 id="workspace-heading">{guest ? 'From market moves to what matters.' : 'Market overview'}</h1>
        {guest && <p className="k-research-subhead">Scan for setups, then check the chart and the company behind the ticker.</p>}
        <TickerSearch onSearch={onSearch} />
        <p role="status" className="text-xs text-[var(--c-text-muted)] tabular-nums">{searchQuotaLabel}</p>
        <div className="k-research-shortcuts" aria-label="Ticker shortcuts">
          <span>{recent.length ? 'Recent' : 'Explore'}</span>
          {(recent.length ? recent : ['AAPL', 'MSFT', 'SPY']).map(symbol => (
            <button type="button" key={symbol} onClick={() => onSearch(symbol)}>{symbol}</button>
          ))}
        </div>
        {guest && <button type="button" className="k-research-text-action" onClick={onTour}>Take a quick tour</button>}
      </div>
      {guest ? <aside className="k-research-example" aria-label="Research example">
        <p className="k-research-kicker">Try a real company</p>
        <div className="k-research-example-title"><strong>NVDA</strong><span>NVIDIA</span></div>
        <p>See how the chipmaker makes money, how the stock has moved, and what its technical signals mean.</p>
        <button type="button" className="k-research-button k-research-primary" onClick={() => onSearch('NVDA')}>Explore NVDA <span aria-hidden="true">›</span></button>
      </aside> : <div className="k-research-home-actions">
        {onShowBrief && <button type="button" className="k-research-button" onClick={onShowBrief}>Show morning brief</button>}
        <button type="button" className="k-research-button" onClick={onTrack}>Track Record</button>
        <button type="button" className="k-research-button k-research-primary" onClick={onScan}>Open Scanner</button>
      </div>}
      {guest && <div className="k-research-tool-line">
        <button type="button" className="k-research-text-action" onClick={onScan}>Open Stock Scanner <span aria-hidden="true">›</span></button>
        <button type="button" className="k-research-text-action" onClick={onTrack}>View Track Record <span aria-hidden="true">›</span></button>
      </div>}
    </section>
  )
}
