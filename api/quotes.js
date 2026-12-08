import { rateLimit } from '../lib/rateLimit.js'
import { validateSymbolList, validateTicker } from '../lib/validate.js'
import { earningsWindow } from '../src/utils/watchlistBriefing.js'

async function fetchQuote(symbol, apiKey) {
  try {
    const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${apiKey}`)
    if (!r.ok) return { symbol, price: null, change: null, changePct: null }
    const d = await r.json()
    if (!(Number.isFinite(d.c) && d.c > 0)) return { symbol, price: null, change: null, changePct: null }
    return { symbol, price: d.c, change: d.d ?? null, changePct: d.dp ?? null,
      quotedAt: Number.isFinite(d.t) && d.t > 0 ? d.t * 1000 : null }
  } catch {
    return { symbol, price: null, change: null, changePct: null }
  }
}

async function handleEarnings(res, apiKey) {
  const { from, through } = earningsWindow()
  const url = new URL('https://finnhub.io/api/v1/calendar/earnings')
  url.search = new URLSearchParams({ from, to: through, token: apiKey })
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error('Earnings provider unavailable')
    const { earningsCalendar } = await response.json()
    if (!Array.isArray(earningsCalendar)) throw new Error('Incomplete earnings calendar')
    const earnings = earningsCalendar.flatMap(event => {
      const symbol = validateTicker(event?.symbol)
      const date = event?.date
      if (!symbol || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > through) return []
      const hour = ['amc', 'bmo', 'dmh'].includes(event.hour) ? event.hour : null
      return [{ symbol, date, hour }]
    })
    // One shared public snapshot; each browser filters to its own watchlist.
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600')
    return res.json({ earnings, from, through })
  } catch {
    return res.status(502).json({ error: 'Earnings calendar unavailable' })
  }
}

export default async function handler(req, res) {
  if (!rateLimit(req, res)) return
  if (req.method !== 'GET') return res.status(405).end()

  const apiKey = process.env.FINNHUB_API_KEY
  if (!apiKey) return res.status(500).json({ error: 'Service unavailable' })

  if (req.query.action === 'earnings') return handleEarnings(res, apiKey)

  const symbols = validateSymbolList(req.query.symbols ?? '')
  if (!symbols) return res.status(400).json({ error: 'Invalid symbols. Provide 1-20 valid ticker symbols.' })

  const quotes = await Promise.all(symbols.map(s => fetchQuote(s, apiKey)))

  res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60')
  res.json({ quotes })
}
