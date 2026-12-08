// Vercel Cron — backfills forward-return outcomes on verdict_history.
// Runs daily after the close. For every verdict_history row that's old
// enough (5d/30d/90d) and has a null forward-price column, fetches the
// quote and stamps it.
//
// Dispatch externally after the US market close; see docs/track-record.md.

import { createClient } from '@supabase/supabase-js'
import { HORIZONS, marketDate } from '../trackRecord.js'

const SUPABASE_URL     = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
const SUPABASE_SVC_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const FINNHUB_API_KEY  = process.env.FINNHUB_API_KEY

async function fetchQuote(symbol) {
  if (!FINNHUB_API_KEY) return null
  try {
    const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${FINNHUB_API_KEY}`, { signal: AbortSignal.timeout(4500) })
    if (!r.ok) return null
    const d = await r.json()
    const price = d.c
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null
    const quotedAt = typeof d.t === 'number' && d.t > 0 ? d.t * 1000 : null
    return { price, quotedAt }
  } catch { return null }
}

export default async function handler(req, res) {
  // Authorization is enforced centrally in api/cron.js (Bearer CRON_SECRET).

  if (!SUPABASE_URL || !SUPABASE_SVC_KEY) return res.status(500).json({ error: 'Service not configured' })
  const supabase = createClient(SUPABASE_URL, SUPABASE_SVC_KEY)

  let evaluated = 0
  let dateColumnsAvailable = true
  const tickerCache = new Map() // dedupe failed as well as successful lookups within this run

  for (const horizon of HORIZONS) {
    const now = Date.now()
    const minDate = new Date(now - horizon.daysMax * 86_400_000).toISOString()
    const maxDate = new Date(now - horizon.daysMin * 86_400_000).toISOString()

    const { data: pending, error: selectError } = await supabase
      .from('verdict_history')
      .select('id, ticker')
      .is(horizon.price, null)
      .gte('viewed_at', minDate)
      .lte('viewed_at', maxDate)
      .limit(500)

    if (selectError) return res.status(500).json({ error: 'Could not load pending verdicts' })
    if (!pending?.length) continue

    for (const row of pending) {
      if (!tickerCache.has(row.ticker)) tickerCache.set(row.ticker, await fetchQuote(row.ticker))
      const quote = tickerCache.get(row.ticker)
      if (!quote) continue
      const quoteDay = marketDate(quote.quotedAt)
      const stamp = new Date().toISOString()
      // Do not write a previous session's close under today's horizon, e.g.
      // when the job runs on a holiday or the provider returns a stale quote.
      if (!quoteDay || quoteDay !== marketDate(stamp)) continue
      const oldUpdate = { [horizon.price]: quote.price, evaluated_at: stamp }
      const write = patch => supabase
        .from('verdict_history')
        .update(patch)
        .eq('id', row.id)
        .is(horizon.price, null) // don't replace a concurrent observation
      let { error } = await write(dateColumnsAvailable ? { ...oldUpdate, [horizon.date]: quoteDay } : oldUpdate)
      if (dateColumnsAvailable && (error?.code === '42703' || error?.code === 'PGRST204')) {
        dateColumnsAvailable = false
        ;({ error } = await write(oldUpdate))
      }
      if (error) return res.status(500).json({ error: 'Could not save a verdict observation', evaluated })
      evaluated += 1
    }
  }

  res.json({ ok: true, evaluated })
}
