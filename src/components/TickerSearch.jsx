import { useState, useEffect, useRef } from 'react'
import { exactSearchMatch, indexSymbol, profileSearch } from '../data/tickerProfiles'

const DEBOUNCE_MS = 280

async function searchSymbols(q, signal) {
  try {
    const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal })
    if (!r.ok) return profileSearch(q)
    const d = await r.json()
    return d.results ?? []
  } catch {
    return profileSearch(q)
  }
}

export default function TickerSearch({ onSearch, loading }) {
  const [value, setValue]         = useState('')
  const [results, setResults]     = useState([])
  const [open, setOpen]           = useState(false)
  const [fetching, setFetching]   = useState(false)
  const [highlighted, setHighlighted] = useState(-1)
  const [editing, setEditing] = useState(false)
  const containerRef = useRef(null)

  // Debounced autocomplete
  useEffect(() => {
    const q = value.trim()
    if (!editing || q.length < 2) return
    const controller = new AbortController()
    const id = setTimeout(async () => {
      const res = await searchSymbols(q, controller.signal)
      if (controller.signal.aborted) return
      setResults(res)
      setOpen(res.length > 0)
      setHighlighted(-1)
      setFetching(false)
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(id)
      controller.abort()
    }
  }, [value, editing])

  // Close dropdown on outside click
  useEffect(() => {
    function onMouseDown(e) {
      if (!containerRef.current?.contains(e.target)) { setOpen(false); setEditing(false); setFetching(false) }
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [])

  const commit = (sym) => {
    const ticker = indexSymbol(sym) ?? sym.trim().toUpperCase()
    if (!ticker || loading) return
    setOpen(false)
    setEditing(false)
    setFetching(false)
    setValue(ticker)
    onSearch(ticker)
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    const sym = highlighted >= 0 && results[highlighted]
      ? results[highlighted].symbol
      : results.find(r => exactSearchMatch(value, r.symbol, r.name))?.symbol ?? value
    commit(sym)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') { setOpen(false); setEditing(false); setFetching(false); return }
    if (!open || !results.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlighted(h => Math.min(h + 1, results.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlighted(h => Math.max(h - 1, -1))
    }
  }

  return (
    <form
      ref={containerRef}
      onSubmit={handleSubmit}
      className="k-ticker-search relative flex gap-2 w-full max-w-sm"
    >
      <div className="relative flex-1 min-w-0">
        <svg className="k-search-icon" width="17" height="17" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="7" cy="7" r="4.25" stroke="currentColor" strokeWidth="1.4" />
          <path d="m10.2 10.2 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <input
          type="text"
          value={value}
          onChange={e => {
            const next = e.target.value
            setValue(next)
            setResults([])
            setHighlighted(-1)
            setOpen(false)
            setEditing(true)
            setFetching(next.trim().length >= 2)
          }}
          onKeyDown={handleKeyDown}
          placeholder="Ticker, company, or index"
          aria-label="Ticker, company, or index"
          disabled={loading}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          inputMode="search"
          className="k-search-input w-full bg-[var(--c-input-bg)] border border-[var(--c-input-border)] rounded-xl px-4 py-2.5 text-base sm:text-sm text-[var(--c-text)] placeholder-[var(--c-input-placeholder)] outline-none transition-all duration-200 focus:border-[#22B585] focus:bg-[var(--c-input-bg)] focus:shadow-[0_0_0_3px_rgba(29,158,117,0.12)] disabled:opacity-40 disabled:cursor-not-allowed"
        />

        {/* Dropdown */}
        {(open || (fetching && value.trim().length >= 2)) && (
          <div className="absolute top-full left-0 right-0 mt-1.5 glass-card rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.6)] z-50 origin-top animate-fade">
            {fetching && !results.length ? (
              <div className="flex flex-col gap-2 p-3">
                {[1, 2, 3].map(i => (
                  <div key={i} className="flex items-center justify-between gap-4 px-1 py-1">
                    <div className="h-3 w-12 rounded-full shimmer" />
                    <div className="h-3 w-32 rounded-full shimmer" />
                  </div>
                ))}
              </div>
            ) : (
              results.map((r, i) => (
                <button
                  key={r.symbol}
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => commit(r.symbol)}
                  onMouseEnter={() => setHighlighted(i)}
                  className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors duration-100 ${
                    i > 0 ? 'border-t border-[var(--c-border)]' : ''
                  } ${i === highlighted ? 'bg-[#22B585]/10' : 'hover:bg-[var(--c-hover-bg)]'}`}
                >
                  <span className="text-sm font-bold text-[var(--c-text)] shrink-0 w-14">{r.symbol}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs text-[var(--c-text)] truncate">{r.name}</span>
                    {r.blurb && <span className="block text-[11px] text-[var(--c-text-faint)] truncate">{r.blurb}</span>}
                  </span>
                  {r.type && <span className="shrink-0 text-[10px] text-[var(--c-text-faint)]">{r.type}</span>}
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={loading || !value.trim()}
        className="k-primary k-research-search-submit bg-[#22B585] hover:bg-[#2BC093] active:scale-[0.96] active:bg-[#178f68] disabled:opacity-35 disabled:cursor-not-allowed text-white font-semibold text-sm px-5 py-2.5 rounded-xl transition-all duration-150 cursor-pointer select-none whitespace-nowrap"
      >
        {loading ? '…' : 'Analyze'}
      </button>
    </form>
  )
}
