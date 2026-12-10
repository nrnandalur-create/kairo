import { useCallback, useEffect, useRef, useState } from 'react'

// Free-tier daily quotas. Pro users bypass this entire hook via `isPro` in
// the consumer. The counters live in localStorage keyed by UTC date so they
// reset naturally at midnight UTC — no server round-trip needed.
export const FREE_SEARCH_LIMIT = 5
export const FREE_VERDICT_LIMIT = 1  // AI Recommendation reveals per day

const STORAGE_KEY = 'kairo_free_quota_v1'

function utcDateKey() {
  const d = new Date()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

function readState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { date: utcDateKey(), searches: [], verdicts: 0 }
    const parsed = JSON.parse(raw)
    if (parsed?.date !== utcDateKey()) {
      // Different UTC day — reset.
      return { date: utcDateKey(), searches: [], verdicts: 0 }
    }
    return {
      date:     parsed.date,
      searches: Array.isArray(parsed.searches)
        ? [...new Set(parsed.searches.filter(s => typeof s === 'string').map(s => s.trim().toUpperCase()).filter(Boolean))].slice(0, FREE_SEARCH_LIMIT)
        : [],
      verdicts: Number.isFinite(+parsed.verdicts) ? +parsed.verdicts : 0,
    }
  } catch {
    return { date: utcDateKey(), searches: [], verdicts: 0 }
  }
}

function writeState(s) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)) } catch { /* non-fatal */ }
}

// Count only a new ticker. An exhausted account can still reopen a ticker it used today.
export function decideTickerSearch(searches, ticker, isPro = false) {
  if (isPro) return { ok: true, remaining: Infinity, searches }
  const symbol = ticker?.trim().toUpperCase()
  const remaining = Math.max(0, FREE_SEARCH_LIMIT - searches.length)
  if (!symbol || searches.includes(symbol)) return { ok: true, remaining, searches }
  if (!remaining) return { ok: false, remaining, searches }
  return { ok: true, remaining: remaining - 1, searches: [...searches, symbol] }
}

export function useSearchQuota({ isPro }) {
  const [state, setState] = useState(readState)
  const current = useRef(state)

  const sync = useCallback((next, persist = false) => {
    current.current = next
    if (persist) writeState(next)
    setState(next)
  }, [])

  useEffect(() => {
    const recheckDay = () => {
      if (current.current.date !== utcDateKey()) sync(readState())
    }
    const syncOtherTab = event => {
      if (event.key === STORAGE_KEY || event.key === null) sync(readState())
    }
    let id
    const scheduleMidnight = () => {
      const next = new Date()
      next.setUTCHours(24, 0, 0, 0)
      id = setTimeout(() => { recheckDay(); scheduleMidnight() }, Math.max(1, next - Date.now()))
    }
    scheduleMidnight()
    window.addEventListener('focus', recheckDay)
    window.addEventListener('storage', syncOtherTab)
    return () => {
      clearTimeout(id)
      window.removeEventListener('focus', recheckDay)
      window.removeEventListener('storage', syncOtherTab)
    }
  }, [sync])

  const registerSearch = useCallback((ticker) => {
    const prev = current.current
    const base = prev.date === utcDateKey() ? prev : readState()
    const { ok, remaining, searches } = decideTickerSearch(base.searches, ticker, isPro)
    if (searches !== base.searches) sync({ ...base, searches }, true)
    else if (base !== prev) sync(base)
    return { ok, remaining }
  }, [isPro, sync])

  const registerVerdictReveal = useCallback(() => {
    if (isPro) return { ok: true, remaining: Infinity }
    const prev = current.current
    const base = prev.date === utcDateKey() ? prev : readState()
    const remaining = Math.max(0, FREE_VERDICT_LIMIT - base.verdicts)
    if (remaining) sync({ ...base, verdicts: base.verdicts + 1 }, true)
    else if (base !== prev) sync(base)
    return { ok: remaining > 0, remaining: Math.max(0, remaining - 1) }
  }, [isPro, sync])

  const searchesRemaining = Math.max(0, FREE_SEARCH_LIMIT - state.searches.length)
  const verdictsRemaining = Math.max(0, FREE_VERDICT_LIMIT - state.verdicts)
  return {
    date:              state.date,
    searchesUsed:      state.searches.length,
    searchesRemaining: isPro ? Infinity : searchesRemaining,
    canSearch:         isPro || searchesRemaining > 0,
    verdictsUsed:      state.verdicts,
    verdictsRemaining: isPro ? Infinity : verdictsRemaining,
    canRevealVerdict:  isPro || verdictsRemaining > 0,
    registerSearch,
    registerVerdictReveal,
    limits: { search: FREE_SEARCH_LIMIT, verdict: FREE_VERDICT_LIMIT },
  }
}
