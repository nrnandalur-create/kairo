import { useState, useEffect, useRef } from 'react'
import { downloadCsv } from '../utils/csv'

const quoteTime = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' })

function fmtPrice(n) {
  if (n == null || isNaN(n)) return '—'
  return Number(n).toFixed(2)
}

function fmtPct(n) {
  if (n == null || isNaN(n)) return '—'
  return `${n >= 0 ? '+' : ''}${Number(n).toFixed(2)}%`
}

// ── Supabase-backed alert badge ────────────────────────────────────────────────
function AlertBadge({ price, alertPrice, alertDirection }) {
  if (price == null || alertPrice == null || !alertDirection) return null
  if (alertDirection === 'above' && price >= alertPrice)
    return <span className="text-[9px] font-bold text-[#22B585] bg-[#22B585]/10 border border-[#22B585]/25 px-1.5 py-0.5 rounded-full leading-none shrink-0">▲ ALERT</span>
  if (alertDirection === 'below' && price <= alertPrice)
    return <span className="text-[9px] font-bold text-[#ef5454] bg-[#ef5454]/10 border border-[#ef5454]/25 px-1.5 py-0.5 rounded-full leading-none shrink-0">▼ ALERT</span>
  return null
}

// ── Bell icon SVG ──────────────────────────────────────────────────────────────
function BellIcon({ filled }) {
  return filled ? (
    <svg width="11" height="11" viewBox="0 0 14 14" fill="none">
      <path d="M7 1.5A3.5 3.5 0 003.5 5v3.5L2 10h10l-1.5-1.5V5A3.5 3.5 0 007 1.5z" fill="currentColor"/>
      <path d="M5.5 10.5a1.5 1.5 0 003 0" stroke="currentColor" strokeWidth="1.2"/>
    </svg>
  ) : (
    <svg width="11" height="11" viewBox="0 0 14 14" fill="none">
      <path d="M7 1.5A3.5 3.5 0 003.5 5v3.5L2 10h10l-1.5-1.5V5A3.5 3.5 0 007 1.5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
      <path d="M5.5 10.5a1.5 1.5 0 003 0" stroke="currentColor" strokeWidth="1.2"/>
    </svg>
  )
}

// ── Bell popover for setting / clearing alerts ─────────────────────────────────
function AlertPopover({ symbol, alertPrice, alertDirection, emailAlerts, price, onAlertUpdate }) {
  const [open,     setOpen]    = useState(false)
  const [inputVal, setInputVal] = useState(alertPrice != null ? String(alertPrice) : '')
  const [dir,      setDir]     = useState(alertDirection ?? 'above')
  const [email,    setEmail]   = useState(!!emailAlerts)
  const ref = useRef(null)

  const toggle = event => {
    event.stopPropagation()
    if (!open) {
      setInputVal(alertPrice == null ? '' : String(alertPrice))
      setDir(alertDirection ?? 'above')
      setEmail(!!emailAlerts)
    }
    setOpen(!open)
  }

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const handler = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const hasAlert = alertPrice != null
  const isTriggered = hasAlert && price != null && (
    (alertDirection === 'above' && price >= alertPrice) ||
    (alertDirection === 'below' && price <= alertPrice)
  )

  const bellColor = isTriggered ? (alertDirection === 'above' ? 'var(--k-up)' : 'var(--k-down)')
                  : hasAlert    ? '#e3a234'
                  : undefined

  const handleSave = async e => {
    e.stopPropagation()
    const val = parseFloat(inputVal)
    if (!inputVal || isNaN(val) || val <= 0) return
    await onAlertUpdate(symbol, val, dir, email)
    setOpen(false)
  }

  const handleClear = async e => {
    e.stopPropagation()
    await onAlertUpdate(symbol, null, null, false)
    setInputVal('')
    setEmail(false)
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative shrink-0" onClick={e => e.stopPropagation()}>
      <button
        onClick={toggle}
        aria-label={hasAlert ? 'Edit price alert' : 'Set price alert'}
        type="button"
        aria-expanded={open}
        style={{ color: bellColor ?? 'var(--c-text-muted)' }}
      >
        <BellIcon filled={hasAlert} />
      </button>

      {open && (
        <div className="absolute top-full right-0 mt-1.5 w-48 glass-card rounded-xl p-3 z-30 shadow-2xl flex flex-col gap-2.5">
          <p className="text-[9px] font-bold text-[var(--c-text-faint)] uppercase tracking-widest">Price Alert</p>

          {/* Direction toggle */}
          <div className="flex gap-1">
            {['above', 'below'].map(d => (
              <button
                key={d}
                onClick={e => { e.stopPropagation(); setDir(d) }}
                className={`flex-1 text-[10px] font-bold py-1 rounded-lg border transition-all ${
                  dir === d
                    ? d === 'above'
                      ? 'bg-[#22B585]/10 border-[#22B585]/30 text-[#22B585]'
                      : 'bg-[#ef5454]/10 border-[#ef5454]/30 text-[#ef5454]'
                    : 'bg-transparent border-[var(--c-border)] text-[var(--c-text-faint)] hover:border-[var(--c-border-strong)]'
                }`}
              >
                {d === 'above' ? '▲ Above' : '▼ Below'}
              </button>
            ))}
          </div>

          {/* Price input */}
          <input
            type="number"
            min="0"
            step="0.01"
            value={inputVal}
            onChange={e => setInputVal(e.target.value)}
            onClick={e => e.stopPropagation()}
            onKeyDown={e => e.key === 'Enter' && handleSave(e)}
            placeholder={price != null ? fmtPrice(price) : 'Price'}
            className="w-full bg-[var(--c-input-bg)] border border-[var(--c-input-border)] rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-[var(--c-text)] placeholder-[var(--c-input-placeholder)] outline-none focus:border-[#22B585] transition-colors"
          />

          {/* Email-on-trigger toggle */}
          <label className="flex items-center gap-2 text-[10px] text-[var(--c-text-faint)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={email}
              onChange={e => { e.stopPropagation(); setEmail(e.target.checked) }}
              onClick={e => e.stopPropagation()}
              className="accent-[#22B585] w-3 h-3 cursor-pointer"
            />
            Email me when triggered
          </label>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleSave}
              disabled={!inputVal}
              className="flex-1 bg-[#22B585] disabled:opacity-30 hover:bg-[#2BC093] text-white text-[10px] font-bold py-1.5 rounded-lg transition-colors cursor-pointer disabled:cursor-default"
            >
              Set Alert
            </button>
            {hasAlert && (
              <button
                onClick={handleClear}
                className="text-[10px] text-[var(--c-text-faint)] hover:text-[#ef5454] transition-colors shrink-0"
              >
                Clear
              </button>
            )}
          </div>

          {hasAlert && (
            <p className="text-[9px] text-[var(--c-text-fainter)] leading-relaxed">
              Alert when {symbol} goes {alertDirection} ${fmtPrice(alertPrice)}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// ── Inline note editor ─────────────────────────────────────────────────────────
function NoteInline({ symbol, note, onSave }) {
  const [editing, setEditing] = useState(false)
  const [draft,   setDraft]   = useState(note ?? '')
  const inputRef              = useRef(null)

  useEffect(() => { if (editing) inputRef.current?.focus() }, [editing])

  function commit() {
    const trimmed = draft.trim()
    setEditing(false)
    if (trimmed !== (note ?? '')) onSave(symbol, trimmed || null)
  }

  function onKeyDown(e) {
    if (e.key === 'Enter') { e.preventDefault(); commit() }
    if (e.key === 'Escape') { setDraft(note ?? ''); setEditing(false) }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        onClick={e => e.stopPropagation()}
        maxLength={120}
        placeholder="Add a note…"
        className="w-full text-[10px] text-[var(--c-text-muted)] bg-[var(--c-input-bg)] border border-[#22B585]/40 rounded px-1.5 py-0.5 outline-none placeholder-[var(--c-input-placeholder)] leading-tight"
      />
    )
  }

  if (note) {
    return (
      <button
        onClick={e => { e.stopPropagation(); setDraft(note ?? ''); setEditing(true) }}
        className="flex items-center gap-1 text-left group/note"
        title="Edit note"
      >
        <span className="text-[10px] text-[var(--c-text-faint)] leading-tight truncate max-w-[120px]">{note}</span>
        <svg className="opacity-0 group-hover/note:opacity-100 shrink-0 transition-opacity" width="9" height="9" viewBox="0 0 12 12" fill="none">
          <path d="M8.5 1.5a1.5 1.5 0 012.12 2.12L3.75 10.5 1 11l.5-2.75 6.94-6.75z" stroke="#4b6358" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
    )
  }

  return (
    <button
      onClick={e => { e.stopPropagation(); setDraft(note ?? ''); setEditing(true) }}
      className="text-[10px] text-[var(--c-text-fainter)] hover:text-[var(--c-text-faint)] leading-tight transition-colors"
    >
      + note
    </button>
  )
}

// ── Tile ───────────────────────────────────────────────────────────────────────
function WatchlistRow({
  symbol, note, price, changePct, loading, quotedAt,
  alertPrice, alertDirection, emailAlerts,
  onSelect, onRemove, onNoteUpdate, onAlertUpdate,
}) {
  const stamp = Number.isFinite(quotedAt) && quotedAt > 0 && quotedAt < 8.64e15 ? new Date(quotedAt) : null
  return (
    <li className="k-watchlist-row">
      <div className="k-watchlist-symbol">
        <button type="button" className="k-watchlist-select" onClick={() => onSelect(symbol)}>{symbol} <span aria-hidden="true">›</span></button>
        <AlertBadge price={price} alertPrice={alertPrice} alertDirection={alertDirection} />
        <NoteInline symbol={symbol} note={note} onSave={onNoteUpdate} />
      </div>
      <div className="k-watchlist-quote">
        <strong>{price == null ? (loading ? 'Loading…' : '—') : `$${fmtPrice(price)}`}</strong>
        <span data-tone={changePct > 0 ? 'up' : changePct < 0 ? 'down' : undefined}>{fmtPct(changePct)}</span>
        {stamp && <time dateTime={stamp.toISOString()}>{quoteTime.format(stamp)}</time>}
      </div>
      <div className="k-watchlist-actions">
        {onAlertUpdate && <AlertPopover symbol={symbol} alertPrice={alertPrice} alertDirection={alertDirection}
          emailAlerts={emailAlerts} price={price} onAlertUpdate={onAlertUpdate} />}
        <button type="button" onClick={() => onRemove(symbol)} aria-label={`Remove ${symbol} from watchlist`} title={`Remove ${symbol}`}>×</button>
      </div>
    </li>
  )
}

// ── Watchlist ──────────────────────────────────────────────────────────────────
export default function Watchlist({ rows = [], quotes = [], loading = false, error, quoteError, onSelect, onRemove, onNoteUpdate, onAlertUpdate }) {
  const [expanded, setExpanded] = useState(false)
  const items = rows.map(row => {
    const q = quotes.find(x => x.symbol === row.ticker)
    return {
      symbol:         row.ticker,
      note:           row.note           ?? null,
      alertPrice:     row.alert_price    ?? null,
      alertDirection: row.alert_direction ?? null,
      emailAlerts:    row.email_alerts    ?? false,
      price:          q?.price           ?? null,
      changePct:      q?.changePct       ?? null,
      quotedAt:       q?.quotedAt        ?? null,
    }
  })

  const exportCsv = () => {
    const headers = ['Ticker', 'Price', 'Change %', 'Note', 'Alert Price', 'Alert Direction']
    const data = items.map(it => [
      it.symbol,
      it.price ?? '',
      it.changePct == null ? '' : it.changePct.toFixed(2),
      it.note ?? '',
      it.alertPrice ?? '',
      it.alertDirection ?? '',
    ])
    downloadCsv(`watchlist-${new Date().toISOString().slice(0, 10)}.csv`, headers, data)
  }

  return (
    <section className="k-research-surface k-research-watchlist" aria-labelledby="watchlist-heading">
      <header>
        <div>
          <h2 id="watchlist-heading">Your watchlist</h2>
          <p>{items.length ? `${items.length} saved ${items.length === 1 ? 'ticker' : 'tickers'} · Change vs. prior close` : 'Keep the stocks you follow in one place.'}</p>
        </div>
        {items.length > 0 && <button type="button" onClick={exportCsv} className="k-research-button" aria-label="Export watchlist as CSV">CSV</button>}
      </header>
      {error && <p className="k-research-note" role="status">Your saved watchlist couldn’t load.</p>}
      {quoteError && items.length > 0 && <p className="k-research-note" role="status">Quotes couldn’t refresh. Prices may be unavailable or from an earlier update.</p>}
      {!items.length && !error && <p className="k-research-note" role="status">{loading ? 'Loading your watchlist…' : 'Look up a stock and use the bookmark beside its name to add it here.'}</p>}
      <ul id="watchlist-rows">{(expanded ? items : items.slice(0, 5)).map(item => <WatchlistRow key={item.symbol} {...item} loading={loading}
        onSelect={onSelect} onRemove={onRemove} onNoteUpdate={onNoteUpdate} onAlertUpdate={onAlertUpdate} />)}</ul>
      {items.length > 5 && <button type="button" className="k-research-text-action" aria-expanded={expanded} aria-controls="watchlist-rows"
        onClick={() => setExpanded(value => !value)}>{expanded ? 'Show fewer tickers' : `Show all ${items.length} tickers`}</button>}
    </section>
  )
}
