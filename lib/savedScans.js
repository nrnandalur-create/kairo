import { getSupabaseAdmin, requireUser } from './auth.js'
import { getEntitlement } from './entitlements.js'
import { SCAN_FILTERS, SCAN_PRESETS } from './savedScanFilters.js'

const VISIBLE_FIELDS = 'id,name,preset,sector,alerts_enabled,alerts_enabled_at'
const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export const MAX_PRO_SAVED_SCANS = 25

export async function handleSavedScans(req, res, admin = getSupabaseAdmin()) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) return res.status(405).end()
  const user = await requireUser(req, res, admin)
  if (!user) return
  const { isPro } = await getEntitlement(user, admin)
  const scanLimit = isPro ? MAX_PRO_SAVED_SCANS : 1
  const unavailable = () => res.status(503).json({ error: 'Saved scans are temporarily unavailable.' })

  if (req.method === 'GET') {
    const result = await admin.from('saved_scans').select(VISIBLE_FIELDS).eq('user_id', user.id)
      .order('created_at').order('id').limit(MAX_PRO_SAVED_SCANS)
    if (result.error) return unavailable()
    const enabled = new Map((result.data ?? []).filter(scan => scan.alerts_enabled && scan.alerts_enabled_at)
      .map(scan => [scan.id, Date.parse(scan.alerts_enabled_at)]))
    const scans = (result.data ?? []).map(({ id, name, preset, sector, alerts_enabled }, i) =>
      ({ id, name, preset, sector, alerts_enabled, locked: i >= scanLimit }))
    let digest = []
    if (isPro && enabled.size) {
      const history = await admin.from('saved_scan_digests').select('scan_id,session_date,tickers,created_at')
        .eq('user_id', user.id).in('scan_id', [...enabled.keys()])
        .gte('created_at', new Date(Math.min(...enabled.values())).toISOString())
        .order('session_date', { ascending: false }).order('scan_id').limit(125)
      if (history.error) return unavailable()
      const active = (history.data ?? []).filter(row => Date.parse(row.created_at) >= enabled.get(row.scan_id))
      const latest = active[0]?.session_date
      digest = active.filter(row => row.session_date === latest)
        .map(({ scan_id, session_date, tickers }) =>
          ({ scan_id, session_date, tickers, name: scans.find(scan => scan.id === scan_id)?.name }))
    }
    return res.json({ scans, isPro, scanLimit, digest })
  }

  const body = req.body ?? {}
  if (req.method === 'POST') {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const sector = body.sector ?? null
    if (!name || Array.from(name).length > 60 || /[\p{Cc}]/u.test(name) || !Object.hasOwn(SCAN_PRESETS, body.preset)
        || (sector !== null && !SCAN_FILTERS.includes(sector)) || typeof body.alertsEnabled !== 'boolean') {
      return res.status(400).json({ error: 'Enter a scan name and a valid preset and sector.' })
    }
    if (body.alertsEnabled && !isPro) return res.status(403).json({ error: 'New-match alerts are available with Kairo Pro.' })
    const { data: id, error } = await admin.rpc('create_saved_scan', {
      p_user: user.id, p_name: name, p_preset: body.preset, p_sector: sector,
      p_alerts: body.alertsEnabled, p_is_pro: isPro,
    })
    if (error) return unavailable()
    if (!id) return res.status(409).json({ error: isPro ? 'You’ve reached the saved scan limit.' : 'Free includes one saved scan. Delete it before saving another.' })
    return res.status(201).json({ id })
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
  const { error } = await admin.from('saved_scans').update({
    alerts_enabled: body.alertsEnabled,
    alerts_enabled_at: body.alertsEnabled ? new Date().toISOString() : null,
    last_session: null, compared_tickers: [], matched_tickers: [],
  }).eq('user_id', user.id).eq('id', body.id).neq('alerts_enabled', body.alertsEnabled)
  if (error) return unavailable()
  return res.json({ ok: true })
}
