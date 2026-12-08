// Consolidated public read-only insights endpoint. Routes by ?kind=:
//   - ?kind=setups         → today's Setup Feed (was /api/setups)
//   - ?kind=track-record   → audited Kairo verdict aggregates (was /api/track-record)
//   - ?kind=earnings-reactions → recent reports and same-session SPY benchmark
//   - ?kind=morning-brief  → on-demand personalized Morning Brief for the
//                            signed-in caller. Returns today's persisted
//                            brief if one exists, else composes now, persists,
//                            and returns it.
//
// setups + track-record are public; morning-brief requires a Supabase JWT.

import { createClient } from '@supabase/supabase-js'
import { composeBrief, gatherBriefInputs, persistBrief } from '../lib/briefs/composer.js'
import { requireUser } from '../lib/auth.js'
import { loadEarningsReactions, MAX_REACTION_SYMBOLS } from '../lib/earningsReactions.js'
import { validateSymbolList } from '../lib/validate.js'
import { rateLimit } from '../lib/rateLimit.js'
import { buildTrackRecord, fetchSpyCloses, spyDateRange } from '../lib/trackRecord.js'

const SUPABASE_URL     = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
const SUPABASE_SVC_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

// ── Setup Feed ────────────────────────────────────────────────────────────
async function handleSetups(req, res, supabase) {
  // Most recent setup date in the table (any one row tells us).
  const { data: latest } = await supabase
    .from('setups')
    .select('date')
    .order('date', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!latest) return res.json({ date: null, setups: [] })

  const { data: setups, error } = await supabase
    .from('setups')
    .select('ticker, kind, thesis, score, change_pct, price')
    .eq('date', latest.date)
    .order('score', { ascending: false })
  if (error) return res.status(500).json({ error: error.message })

  res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=3600')
  res.json({ date: latest.date, setups: setups ?? [] })
}

// ── Track Record ──────────────────────────────────────────────────────────
const TRACK_COLUMNS = 'verdict, confidence, price, viewed_at, price_at_5d, price_at_30d, price_at_90d'
const DATE_COLUMNS = 'market_date_at_5d, market_date_at_30d, market_date_at_90d'

async function trackRows(supabase, columns) {
  const rows = []
  // PostgREST caps each response; page deterministically instead of requesting
  // .limit(5000) and silently receiving only the first server-capped page.
  for (let offset = 0; offset < 5000; offset += 1000) {
    const { data, error } = await supabase
      .from('verdict_history')
      .select(columns)
      .order('viewed_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + 999)
    if (error) return { error }
    rows.push(...(data ?? []))
    if (data?.length !== 1000) break
  }
  return { data: rows }
}

async function handleTrackRecord(req, res, supabase) {
  let { data, error } = await trackRows(supabase, TRACK_COLUMNS + ', ' + DATE_COLUMNS)
  // Preview/app remains functional before the additive migration is applied.
  if (error?.code === '42703' || error?.code === 'PGRST204') {
    ({ data, error } = await trackRows(supabase, TRACK_COLUMNS))
  }
  if (error) return res.status(500).json({ error: 'Could not load the track record' })

  const range = spyDateRange(data)
  let spyCloses, spyUnavailable = false
  if (range) {
    try {
      spyCloses = await fetchSpyCloses(range)
      spyUnavailable = !spyCloses.size
    } catch {
      // A benchmark outage never hides the stock record or becomes a 0% return.
      spyUnavailable = true
    }
  }

  res.setHeader('Cache-Control', spyUnavailable ? 's-maxage=60, stale-while-revalidate=300' : 's-maxage=3600, stale-while-revalidate=86400')
  return res.json({ ...buildTrackRecord(data, spyCloses), spyUnavailable })
}

// ── Morning Brief (on-demand, per user) ───────────────────────────────────
// Returns today's persisted brief for the caller if one already exists (the
// cron may have run at 08:30 ET). Otherwise composes a new one via the
// shared composer + persists it, so the client renders the SAME brief the
// email delivery would have produced.
//
// Free tier: this endpoint ALWAYS returns the full brief. Free-tier gating
// (top-section-only + upgrade CTA) is enforced client-side so paywall logic
// stays in one place (useSubscription + UpgradeOverlay), not sprinkled
// across API handlers.
async function handleMorningBrief(req, res, supabase) {
  // Auth — shared Supabase-JWT guard (same trust boundary as every other
  // authenticated route). Anonymous callers get a 401 and no brief is composed.
  const user = await requireUser(req, res)
  if (!user) return
  const userId = user.id

  const today = new Date().toISOString().slice(0, 10)

  // Serve cached row if already persisted for today. Prevents duplicate
  // Groq calls when the user reloads the app or opens it in multiple tabs.
  const { data: existing } = await supabase
    .from('daily_briefs')
    .select('id, kind, date, content_md, watchlist_change_pct, spy_change_pct, created_at')
    .eq('user_id', userId)
    .eq('kind', 'open')
    .eq('date', today)
    .maybeSingle()
  if (existing) {
    res.setHeader('Cache-Control', 'private, max-age=60')
    return res.json({ brief: existing, source: 'persisted' })
  }

  // Compose on-demand.
  const inputs = await gatherBriefInputs(supabase, userId)
  const md = await composeBrief(inputs)
  const { row, error } = await persistBrief(supabase, {
    userId,
    kind: 'open',
    date: today,
    contentMd: md,
    watchlistQuotes: inputs.watchlistQuotes,
    marketContext:   inputs.marketContext,
  })
  if (error) return res.status(500).json({ error: error.message })

  res.setHeader('Cache-Control', 'private, max-age=60')
  return res.json({ brief: row, source: 'generated' })
}

async function handleEarningsReactions(req, res) {
  if (req.method !== 'GET') return res.status(405).end()
  if (!rateLimit(req, res)) return
  const symbols = validateSymbolList(req.query.symbols, MAX_REACTION_SYMBOLS)
  if (!symbols) return res.status(400).json({ error: 'Invalid watchlist symbols' })
  if (!process.env.FINNHUB_API_KEY) return res.status(503).json({ error: 'Earnings feed unavailable' })
  try {
    const result = await loadEarningsReactions([...new Set(symbols)], process.env.FINNHUB_API_KEY)
    res.setHeader('Cache-Control', 'private, max-age=120')
    return res.json(result)
  } catch {
    return res.status(502).json({ error: 'Earnings feed unavailable' })
  }
}

// ── Dispatcher ────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  if (req.query?.kind === 'earnings-reactions') return handleEarningsReactions(req, res)
  if (!SUPABASE_URL || !SUPABASE_SVC_KEY) return res.status(500).json({ error: 'Service not configured' })
  const supabase = createClient(SUPABASE_URL, SUPABASE_SVC_KEY)

  const kind = req.query?.kind
  if (kind === 'setups')         return handleSetups(req, res, supabase)
  if (kind === 'track-record')   return handleTrackRecord(req, res, supabase)
  if (kind === 'morning-brief')  return handleMorningBrief(req, res, supabase)
  return res.status(400).json({ error: 'Unknown kind; expected `setups`, `track-record`, `morning-brief`, or `earnings-reactions`' })
}

// Groq compose can take up to 10-12s on cold-start.
export const config = { maxDuration: 30 }
