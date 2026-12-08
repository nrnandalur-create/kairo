import { useEffect, useState } from 'react'
import { notifySavedScansChanged, requestSavedScans } from '../services/savedScans'
import { SCAN_PRESETS } from '../../lib/savedScanFilters.js'

const secondary = 'min-h-9 rounded-lg border border-[var(--c-border)] px-3 py-1.5 text-xs font-semibold text-[var(--c-text-muted)] hover:text-[var(--c-text)] disabled:opacity-50'

export default function SavedScansPanel({ userId, preset, sector, onActivate, allowSave = true }) {
  const [state, setState] = useState(null)
  const [name, setName] = useState('')
  const [alerts, setAlerts] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [revision, refresh] = useState(0)

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    requestSavedScans('GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) { setState({ userId, data }); setError(null) } })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [userId, revision])

  if (!userId) return null
  const data = state?.userId === userId ? state.data : null
  const scans = data?.scans ?? []
  const atLimit = data && scans.length >= data.scanLimit

  async function mutate(method, body) {
    setBusy(true)
    setError(null)
    try {
      await requestSavedScans(method, body)
      if (method === 'POST') { setName(''); setAlerts(false) }
      refresh(rev => rev + 1)
      notifySavedScansChanged()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="mb-4 rounded-xl border border-[var(--c-border)] bg-[var(--c-input-bg)]">
      <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-[var(--c-text)]">
        Synced preset scans{scans.length > 0 ? ` (${scans.length})` : ''}
      </summary>
      <div className="flex flex-col gap-3 px-3 pb-3">
        {error && <p role="alert" className="text-xs text-[var(--c-text-muted)]">
          {error} {!data && <button type="button" onClick={() => refresh(rev => rev + 1)} className="underline">Retry</button>}
        </p>}
        {!error && !data && <p className="text-xs text-[var(--c-text-muted)]">Loading saved scans…</p>}
        {scans.length > 0 && <ul className="divide-y divide-[var(--c-border)]">
          {scans.map(scan => (
            <li key={scan.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <button type="button" disabled={scan.locked} className="block max-w-full truncate text-left text-sm font-semibold text-[var(--c-text)] hover:underline disabled:opacity-50"
                  onClick={() => onActivate(scan)}>{scan.name}</button>
                <p className="text-[11px] text-[var(--c-text-muted)]">
                  {SCAN_PRESETS[scan.preset]} · {scan.sector ?? 'All S&P 500'}
                  {scan.locked ? ' · Pro' : ''}
                </p>
              </div>
              {(data.isPro || scan.alerts_enabled) && <button type="button" disabled={busy} className={secondary}
                aria-label={`${scan.alerts_enabled ? 'Disable' : 'Enable'} new-match alerts for ${scan.name}`}
                onClick={() => mutate('PATCH', { id: scan.id, alertsEnabled: !scan.alerts_enabled })}>
                Alerts {scan.alerts_enabled ? 'on' : 'off'}
              </button>}
              <button type="button" disabled={busy} className={secondary} aria-label={`Delete ${scan.name}`}
                onClick={() => mutate('DELETE', { id: scan.id })}>Delete</button>
            </li>
          ))}
        </ul>}
        {data && !atLimit && allowSave && <form onSubmit={event => {
          event.preventDefault()
          if (!busy && name.trim()) mutate('POST', { name, preset, sector, alertsEnabled: alerts })
        }} className="space-y-2">
          <label className="block text-xs font-semibold text-[var(--c-text)]">
            Save {SCAN_PRESETS[preset]} · {sector ?? 'All S&P 500'}
            <input value={name} onChange={event => setName(event.target.value)} required maxLength={60}
              className="mt-1 block min-h-10 w-full rounded-lg border border-[var(--c-input-border)] bg-[var(--c-card)] px-3 text-sm text-[var(--c-text)]"
              placeholder="Scan name" aria-label="Scan name" />
          </label>
          {data.isPro && <label className="flex items-center gap-2 text-xs text-[var(--c-text-muted)]">
            <input type="checkbox" checked={alerts} onChange={event => setAlerts(event.target.checked)} />
            Show new-match alerts on Home
          </label>}
          <button type="submit" disabled={busy || !name.trim()} className={secondary}>Save current filters</button>
        </form>}
        {!allowSave && <p className="text-xs text-[var(--c-text-muted)]">Only the two standard setups can sync or send Home alerts. Save custom rules under Custom scans on this device.</p>}
        {data && !data.isPro && <p className="text-xs text-[var(--c-text-muted)]">
          Free includes one saved scan. <a href="/pricing" className="underline">Kairo Pro</a> adds more scans and new-match alerts.
        </p>}
        {data?.isPro && atLimit && <p className="text-xs text-[var(--c-text-muted)]">You’ve reached the saved scan limit.</p>}
        {data?.isPro && <p className="text-xs text-[var(--c-text-muted)]">Alerts use completed sessions. The first scan sets your baseline and won’t send an alert.</p>}
      </div>
    </details>
  )
}
