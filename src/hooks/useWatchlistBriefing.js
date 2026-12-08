import { useEffect, useState } from 'react'
import { fetchWatchlistEarnings, fetchWatchlistQuotes } from '../services/watchlistQuotes'

const IDLE = { status: 'idle', data: null }
const LOADING = { status: 'loading', data: null }

function useRefreshableFeed(key, loader, everyMs) {
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    let running = false
    const refresh = async () => {
      if (running || document.visibilityState === 'hidden') return
      running = true
      try {
        const data = await loader({ key, signal: controller.signal })
        if (!controller.signal.aborted) setResult({ key, status: 'ready', data })
      } catch {
        if (!controller.signal.aborted) {
          setResult(prev => ({ key, status: 'error', data: prev?.key === key ? prev.data : null }))
        }
      } finally {
        running = false
      }
    }
    refresh()
    const timer = setInterval(refresh, everyMs)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [key, loader, everyMs])

  if (!key) return IDLE
  return result?.key === key ? result : LOADING
}

function loadQuotes({ key, signal }) {
  return fetchWatchlistQuotes(key.split(','), { signal })
}

export function useWatchlistBriefing(rows, enabled) {
  const tickerKey = enabled ? [...new Set(rows.map(row => row.ticker))].sort().join(',') : ''
  const quotes = useRefreshableFeed(tickerKey, loadQuotes, 60_000)
  const earnings = useRefreshableFeed(tickerKey ? 'earnings' : '', fetchWatchlistEarnings, 1_800_000)
  return { quotes, earnings }
}
