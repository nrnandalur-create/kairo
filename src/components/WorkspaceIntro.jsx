import TickerSearch from './TickerSearch'

function ToolLink({ number, title, detail, onClick }) {
  return (
    <button type="button" className="k-tool-link" onClick={onClick}>
      <span aria-hidden="true" className="k-tool-number">{number}</span>
      <span><strong>{title}</strong><small>{detail}</small></span>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

export default function WorkspaceIntro({ guest, recentTickers, onSearch, onScan, onTrack, onTour, onShowBrief }) {
  const recent = recentTickers.slice(0, 4)
  return (
    <section className="k-intro" aria-labelledby="workspace-heading">
      <div className="k-intro-main">
        <p className="k-eyebrow"><span aria-hidden="true" /> Equity research</p>
        <h1 id="workspace-heading">{guest ? 'See what moves the market.' : 'Market overview'}</h1>
        <p className="k-intro-description">
          {guest ? 'Research any ticker with price charts, technical signals, and AI analysis.' : 'Search a ticker or catch up on the stocks you follow.'}
        </p>
        <TickerSearch onSearch={onSearch} />
        <div className="k-quick-tickers">
          <span>{recent.length ? 'Recent' : 'Explore'}</span>
          {(recent.length ? recent : ['AAPL', 'NVDA', 'SPY']).map(symbol => (
            <button type="button" key={symbol} onClick={() => onSearch(symbol)}>{symbol}</button>
          ))}
        </div>
        {guest && <button type="button" className="k-reopen-brief" onClick={onTour}>Take a quick tour</button>}
        {onShowBrief && <button type="button" className="k-reopen-brief" onClick={onShowBrief}>Show morning brief</button>}
      </div>
      <aside className="k-intro-tools" aria-label="Research shortcuts">
        <p>Research tools</p>
        <ToolLink number="01" title="RSI Scan" detail="Find oversold and rebounding stocks" onClick={onScan} />
        <ToolLink number="02" title="Track Record" detail="Compare logged verdicts with SPY" onClick={onTrack} />
      </aside>
    </section>
  )
}
