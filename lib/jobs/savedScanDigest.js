import { getSupabaseAdmin } from '../auth.js'
import { DEV_OVERRIDE_EMAILS } from '../entitlements.js'
import { SEMICONDUCTOR_TICKERS } from '../savedScanFilters.js'
import { collectScheduledScan } from '../../api/screener.js'
import sp500 from '../../src/data/sp500.json' with { type: 'json' }

const nyDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
const nyTime = new Intl.DateTimeFormat('en', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' })

export function scanMarketSession(now) {
  const session = nyDay.format(now)
  const weekday = new Date(`${session}T00:00:00Z`).getUTCDay()
  if (weekday === 0 || weekday === 6 || Number(nyTime.format(now)) < 16) return null
  const utcNoon = new Date(`${session}T12:00:00Z`)
  const offset = 12 - Number(nyTime.format(utcNoon))
  return { session, close: `${session}T${16 + offset}:00:00Z` }
}

export default async function handler(req, res, {
  admin = getSupabaseAdmin(), now = new Date(), scan = collectScheduledScan,
} = {}) {
  // The cron dispatcher validates CRON_SECRET. No user-facing route can run this.
  if (!admin) return res.status(500).json({ error: 'Scan service not configured.' })
  const market = scanMarketSession(now)
  if (!market) return res.json({ ok: true, skipped: 'before-close-or-weekend' })
  const overrides = [...DEV_OVERRIDE_EMAILS]
  const signal = AbortSignal.timeout(49_000) // leave time for marking failures inside the 60s cron
  const { data: claim, error: claimError } = await admin.rpc('claim_saved_scan_job_v2', {
    p_session: market.session, p_close: market.close, p_total: sp500.length, p_overrides: overrides,
  })
  if (claimError) return res.status(503).json({ error: 'Saved scan scheduler unavailable.' })
  const status = claim?.status
  if (status !== 'start' && status !== 'reuse') return res.json({ ok: true, skipped: status ?? 'no-snapshot' })

  if (status === 'start') {
    let rows
    try { rows = await scan(now, signal, { includeRules: !!claim.include_rules, session: market.session }) } catch { rows = null }
    const fresh = rows?.filter(row => row.candle_date === market.session) ?? []
    const enough = !signal.aborted && fresh.length >= Math.ceil(sp500.length * 0.8)
    const { error } = await admin.from('saved_scan_snapshots')
      .update(enough ? { status: 'done', results: fresh } : { status: 'failed' })
      .eq('session_date', market.session).eq('status', 'running')
    if (error) return res.status(503).json({ error: 'Could not record the scheduled scan.' })
    if (!enough) return res.json({ ok: true, skipped: 'no-fresh-complete-session', evaluated: fresh.length })
  }

  // The database rejects stale/low-coverage snapshots and creates at most one
  // digest per saved scan and session, atomically with previous-match state.
  const { data: created, error } = await admin.rpc('evaluate_saved_scan_digests_v2', {
    p_session: market.session, p_semis: SEMICONDUCTOR_TICKERS, p_overrides: overrides,
  })
  if (error) return res.status(503).json({ error: 'Saved scan digest evaluation failed.' })
  return res.json({ ok: true, digests: created, session: market.session })
}
