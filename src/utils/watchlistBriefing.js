const DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
})
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

export const EARNINGS_WINDOW_DAYS = 14
export const RECENT_ALERT_DAYS = 7

export function marketDate(now = new Date()) {
  const parts = Object.fromEntries(DATE_FORMAT.formatToParts(now).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

export function earningsWindow(now) {
  const from = marketDate(now)
  const through = new Date(Date.parse(from) + (EARNINGS_WINDOW_DAYS - 1) * DAY_MS).toISOString().slice(0, 10)
  return { from, through }
}

export function selectWatchlistBriefing(rows, quotes, calendar, now = new Date()) {
  const saved = new Set(rows.map(row => row.ticker))
  const quoteBySymbol = new Map(quotes.filter(q => saved.has(q.symbol)).map(q => [q.symbol, q]))
  const movers = [...quoteBySymbol.values()]
    .filter(q => Number.isFinite(q.price) && q.price > 0 && Number.isFinite(q.changePct))
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol))

  const from = marketDate(now)
  const through = calendar?.through ?? ''
  const seen = new Set()
  const earnings = (calendar?.earnings ?? [])
    .filter(e => saved.has(e.symbol) && DATE_ONLY.test(e.date) && e.date >= from && e.date <= through)
    .sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol))
    .filter(e => {
      if (seen.has(e.symbol)) return false
      seen.add(e.symbol)
      return true
    })

  const alerts = []
  let unavailableAlertCount = 0
  for (const row of rows) {
    const threshold = Number(row.alert_price)
    if (!(Number.isFinite(threshold) && threshold > 0 && ['above', 'below'].includes(row.alert_direction))) continue
    const quote = quoteBySymbol.get(row.ticker)
    const price = Number.isFinite(quote?.price) && quote.price > 0 ? quote.price : null
    if (price == null) unavailableAlertCount += 1
    const firedAt = row.last_fired_at && Date.parse(row.last_fired_at)
    const firedRecently = Number.isFinite(firedAt) &&
      firedAt <= now.getTime() && firedAt >= now.getTime() - RECENT_ALERT_DAYS * DAY_MS
    const met = price != null && (row.alert_direction === 'above' ? price >= threshold : price <= threshold)
    if (met || firedRecently) {
      alerts.push({
        symbol: row.ticker,
        direction: row.alert_direction,
        threshold,
        price,
        met,
        firedAt: firedRecently ? firedAt : null,
      })
    }
  }
  alerts.sort((a, b) => Number(b.met) - Number(a.met) ||
    (b.firedAt ?? 0) - (a.firedAt ?? 0) || a.symbol.localeCompare(b.symbol))

  return { alerts, earnings, movers, unavailableAlertCount }
}
