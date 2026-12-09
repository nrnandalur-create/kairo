import { getSupabaseAdmin, requireUser } from './auth.js'
import { getEntitlement } from './entitlements.js'
import { SCAN_FILTERS, SCAN_PRESETS, SEMICONDUCTOR_TICKERS } from './savedScanFilters.js'
import { MAX_RULES, parseRule, evaluateScannerRow } from './scannerRules.js'
import stocks from '../src/data/sp500.json' with { type: 'json' }

const LEGACY_FIELDS = 'id,name,preset,sector,alerts_enabled,alerts_enabled_at,last_session'
const VISIBLE_FIELDS = LEGACY_FIELDS + ',rules,earnings_only'
const missingColumns = error => ['42703', 'PGRST204'].includes(error?.code) && /(?:rules|earnings_only)/.test(error.message ?? '')
const missingFunction = (error, name) => ['42883', 'PGRST202'].includes(error?.code) && (error.message ?? '').includes(name)
const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const SESSION = /^\d{4}-\d{2}-\d{2}$/
const byTicker = new Map(stocks.map(stock => [stock.ticker, stock]))
const semis = new Set(SEMICONDUCTOR_TICKERS)
export const MAX_PRO_SAVED_SCANS = 25

const asScan = (scan, locked = false) => ({
  id: scan.id, name: scan.name, preset: scan.preset, sector: scan.sector, rules: scan.rules ?? [],
  earnings_only: !!scan.earnings_only, alerts_enabled: scan.alerts_enabled, last_session: scan.last_session ?? null,
  can_monitor: !scan.earnings_only, locked,
})

function notFound(res) {
  return res.status(404).json({ error: 'That archived scan match is no longer available.' })
}

async function exactDigest(req, res, admin, userId, isPro, unavailable) {
  const { scanId, session } = req.query
  if (typeof scanId !== 'string' || !ID.test(scanId) || typeof session !== 'string' || !SESSION.test(session)) {
    return res.status(400).json({ error: 'Invalid saved scan or market session.' })
  }
  const date = new Date(session + 'T00:00:00Z')
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== session) return res.status(400).json({ error: 'Invalid market session.' })
  if (!isPro) return notFound(res)
  const fetchScan = fields => admin.from('saved_scans').select(fields).eq('user_id', userId).eq('id', scanId)
    .eq('alerts_enabled', true).maybeSingle()
  let scanResult = await fetchScan(VISIBLE_FIELDS)
  if (missingColumns(scanResult.error)) scanResult = await fetchScan(LEGACY_FIELDS)
  if (scanResult.error) return unavailable()
  if (!scanResult.data?.alerts_enabled_at || scanResult.data.earnings_only) return notFound(res)

  const digest = await admin.from('saved_scan_digests').select('session_date,tickers')
    .eq('user_id', userId).eq('scan_id', scanId).eq('session_date', session)
    .gte('created_at', scanResult.data.alerts_enabled_at).maybeSingle()
  if (digest.error) return unavailable()
  if (!digest.data) return notFound(res)

  const archive = await admin.from('saved_scan_snapshots').select('total,results')
    .eq('session_date', session).eq('status', 'done').maybeSingle()
  if (archive.error) return unavailable()
  if (!archive.data?.results?.length) return notFound(res)
  const scan = asScan(scanResult.data)
  const observed = archive.data.results.filter(row => row.candle_date === session)
  const rows = observed.filter(row =>
    (!scan.sector || (scan.sector === 'Semiconductors' ? semis.has(row.ticker) : row.sector === scan.sector))
    && evaluateScannerRow(row, { setup: scan.preset, rules: scan.rules, earningsOnly: false }).match)
    .map(row => ({ name: byTicker.get(row.ticker)?.name ?? row.ticker,
      subIndustry: byTicker.get(row.ticker)?.subIndustry ?? null, ...row }))
  const matched = new Set(rows.map(r => r.ticker))
  if (!digest.data.tickers.every(ticker => matched.has(ticker))) return notFound(res)
  return res.json({
    scan, session_date: session, tickers: digest.data.tickers, rows,
    processed: observed.length, total: archive.data.total, failedCount: Math.max(0, archive.data.total - observed.length),
  })
}

export async function handleSavedScans(req, res, admin = getSupabaseAdmin()) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) return res.status(405).end()
  const user = await requireUser(req, res, admin)
  if (!user) return
  const { isPro } = await getEntitlement(user, admin)
  const scanLimit = isPro ? MAX_PRO_SAVED_SCANS : 1
  const unavailable = () => res.status(503).json({ error: 'Saved scans are temporarily unavailable.' })

  if (req.method === 'GET') {
    if (req.query?.scanId != null || req.query?.session != null) return exactDigest(req, res, admin, user.id, isPro, unavailable)
    const fetchScans = fields => admin.from('saved_scans').select(fields).eq('user_id', user.id)
      .order('created_at').order('id').limit(MAX_PRO_SAVED_SCANS)
    let result = await fetchScans(VISIBLE_FIELDS)
    const customSyncReady = !missingColumns(result.error)
    if (!customSyncReady) result = await fetchScans(LEGACY_FIELDS)
    if (result.error) return unavailable()
    const freeScan = (result.data ?? []).find(scan => scan.preset !== 'custom' && !scan.rules?.length && !scan.earnings_only)
    const scans = (result.data ?? []).map(scan => asScan(scan, !isPro && scan.id !== freeScan?.id))
    let digest = []
    const enabled = new Map((result.data ?? []).filter(scan => scan.alerts_enabled && scan.alerts_enabled_at && !scan.earnings_only)
      .map(scan => [scan.id, scan]))
    if (isPro && enabled.size) {
      let history = await admin.rpc('latest_saved_scan_digests', { p_user: user.id })
      if (missingFunction(history.error, 'latest_saved_scan_digests')) {
        // Preview can use the older schema without modifying production.
        history = await admin.from('saved_scan_digests').select('scan_id,session_date,tickers,created_at')
          .eq('user_id', user.id).in('scan_id', [...enabled.keys()])
          .order('session_date', { ascending: false }).order('scan_id').limit(125)
      }
      if (history.error) return unavailable()
      const seen = new Set()
      digest = (history.data ?? []).filter(row => {
        const scan = enabled.get(row.scan_id)
        if (!scan || seen.has(row.scan_id)) return false
        if (row.created_at && Date.parse(row.created_at) < Date.parse(scan.alerts_enabled_at)) return false
        seen.add(row.scan_id)
        return true
      }).map(({ scan_id, session_date, tickers }) => ({ scan_id, session_date, tickers, name: enabled.get(scan_id).name }))
    }
    return res.json({ scans, isPro, scanLimit, digest, customSyncReady })
  }

  const body = req.body ?? {}
  if (req.method === 'POST') {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const sector = body.sector ?? null
    const rawRules = body.rules ?? []
    const earningsOnly = body.earningsOnly ?? false
    if (!name || Array.from(name).length > 60 || /[\p{Cc}]/u.test(name)
      || (body.preset !== 'custom' && !Object.hasOwn(SCAN_PRESETS, body.preset))
      || (sector !== null && !SCAN_FILTERS.includes(sector)) || typeof body.alertsEnabled !== 'boolean'
      || !Array.isArray(rawRules) || rawRules.length > MAX_RULES || typeof earningsOnly !== 'boolean') {
      return res.status(400).json({ error: 'Enter a scan name, valid setup and rules.' })
    }
    const rules = rawRules.map(parseRule)
    if (rules.some(rule => !rule) || (body.preset === 'custom' && !rules.length && !sector && !earningsOnly)) {
      return res.status(400).json({ error: 'Add a sector, earnings exclusion, or valid numeric rule to your custom scan.' })
    }
    if (!isPro && (body.alertsEnabled || rules.length || earningsOnly || body.preset === 'custom')) {
      return res.status(403).json({ error: 'Custom scans and new-match alerts are available with Kairo Pro.' })
    }
    if (body.alertsEnabled && earningsOnly) return res.status(400).json({ error: 'Earnings exclusions can be saved, but not monitored.' })
    const args = { p_user: user.id, p_name: name, p_preset: body.preset, p_sector: sector,
      p_alerts: body.alertsEnabled, p_is_pro: isPro }
    let created = await admin.rpc('create_saved_scan_v2', { ...args, p_rules: rules, p_earnings_only: earningsOnly })
    if (missingFunction(created.error, 'create_saved_scan_v2')) {
      if (rules.length || earningsOnly || body.preset === 'custom')
        return res.status(503).json({ error: 'Custom scan sync isn’t enabled in this deployment yet. You can still save it on this device.' })
      created = await admin.rpc('create_saved_scan', args)
    }
    if (created.error) return unavailable()
    if (!created.data) return res.status(409).json({ error: isPro ? 'You’ve reached the saved scan limit.' : 'Free includes one saved preset. Delete a saved scan before adding another.' })
    return res.status(201).json({ id: created.data })
  }

  if (typeof body.id !== 'string' || !ID.test(body.id)) return res.status(400).json({ error: 'Invalid saved scan ID.' })
  if (req.method === 'DELETE') {
    const { data, error } = await admin.from('saved_scans').delete().eq('user_id', user.id).eq('id', body.id)
      .select('id').maybeSingle()
    if (error) return unavailable()
    if (!data) return res.status(404).json({ error: 'Saved scan not found.' })
    return res.json({ ok: true })
  }

  if (typeof body.alertsEnabled !== 'boolean') return res.status(400).json({ error: 'Invalid alert setting.' })
  if (body.alertsEnabled && !isPro) return res.status(403).json({ error: 'New-match alerts are available with Kairo Pro.' })
  if (body.alertsEnabled) {
    const getScan = fields => admin.from('saved_scans').select(fields).eq('user_id', user.id).eq('id', body.id).maybeSingle()
    let scan = await getScan('earnings_only')
    if (missingColumns(scan.error)) scan = await getScan('id')
    if (scan.error) return unavailable()
    if (!scan.data) return res.status(404).json({ error: 'Saved scan not found.' })
    if (scan.data.earnings_only) return res.status(400).json({ error: 'Earnings exclusions can be saved, but not monitored.' })
  }
  const { error } = await admin.from('saved_scans').update({
    alerts_enabled: body.alertsEnabled,
    alerts_enabled_at: body.alertsEnabled ? new Date().toISOString() : null,
    last_session: null, compared_tickers: [], matched_tickers: [],
  }).eq('user_id', user.id).eq('id', body.id).neq('alerts_enabled', body.alertsEnabled)
  if (error) return unavailable()
  return res.json({ ok: true })
}
