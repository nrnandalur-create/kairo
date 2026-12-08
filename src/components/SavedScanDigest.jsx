import { useEffect, useState } from 'react'
import { onSavedScansChanged, requestSavedScans } from '../services/savedScans'

const marketDay = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

export default function SavedScanDigest({ userId, onOpenScan, onAnalyze }) {
  const [state, setState] = useState(null)
  useEffect(() => {
    if (!userId) return
    let controller
    const load = () => {
      controller?.abort()
      const current = new AbortController()
      controller = current
      requestSavedScans('GET', undefined, current.signal)
        .then(data => { if (!current.signal.aborted) setState({ userId, data }) })
        .catch(() => { if (!current.signal.aborted) setState({ userId, failed: true }) })
    }
    load()
    const unsubscribe = onSavedScansChanged(load)
    window.addEventListener('focus', load)
    return () => {
      controller?.abort()
      unsubscribe()
      window.removeEventListener('focus', load)
    }
  }, [userId])
  if (!userId || state?.userId !== userId) return null

  const { data } = state
  const items = data?.digest ?? []
  const alertCount = data?.isPro ? data.scans.filter(scan => scan.alerts_enabled).length : 0
  if (!alertCount) return null
  return (
    <section aria-labelledby="saved-scans-digest-title" className="rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-[var(--k-accent)]">Saved Scans</p>
          <h2 id="saved-scans-digest-title" className="mt-1 text-lg font-semibold text-[var(--c-text)]">New scan matches</h2>
        </div>
        <button type="button" onClick={onOpenScan} className="min-h-9 rounded-lg border border-[var(--c-border)] px-3 text-xs font-semibold text-[var(--c-text-muted)]">Open Scan</button>
      </div>
      {items.length === 0 ? <p className="mt-2 text-sm text-[var(--c-text-muted)]">No new-match digest yet. Your first completed comparison sets the baseline.</p> : <>
        <p className="mt-2 text-xs text-[var(--c-text-muted)]">Latest digest · {marketDay.format(new Date(`${items[0].session_date}T00:00:00Z`))} close</p>
        <ul className="mt-3 divide-y divide-[var(--c-border)]">
          {items.map(item => <li key={item.scan_id} className="flex flex-wrap items-center gap-2 py-2">
            <p className="mr-2 break-words text-sm font-semibold text-[var(--c-text)]">{item.name}</p>
            {item.tickers.slice(0, 8).map(ticker => <button key={ticker} type="button"
              onClick={() => onAnalyze ? onAnalyze(ticker) : onOpenScan()}
              className="min-h-8 rounded border border-[var(--c-border)] px-2 font-mono text-xs text-[var(--c-text)]">{ticker}</button>)}
            {item.tickers.length > 8 && <details className="text-xs text-[var(--c-text-muted)]">
              <summary className="cursor-pointer">+{item.tickers.length - 8} more</summary>
              <div className="mt-2 flex flex-wrap gap-2">
                {item.tickers.slice(8).map(ticker => <button key={ticker} type="button"
                  onClick={() => onAnalyze ? onAnalyze(ticker) : onOpenScan()}
                  className="min-h-8 rounded border border-[var(--c-border)] px-2 font-mono text-xs text-[var(--c-text)]">{ticker}</button>)}
              </div>
            </details>}
          </li>)}
        </ul>
      </>}
    </section>
  )
}
