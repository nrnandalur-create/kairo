import { useEffect, useState } from 'react'
import { onSavedScansChanged, requestSavedScans } from '../services/savedScans'

const closeDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const labelDate = value => closeDate.format(new Date(`${value}T12:00:00Z`))

export default function SavedScanDigest({ userId, onOpenScan }) {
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
        .catch(() => {
          if (!current.signal.aborted) setState(previous => ({ userId, failed: true,
            data: previous?.userId === userId ? previous.data : null }))
        })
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

  const { data, failed } = state
  const scans = data?.scans ?? []
  const digestByScan = new Map((data?.digest ?? []).map(item => [item.scan_id, item]))
  if (!scans.length && !failed) return null

  return (
    <section aria-labelledby="saved-scans-digest-title" className="k-research-surface k-scan-home">
      <header>
        <div>
          <h2 id="saved-scans-digest-title">Your saved scans</h2>
          <p>Pick up where you left off, or review new matches after the close.</p>
        </div>
        <button type="button" onClick={() => onOpenScan({ showSaved: true })} className="k-research-button">Manage scans</button>
      </header>
      {failed && <p className="k-attention text-xs" role="status">Saved scans couldn’t refresh.{scans.length ? ' Showing the last available update.' : ''}</p>}
      <ul>{scans.map(scan => {
        const item = digestByScan.get(scan.id)
        const hasNew = item?.tickers?.length > 0
        const lastChecked = scan.last_session && labelDate(scan.last_session)
        const olderMatch = hasNew && scan.last_session && item.session_date !== scan.last_session
        return <li key={scan.id}>
          <div className="min-w-0">
            <p className="font-semibold text-sm text-[var(--c-text-strong)] break-words">{scan.name}</p>
            <p className="k-scan-home-detail">
              {scan.locked ? 'Available with Pro' : hasNew
                ? `${olderMatch ? 'Last new matches: ' : ''}${item.tickers.length} new ${item.tickers.length === 1 ? 'match' : 'matches'} · ${labelDate(item.session_date)} close`
                : scan.alerts_enabled ? (lastChecked ? `No new matches · Checked ${lastChecked} close` : 'Waiting for the first completed comparison')
                : 'Saved to your account'}
            </p>
            {hasNew && <p className="k-scan-home-symbols">{item.tickers.slice(0, 5).join(', ')}
              {item.tickers.length > 5 && ` +${item.tickers.length - 5} more`}</p>}
          </div>
          {!scan.locked && <button type="button" className="k-research-button" onClick={() => onOpenScan({
            recipe: scan,
            ...(hasNew ? { digest: { scanId: scan.id, session: item.session_date } } : {}),
          })} aria-label={`${hasNew ? 'View new matches for' : 'Open'} ${scan.name}`}>
            {hasNew ? 'View new matches' : 'Open scan'}
          </button>}
        </li>
      })}</ul>
    </section>
  )
}
