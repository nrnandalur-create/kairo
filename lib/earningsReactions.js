// Calendar fields: https://github.com/Finnhub-Stock-API/finnhub-go/blob/master/docs/EarningRelease.md
import { marketDate, spyCloseMap } from './trackRecord.js'
import { validateTicker } from './validate.js'
import { MAX_REACTION_SYMBOLS, REACTION_LOOKBACK } from '../src/utils/earningsReactionLimits.js'

export { MAX_REACTION_SYMBOLS }

const DAY = 86_400_000
const CARD_LIMIT = 4
const TS = /^\d{4}-\d{2}-\d{2}$/
const releaseHours = new Set(['bmo', 'amc', 'dmh'])
const num = value => Number.isFinite(value) ? value : null
const revenue = value => Number.isFinite(value) && value > 0 ? value : null
const shiftDate = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)

export function reportedEarnings(events, symbols, { from, to }) {
  const wanted = new Set(symbols)
  const found = events.flatMap(event => {
    const symbol = validateTicker(event?.symbol)
    const date = event?.date
    if (!wanted.has(symbol) || !TS.test(date ?? '') || date < from || date > to ||
        !Number.isFinite(Date.parse(date)) || shiftDate(date, 0) !== date) return []
    const epsActual = num(event.epsActual)
    const revenueActual = revenue(event.revenueActual)
    if (epsActual == null && revenueActual == null) return []
    return [{
      symbol, date,
      hour: releaseHours.has(event.hour) ? event.hour : null,
      epsActual, epsEstimate: num(event.epsEstimate),
      revenueActual, revenueEstimate: revenue(event.revenueEstimate),
    }]
  }).sort((a, b) => b.date.localeCompare(a.date) || a.symbol.localeCompare(b.symbol))
  const latest = new Map()
  for (const row of found) {
    if (!latest.has(row.symbol)) latest.set(row.symbol, row)
  }
  return [...latest.values()]
}

// Use the observed SPY trading dates as the session calendar, then require
// the stock's closes on those exact dates. Never substitute a later stock bar.
export function earningsReaction(event, stock, spy, today) {
  if (!releaseHours.has(event.hour)) return { status: 'timing-unknown' }
  if (!spy.size) return { status: 'unavailable' }
  const sessions = [...spy.keys()].sort()
  const afterClose = event.hour === 'amc'
  const target = afterClose ? sessions.find(date => date > event.date) : event.date
  if (!target || target >= today) return { status: 'pending' }
  // After-close reporting must have that day's observed regular close.
  const previous = sessions[sessions.indexOf(target) - 1]
  if (!previous || (afterClose && previous !== event.date) ||
      Date.parse(target) - Date.parse(previous) > 7 * DAY) return { status: 'unavailable' }
  const stock0 = stock.get(previous), stock1 = stock.get(target)
  if (!stock0 || !stock1) return { status: 'unavailable' }
  const closeToClose = (start, end) => (end / start - 1) * 100
  const stockPct = closeToClose(stock0, stock1)
  const spyPct = closeToClose(spy.get(previous), spy.get(target))
  return { status: 'ready', baselineDate: previous, sessionDate: target, stockPct, spyPct, differencePp: stockPct - spyPct }
}

// Shared market-data caches are bounded and contain no user identity or
// watchlist; failed requests can recover on a subsequent attempt.
function boundedCache(max, ttlMs) {
  const cache = new Map()
  return (key, fetcher) => {
    const now = Date.now()
    const cached = cache.get(key)
    if (cached?.until > now) return cached.promise
    cache.delete(key)
    if (cache.size >= max) cache.delete(cache.keys().next().value)
    const promise = Promise.resolve().then(fetcher).catch(error => {
      if (cache.get(key)?.promise === promise) cache.delete(key)
      throw error
    })
    cache.set(key, { promise, until: now + ttlMs })
    return promise
  }
}

const cachedCalendar = boundedCache(2, 5 * 60_000)
const cachedCloses = boundedCache(160, 30 * 60_000)
let yahoo
async function marketCloses(symbol, from, today) {
  return cachedCloses(`${symbol}:${today}`, async () => {
    const { default: YahooFinance } = await import('yahoo-finance2')
    yahoo ??= new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'] })
    const result = await yahoo.chart(symbol.replace('.', '-'), {
      period1: new Date(shiftDate(from, -8)),
      period2: new Date(shiftDate(today, 1)),
      interval: '1d',
    }, { fetchOptions: { signal: AbortSignal.timeout(5000) } })
    const closes = spyCloseMap(result?.quotes)
    // Complete previous ET dates only, even on abbreviated trading days.
    closes.delete(today)
    if (!closes.size) throw new Error('Price history unavailable')
    return closes
  })
}

async function earningsCalendar(from, to, apiKey) {
  const url = new URL('https://finnhub.io/api/v1/calendar/earnings')
  url.search = new URLSearchParams({ from, to })
  const response = await fetch(url, {
    headers: { 'X-Finnhub-Token': apiKey },
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw new Error('Earnings provider unavailable')
  const { earningsCalendar } = await response.json()
  if (!Array.isArray(earningsCalendar)) throw new Error('Earnings calendar unavailable')
  return earningsCalendar
}

export async function loadEarningsReactions(symbols, apiKey, {
  now = new Date(),
  calendar = (from, today) => cachedCalendar(today, () => earningsCalendar(from, today, apiKey)),
  closes = marketCloses,
} = {}) {
  const today = marketDate(now)
  const from = shiftDate(today, -(REACTION_LOOKBACK - 1))
  const matches = reportedEarnings(await calendar(from, today), symbols, { from, to: today })
  const events = matches.slice(0, CARD_LIMIT)
  const eligible = events.filter(row => row.hour && row.date < today)
  const priceBySymbol = new Map()
  const unique = new Set(eligible.length ? ['SPY', ...eligible.map(row => row.symbol)] : [])
  await Promise.all([...unique].map(async symbol => {
    try { priceBySymbol.set(symbol, await closes(symbol, from, today)) } catch { /* partial data */ }
  }))
  const spy = priceBySymbol.get('SPY') ?? new Map()
  const cards = events.map(event => ({
    ...event,
    reaction: !event.hour ? { status: 'timing-unknown' } :
      event.date >= today ? { status: 'pending' } :
      earningsReaction(event, priceBySymbol.get(event.symbol) ?? new Map(), spy, today),
  }))
  return { cards, omitted: matches.length - cards.length, from, to: today }
}
