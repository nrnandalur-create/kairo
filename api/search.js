import { rateLimit } from '../lib/rateLimit.js'
import { validateSearchQuery, validateTicker } from '../lib/validate.js'
import sp500 from '../src/data/sp500.json' with { type: 'json' }
import { exactSearchMatch, getTickerProfile, profileSearch } from '../src/data/tickerProfiles.js'

const stocks = new Map(sp500.map(row => [row.ticker.replace('-', '.'), row]))
const stockResult = (symbol, row) => ({ symbol, name: row.name, type: 'Stock', blurb: row.subIndustry })
const typeMap = { 'Common Stock': 'Stock', ETF: 'ETF', ETP: 'Fund', ETN: 'ETN', ADR: 'Stock', REIT: 'Stock' }
let yahoo

async function overview(symbol) {
  const stock = stocks.get(symbol)
  const yahooSymbol = symbol.replace('.', '-')
  const wire = encodeURIComponent(yahooSymbol)
  let quoteType, profile, fund
  try {
    const { default: YahooFinance } = await import('yahoo-finance2')
    yahoo ??= new YahooFinance({
      suppressNotices: ['yahooSurvey', 'ripHistorical'],
      fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(4200) }),
    })
    const data = await yahoo.quoteSummary(yahooSymbol, {
      modules: ['assetProfile', 'fundProfile', 'quoteType'],
    }, { validateResult: false })
    quoteType = data?.quoteType
    profile = data?.assetProfile
    fund = data?.fundProfile
  } catch {
    // Sector from the bundled catalog is still useful when a provider fails.
  }
  const type = { EQUITY: 'Stock', ETF: 'ETF', MUTUALFUND: 'Fund', ETN: 'ETN' }[quoteType?.quoteType] ?? (stock ? 'Stock' : null)
  if (!type) return null
  const rawSummary = typeof profile?.longBusinessSummary === 'string' ? profile.longBusinessSummary.trim() : ''
  // Keep a short provider excerpt rather than putting a full business report on the result page.
  const summary = rawSummary.length > 260 ? rawSummary.slice(0, 258).replace(/\s+\S*$/, '') + '…' : rawSummary || null
  const theme = profile?.industry || stock?.subIndustry || fund?.categoryName || null
  const sector = profile?.sector || stock?.sector || null
  return {
    type, name: quoteType?.longName || quoteType?.shortName || stock?.name || symbol,
    theme, sector, summary,
    ...((quoteType && (summary || fund?.categoryName || profile?.sector)) ? {
      source: 'Yahoo Finance', sourceUrl: `https://finance.yahoo.com/quote/${wire}/profile/`,
    } : {}),
    ...(quoteType?.quoteType === 'MUTUALFUND' || quoteType?.quoteType === 'ETF' || quoteType?.quoteType === 'ETN' ? {
      source: 'Yahoo Finance', sourceUrl: `https://finance.yahoo.com/quote/${wire}/holdings/`,
    } : {}),
  }
}

export default async function handler(req, res) {
  if (!rateLimit(req, res)) return
  if (req.method !== 'GET') return res.status(405).end()

  if (req.query.action === 'overview') {
    const symbol = validateTicker(req.query.symbol)
    if (!symbol) return res.status(400).json({ error: 'Invalid ticker' })
    const profile = getTickerProfile(symbol) ?? await overview(symbol)
    if (profile?.summary || profile?.sourceUrl) res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400')
    return res.json({ profile })
  }

  const raw = req.query.q
  const q = validateSearchQuery(raw) ?? (typeof raw === 'string' && /^\^[A-Za-z]{1,5}$/.test(raw) ? raw : null)
  if (!q) return res.json({ results: [] })
  const upper = q.toUpperCase()
  const localProfiles = profileSearch(q)
  const listedStocks = [...stocks].filter(([symbol, row]) => symbol.startsWith(upper) || row.name.toUpperCase().includes(upper))
    .map(([symbol, row]) => stockResult(symbol, row))

  let remote = []
  const apiKey = process.env.FINNHUB_API_KEY
  // Known exact matches stay instant; company-name searches beyond the bundled
  // list fall back to Finnhub without blocking on individual profile requests.
  if (apiKey && !q.startsWith('^') && ![...localProfiles, ...listedStocks].some(r => exactSearchMatch(q, r.symbol, r.name))) {
    try {
      const r = await fetch(`https://finnhub.io/api/v1/search?q=${encodeURIComponent(q)}&token=${apiKey}`, { signal: AbortSignal.timeout(2500) })
      if (r.ok) {
        const data = await r.json()
        remote = (data.result ?? []).filter(item => Object.hasOwn(typeMap, item.type))
          .map(item => ({ symbol: validateTicker(item.displaySymbol || item.symbol), name: item.description, type: typeMap[item.type] }))
          .filter(item => item.symbol)
      }
    } catch {
      // Local search still works without a provider.
    }
  }
  const unique = new Map()
  for (const row of [...localProfiles, ...listedStocks, ...remote]) {
    if (!unique.has(row.symbol)) unique.set(row.symbol, row)
  }
  const results = [...unique.values()].sort((a, b) => Number(Boolean(exactSearchMatch(q, b.symbol, b.name))) -
    Number(Boolean(exactSearchMatch(q, a.symbol, a.name)))).slice(0, 6)

  if (results.length) res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600')
  return res.json({ results })
}
