import { useEffect, useState } from 'react'
import { notifySavedScansChanged, requestSavedScans } from '../services/savedScans'
import { SCAN_PRESETS } from '../../lib/savedScanFilters.js'

const secondary = 'k-scan-button'
const input = 'k-scan-input'
const labels = { ...SCAN_PRESETS, custom: 'Custom scan' }

export default function SavedScansPanel({ userId, config, onActivate, allowSave = true }) {
  const [state, setState] = useState(null)
  const [name, setName] = useState('')
  const [alerts, setAlerts] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [revision, refresh] = useState(0)

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    requestSavedScans('GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) { setState({ userId, data }); setError('') } })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [userId, revision])

  if (!userId) return null
  const data = state?.userId === userId ? state.data : null
  const scans = data?.scans ?? []
  const atLimit = data && scans.length >= data.scanLimit
  const advanced = config.preset === 'custom' || config.rules.length > 0 || config.earningsOnly
  const monitorable = !config.earningsOnly
  const syncUnavailable = advanced && data?.customSyncReady === false
  const needsRules = config.preset === 'custom' && !config.rules.length && !config.sector && !config.earningsOnly

  async function mutate(method, body) {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      await requestSavedScans(method, body)
      if (method === 'POST') { setName(''); setAlerts(false); setStatus('Scan saved to your account.') }
      else setStatus(method === 'DELETE' ? 'Saved scan removed.' : body.alertsEnabled ? 'Home monitoring enabled.' : 'Home monitoring paused.')
      refresh(rev => rev + 1)
      notifySavedScansChanged()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Account scans" className="k-scan-save-account">
      <div className="flex flex-col gap-2.5">
        {error && <p role="alert" className="text-xs k-attention">
          {error} {!data && <button type="button" onClick={() => refresh(rev => rev + 1)} className="underline">Retry</button>}
        </p>}
        {status && <p role="status" className="text-xs text-[var(--c-text-muted)]">{status}</p>}
        {!error && !data && <p role="status" className="text-xs text-[var(--c-text-muted)]">Loading account scans…</p>}
        {data && !atLimit && !syncUnavailable && allowSave && !needsRules && (data.isPro || !advanced) && <form onSubmit={event => {
          event.preventDefault()
          if (!busy && name.trim()) void mutate('POST', { name, ...config, alertsEnabled: monitorable && alerts })
        }} className="space-y-2">
          <label className="block text-xs font-semibold text-[var(--c-text)]">
            Name this setup
            <span className="block py-1 font-normal text-[var(--c-text-muted)]">
              {labels[config.preset]} · {config.sector ?? 'All S&P 500'}{config.rules.length > 0 && ` · ${config.rules.length} added ${config.rules.length === 1 ? 'rule' : 'rules'}`}
            </span>
            <input value={name} onChange={event => setName(event.target.value)} required maxLength={60}
              className={input} placeholder="Example: Chip stocks rebounding" aria-label="Scan name" />
          </label>
          {data.isPro && monitorable && <label className="flex items-center gap-2 text-xs text-[var(--c-text-muted)]">
            <input type="checkbox" checked={alerts} onChange={event => setAlerts(event.target.checked)} />
            Show new matches on Home
          </label>}
          <button type="submit" disabled={busy || !name.trim()} className="k-scan-primary">Save to account</button>
        </form>}
        {data && (needsRules || !allowSave) && <p className="text-xs text-[var(--c-text-muted)]">
          {needsRules ? 'Add a filter or choose a preset before saving this setup.' : 'Fix the filter values before saving.'}
        </p>}
        {data?.isPro && syncUnavailable && <p className="text-xs text-[var(--c-text-muted)]">Custom scan sync isn’t enabled in this preview. You can save the setup on this device below.</p>}
        {data?.isPro && !monitorable && <p className="text-xs text-[var(--c-text-muted)]">You can save this setup, but earnings-exclusion scans can’t be monitored because the earnings window shifts every day.</p>}
        {data && !data.isPro && <p className="text-xs text-[var(--c-text-muted)]">
          Free includes one synced preset. <a href="/pricing" className="underline">Kairo Pro</a> adds up to 25 synced scans, custom rules, and optional Home monitoring.
          {atLimit && ' Delete the saved preset to save a different one.'}
        </p>}
        {data?.isPro && atLimit && <p className="text-xs text-[var(--c-text-muted)]">You’ve reached the 25-scan limit.</p>}
        {scans.length > 0 && <ul className="divide-y divide-[var(--c-border)]">
          {scans.map(scan => (
            <li key={scan.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <button type="button" disabled={scan.locked} className="block max-w-full text-left text-sm font-semibold text-[var(--c-text)] hover:underline disabled:opacity-50 break-words"
                  onClick={() => onActivate(scan)}>{scan.name}</button>
                <p className="text-[11px] text-[var(--c-text-muted)]">
                  {labels[scan.preset]} · {scan.sector ?? 'All S&P 500'}
                  {scan.locked ? ' · Pro' : ''}
                </p>
              </div>
              {!scan.locked && (scan.alerts_enabled || (data.isPro && scan.can_monitor !== false)) &&
                <button type="button" disabled={busy} className={secondary} aria-pressed={scan.alerts_enabled}
                  aria-label={`${scan.alerts_enabled ? 'Pause' : 'Enable'} Home monitoring for ${scan.name}`}
                  onClick={() => mutate('PATCH', { id: scan.id, alertsEnabled: !scan.alerts_enabled })}>
                  {scan.alerts_enabled ? 'Monitoring on' : 'Monitor'}
                </button>}
              <button type="button" disabled={busy} className={secondary} aria-label={`Delete ${scan.name}`}
                onClick={() => mutate('DELETE', { id: scan.id })}>Delete</button>
            </li>
          ))}
        </ul>}
        {data?.isPro && <p className="text-xs text-[var(--c-text-muted)]">Monitoring uses completed sessions. The first completed scan sets your baseline.</p>}
      </div>
    </section>
  )
}
