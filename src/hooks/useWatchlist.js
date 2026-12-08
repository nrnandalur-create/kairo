import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'

// ─── localStorage migration ──────────────────────────────────────────────────
// On first login we read whatever the user had saved locally, push it to
// Supabase, then clear the local key so the migration only runs once.
async function migrateFromLocalStorage(userId) {
  const migrationKey = `kairo_migrated_${userId}`
  if (localStorage.getItem(migrationKey)) return          // already done

  const raw = localStorage.getItem('kairo_watchlist')
  if (!raw) {
    localStorage.setItem(migrationKey, '1')
    return
  }

  try {
    const tickers = JSON.parse(raw)                       // ['AAPL','TSLA',…]
    if (!Array.isArray(tickers) || tickers.length === 0) {
      localStorage.setItem(migrationKey, '1')
      return
    }

    const rows = tickers.map(ticker => ({ user_id: userId, ticker: ticker.toUpperCase() }))
    const { error } = await supabase
      .from('watchlists')
      .upsert(rows, { onConflict: 'user_id,ticker', ignoreDuplicates: true })

    if (!error) {
      localStorage.removeItem('kairo_watchlist')
      localStorage.setItem(migrationKey, '1')
      console.log(`[kairo] Migrated ${rows.length} watchlist tickers to Supabase`)
    }
  } catch (e) {
    console.warn('[kairo] localStorage migration failed', e)
  }
}

// ─── hook ────────────────────────────────────────────────────────────────────
export function useWatchlist(userId) {
  const [snapshot, setSnapshot] = useState({ userId: null, rows: [], error: null })
  const requestRef = useRef(0)
  const activeUserRef = useRef(null)

  const fetchWatchlist = useCallback(async () => {
    if (!userId || activeUserRef.current !== userId) return
    const request = ++requestRef.current
    let data, error
    try {
      const result = await supabase
        .from('watchlists')
        .select('*')
        .eq('user_id', userId)
        .order('added_at', { ascending: true })
      ;({ data, error } = result)
    } catch (err) {
      error = err
    }
    if (request !== requestRef.current || activeUserRef.current !== userId) return
    setSnapshot({ userId, rows: error ? [] : data ?? [], error: error ?? null })
  }, [userId])

  useEffect(() => {
    activeUserRef.current = userId ?? null
    let cancelled = false
    if (userId) {
      // A storage restriction must not block reading the server-side list.
      migrateFromLocalStorage(userId)
        .catch(() => {})
        .finally(() => { if (!cancelled) fetchWatchlist() })
    }
    return () => {
      cancelled = true
      activeUserRef.current = null
      requestRef.current += 1
    }
  }, [userId, fetchWatchlist])

  const setWatchlist = useCallback(update => {
    if (activeUserRef.current !== userId) return
    setSnapshot(prev => prev.userId === userId && !prev.error ? { ...prev, rows: update(prev.rows) } : prev)
  }, [userId])

  const ownsSnapshot = !!userId && snapshot.userId === userId
  const watchlist = ownsSnapshot ? snapshot.rows : []
  const loading = !!userId && !ownsSnapshot
  const error = ownsSnapshot ? snapshot.error : null

  const addTicker = useCallback(async (ticker, note = null) => {
    if (!userId) return
    const { data, error } = await supabase
      .from('watchlists')
      .upsert({ user_id: userId, ticker: ticker.toUpperCase(), note },
               { onConflict: 'user_id,ticker' })
      .select()
      .single()

    if (!error) setWatchlist(prev => {
      const exists = prev.find(w => w.ticker === ticker.toUpperCase())
      return exists ? prev : [...prev, data]
    })
    return { error }
  }, [userId, setWatchlist])

  const removeTicker = useCallback(async (ticker) => {
    if (!userId) return
    const { error } = await supabase
      .from('watchlists')
      .delete()
      .eq('user_id', userId)
      .eq('ticker', ticker.toUpperCase())

    if (!error) setWatchlist(prev => prev.filter(w => w.ticker !== ticker.toUpperCase()))
    return { error }
  }, [userId, setWatchlist])

  const updateNote = useCallback(async (ticker, note) => {
    if (!userId) return
    const { error } = await supabase
      .from('watchlists')
      .update({ note })
      .eq('user_id', userId)
      .eq('ticker', ticker.toUpperCase())

    if (!error) setWatchlist(prev =>
      prev.map(w => w.ticker === ticker.toUpperCase() ? { ...w, note } : w)
    )
    return { error }
  }, [userId, setWatchlist])

  const setAlert = useCallback(async (ticker, alertPrice, alertDirection, emailAlerts = false) => {
    if (!userId) return
    // Reset last_fired_at whenever the alert changes so a new threshold
    // can fire immediately instead of inheriting the old cool-down window.
    const { error } = await supabase
      .from('watchlists')
      .update({
        alert_price:     alertPrice,
        alert_direction: alertDirection,
        email_alerts:    !!emailAlerts,
        last_fired_at:   null,
      })
      .eq('user_id', userId)
      .eq('ticker', ticker.toUpperCase())

    if (!error) setWatchlist(prev =>
      prev.map(w => w.ticker === ticker.toUpperCase()
        ? { ...w, alert_price: alertPrice, alert_direction: alertDirection, email_alerts: !!emailAlerts, last_fired_at: null }
        : w
      )
    )
    return { error }
  }, [userId, setWatchlist])

  return { watchlist, loading, error, addTicker, removeTicker, updateNote, setAlert, refetch: fetchWatchlist }
}
