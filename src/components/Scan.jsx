import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import EmptyState from './EmptyState'
import ErrorCard from './ErrorCard'
import { supabase } from '../lib/supabase'
import { matchesScanPreset } from '../../lib/scanSignals.js'
import sp500 from '../data/sp500.json' with { type: 'json' }

const SECTORS = [...new Set(sp500.map(s => s.sector))].sort()
const TICK_INTERVAL_MS = 800
const PRESETS = [
  { id: 'oversold', name: 'Oversold', description: 'Latest completed daily RSI (14) is 30 or lower.' },
  { id: 'rebounding', name: 'Oversold + Rebounding', description: 'Previous daily RSI (14) was 30 or lower. Both RSI and closing price rose in the latest completed session.' },
]
const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

async function scanRequest(type, body, signal) {
  const response = await fetch(`/api/screener?type=${type}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`)
  return payload
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

const rsiColor = v => v <= 20 ? '#22B585' : '#27c490'

function StockCard({ stock, onSelect, rebounding }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(stock.ticker)}
      className="text-left bg-[var(--c-input-bg)] border border-[var(--c-input-border)] rounded-xl p-4 flex flex-col gap-3 cursor-pointer hover:border-[var(--c-border-strong)] hover:bg-[var(--c-hover-bg)] transition-all duration-150 animate-enter"
    >
      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-sm font-bold text-[var(--c-text)] shrink-0">{stock.ticker}</span>
          <span className="text-xs text-[var(--c-text-faint)] truncate min-w-0">{stock.name}</span>
        </div>
        <span className="text-[9px] font-bold text-[var(--c-text-faint)] uppercase tracking-widest truncate self-start max-w-full">
          {stock.sector}
        </span>
      </div>
      <div className="flex items-end justify-between pt-1 border-t border-[var(--c-border)]">
        <span className="text-2xl font-black tabular-nums text-[var(--c-text)] leading-none">
          ${stock.price?.toFixed(2) ?? '—'}
        </span>
        <div className="text-right">
          <p className="text-[9px] text-[var(--c-text-faint)] uppercase tracking-widest mb-0.5">RSI (14)</p>
          <span className="block text-lg font-bold tabular-nums leading-none" style={{ color: rsiColor(stock.rsi) }}>
            {stock.rsi}
          </span>
        </div>
      </div>
      {rebounding ? (
        <span className="text-[11px] leading-relaxed text-[var(--c-text-muted)]">
          RSI {stock.previous_rsi} → {stock.rsi} · close ${stock.previous_price.toFixed(2)} → ${stock.price.toFixed(2)}
        </span>
      ) : null}
      {stock.candle_date ? (
        <span className="text-[10px] text-[var(--c-text-faint)]">Session closed {dayFmt.format(new Date(stock.candle_date))}</span>
      ) : null}
    </button>
  )
}

function SkeletonCard() {
  return (
    <div className="bg-[var(--c-input-bg)] border border-[var(--c-input-border)] rounded-xl p-4 flex flex-col gap-3">
      <div className="flex justify-between">
        <div className="h-3 w-20 rounded-full shimmer" />
        <div className="h-3 w-14 rounded-full shimmer" />
      </div>
      <div className="h-7 w-24 rounded-full shimmer" />
    </div>
  )
}

export default function Scan({ open, onClose, onAnalyze }) {
  const [status, setStatus] = useState('loading')
  const [results, setResults] = useState([])
  const [lastScannedAt, setLastScannedAt] = useState(null)
  const [meta, setMeta] = useState({ total: 0, processed: 0, failedCount: 0 })
  const [sector, setSector] = useState(null)
  const [preset, setPreset] = useState('oversold')
  const [error, setError] = useState(null)
  const [mounted, setMounted] = useState(false)
  const operationRef = useRef(null)

  const loadJob = useCallback(async (signal, jobId) => {
    let query = supabase.from('scan_jobs').select('*')
    if (jobId) query = query.eq('id', jobId)
    else query = query.eq('scan_date', today()).order('started_at', { ascending: false }).limit(1)
    const { data: job, error: dbError } = await query.abortSignal(signal).maybeSingle()
    if (dbError) throw new Error(dbError.message)
    if (signal.aborted) return null
    setLastScannedAt(job?.completed_at ?? null)
    setMeta({ total: job?.total ?? 0, processed: job?.processed ?? 0, failedCount: job?.failed_count ?? 0 })
    return job
  }, [])

  const loadResults = useCallback(async (job, signal) => {
    // Read all symbols from this same snapshot. Both filters are local, so
    // toggling presets does not submit another job or cost another Yahoo fetch.
    // '*' keeps old databases readable before the optional columns are added.
    const { data: rows, error: dbError } = await supabase.from('scan_results').select('*')
      .eq('scan_date', job.scan_date).eq('job_id', job.id).order('rsi', { ascending: true }).abortSignal(signal)
    if (dbError) throw new Error(dbError.message)
    if (!signal.aborted) setResults((rows ?? []).map(row => ({ ...row, name: row.company_name })))
  }, [])

  const pollUntilDone = useCallback(async (jobId, signal) => {
    while (!signal.aborted) {
      const tick = await scanRequest('scan-tick', { jobId }, signal)
      if (signal.aborted) return
      setMeta({ total: tick.total, processed: tick.processed, failedCount: tick.failedCount })
      if (tick.status === 'done') return
      await new Promise(resolve => setTimeout(resolve, TICK_INTERVAL_MS))
    }
  }, [])

  const showJob = useCallback(async (job, signal) => {
    if (signal.aborted) return
    if (!job || job.status === 'failed') { setStatus('idle'); return }
    if (job.status === 'running') {
      setStatus('running')
      await pollUntilDone(job.id, signal)
      if (signal.aborted) return
      await loadJob(signal, job.id)
    }
    if (signal.aborted) return
    await loadResults(job, signal)
    if (!signal.aborted) setStatus('done')
  }, [loadJob, loadResults, pollUntilDone])

  const runScan = async (force = false) => {
    operationRef.current?.abort()
    const controller = new AbortController()
    operationRef.current = controller
    const { signal } = controller
    setStatus('running')
    setError(null)
    setResults([])
    setMeta({ total: 0, processed: 0, failedCount: 0 })
    try {
      const started = await scanRequest('scan-start', { force }, signal)
      const job = await loadJob(signal, started.jobId)
      await showJob(job, signal)
    } catch (err) {
      if (!signal.aborted) { setError(err.message); setStatus('error') }
    }
  }

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => setMounted(true))
    const controller = new AbortController()
    operationRef.current = controller
    const { signal } = controller
    loadJob(signal)
      .then(job => showJob(job, signal))
      .catch(err => { if (!signal.aborted) { setError(err.message); setStatus('error') } })
    return () => {
      cancelAnimationFrame(frame)
      controller.abort()
      operationRef.current?.abort()
      setMounted(false)
      setStatus('loading')
      setError(null)
      setResults([])
    }
  }, [open, loadJob, showJob])

  const filtered = useMemo(
    () => results.filter(row => (!sector || row.sector === sector) && matchesScanPreset(row, preset)),
    [results, sector, preset]
  )
  const rebounding = preset === 'rebounding'
  const hasReboundSnapshot = results.some(row => Boolean(row.candle_date))
  const coverage = results.filter(row => Number.isFinite(row.previous_rsi) && Number.isFinite(row.previous_price)).length
  const missingColumns = results.length > 0 && !Object.hasOwn(results[0], 'candle_date')

  if (!open) return null

  const hasScannedToday = Boolean(lastScannedAt) || status === 'done'
  const pct = meta.total > 0 ? Math.min(100, Math.round(((meta.processed + meta.failedCount) / meta.total) * 100)) : 0

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className={`flex-1 bg-black/70 backdrop-blur-sm transition-opacity duration-200 ease-out ${mounted ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <div
        role="dialog" aria-modal="true" aria-label="S&P 500 RSI Scan"
        className={`w-full max-w-xl h-full bg-[var(--c-card)] border-l border-[var(--c-border-strong)] shadow-[-16px_0_48px_-8px_rgba(0,0,0,0.6)] flex flex-col overflow-hidden transition-transform duration-200 ease-out ${mounted ? 'translate-x-0' : 'translate-x-full'}`}
      >

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--c-border)] shrink-0">
          <div>
            <span className="text-[11px] font-semibold text-[var(--c-text-faint)] uppercase tracking-[0.12em]">S&P 500 RSI Scan</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => runScan(hasScannedToday)}
              disabled={status === 'running' || status === 'loading'}
              className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-[#22B585] text-white hover:bg-[#27c490] active:scale-[0.97] transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-default"
            >
              {status === 'running' ? 'Scanning…' : hasScannedToday ? 'Force Refresh' : 'Scan Now'}
            </button>
            <button onClick={onClose} aria-label="Close scanner" className="text-[var(--c-text-faint)] hover:text-[var(--c-text)] transition-colors p-1">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M12 4L4 12M4 4l8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
            </button>
          </div>
        </div>

        <div className="px-6 py-3 flex flex-col gap-2 border-b border-[var(--c-border)] shrink-0">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Scan preset">
            {PRESETS.map(option => (
              <button key={option.id} type="button" aria-pressed={preset === option.id}
                onClick={() => setPreset(option.id)}
                className={`text-[11px] font-semibold px-3 py-1.5 rounded-lg border transition-colors ${preset === option.id
                  ? 'bg-[#22B585] text-white border-[#22B585]'
                  : 'bg-[var(--c-input-bg)] text-[var(--c-text-faint)] border-[var(--c-border)] hover:text-[var(--c-text)]'}`}>
                {option.name}
              </button>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--c-text-faint)]">
            {PRESETS.find(option => option.id === preset).description}
          </p>
        </div>

        {/* Sector filter */}
        <div className="px-6 py-4 flex flex-col gap-2 border-b border-[var(--c-border)] shrink-0">
          <p className="text-[9px] font-bold text-[var(--c-text-faint)] uppercase tracking-widest">Sector</p>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setSector(null)} aria-pressed={sector === null}
              className={`text-[11px] font-semibold px-3 py-1.5 rounded-lg border transition-all duration-150 cursor-pointer ${
                sector === null
                  ? 'bg-[#22B585] text-white border-[#22B585]'
                  : 'bg-[var(--c-input-bg)] text-[var(--c-text-faint)] border-[var(--c-border)] hover:border-[var(--c-border-strong)] hover:text-[var(--c-text)]'
              }`}
            >
              All
            </button>
            {SECTORS.map(s => (
              <button
                key={s}
                onClick={() => setSector(s)} aria-pressed={sector === s}
                className={`text-[11px] font-semibold px-3 py-1.5 rounded-lg border transition-all duration-150 cursor-pointer ${
                  sector === s
                    ? 'bg-[#22B585] text-white border-[#22B585]'
                    : 'bg-[var(--c-input-bg)] text-[var(--c-text-faint)] border-[var(--c-border)] hover:border-[var(--c-border-strong)] hover:text-[var(--c-text)]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <div aria-live="polite" className="flex items-center justify-between mb-3 min-h-[18px]">
            {status === 'running' ? (
              <div className="flex items-center gap-1.5">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#22B585] animate-pulse" />
                <p className="text-[10px] text-[var(--c-text-faint)]">{meta.total > 0 ? `Scanning ${meta.processed + meta.failedCount} / ${meta.total} (${pct}%)…` : 'Starting scan…'}</p>
              </div>
            ) : status === 'done' ? (
              <p className="text-[10px] text-[var(--c-text-faint)]">
                {rebounding && !coverage ? 'Rebounds not evaluated' : `${filtered.length} ${rebounding ? 'rebounding' : 'oversold'}`}
                {lastScannedAt && ` · scanned ${new Date(lastScannedAt).toLocaleTimeString()}`}
                {meta.failedCount > 0 && ` · ${meta.failedCount} unavailable`}
                {rebounding && coverage > 0 && coverage < results.length && ` · ${results.length - coverage} lacked a comparison`}
              </p>
            ) : status === 'error' || status === 'loading' ? null : (
              <p className="text-[10px] text-[var(--c-text-faint)]">Same S&amp;P 500 scan powers both presets.</p>
            )}
          </div>

          {status === 'error' ? (
            <ErrorCard message={error} onRetry={() => runScan(hasScannedToday)} />
          ) : (status === 'running' || status === 'loading') ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[1,2,3,4].map(i => <SkeletonCard key={i} />)}
            </div>
          ) : status === 'idle' ? (
            <EmptyState
              icon={
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M1.5 3.5h13M4 8h8M6.5 12.5h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              }
              title="No scan yet today"
              body="Run the S&P 500 scan to populate both presets."
              action={{ label: 'Scan Now', onClick: () => runScan(false) }}
            />
          ) : results.length === 0 ? (
            <EmptyState title="No completed-session data" body="This scan returned no usable candles. Refresh to try again."
              action={{ label: 'Refresh scan', onClick: () => runScan(true) }} />
          ) : rebounding && !coverage ? (
            <EmptyState
              title="Rebound data unavailable"
              body={missingColumns ? 'This scan has no session comparisons. Oversold is still available.'
                : hasReboundSnapshot ? 'This scan had no usable pair of completed sessions.'
                  : 'This snapshot was made before session comparisons were saved. Refresh to evaluate rebounds.'}
              action={missingColumns ? { label: 'Show Oversold', onClick: () => setPreset('oversold') }
                : { label: 'Refresh scan', onClick: () => runScan(true) }}
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              title={rebounding ? 'No rebound matches' : 'No oversold matches'}
              body={`No ${sector ?? 'S&P 500'} stocks in this scan matched the selected preset.`}
              action={sector ? { label: 'Clear sector filter', onClick: () => setSector(null) } : undefined}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filtered.map(stock => (
                <StockCard key={stock.ticker} stock={stock} rebounding={rebounding} onSelect={sym => { onClose(); onAnalyze(sym) }} />
              ))}
            </div>
          )}
        </div>

        {/* Disclaimer */}
        <div className="px-6 py-3 border-t border-[var(--c-border)] shrink-0">
          <p className="text-[10px] text-[var(--c-text-faint)] leading-relaxed">
            Technical signals are for research only, not recommendations to buy or sell.
          </p>
        </div>
      </div>
    </div>
  )
}
