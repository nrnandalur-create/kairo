// Market-date comparisons use the New York calendar, even after UTC midnight.
const marketDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
})
const DAY = 86_400_000
const DATE = /^\d{4}-\d{2}-\d{2}$/
const marketClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export const HORIZONS = [
  { key: 'd5', price: 'price_at_5d', date: 'market_date_at_5d', daysMin: 5, daysMax: 14 },
  { key: 'd30', price: 'price_at_30d', date: 'market_date_at_30d', daysMin: 30, daysMax: 60 },
  { key: 'd90', price: 'price_at_90d', date: 'market_date_at_90d', daysMin: 90, daysMax: 365 },
]

export function marketDate(value) {
  if (value == null) return null
  if (typeof value === 'string' && DATE.test(value)) return value
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : marketDay.format(date)
}

export function outcomeDates(row, horizon) {
  const start = marketDate(row.viewed_at)
  const end = row[horizon.date]
  return start && typeof end === 'string' && DATE.test(end) && end > start
    ? { start, end }
    : null
}

function positivePrice(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

export function spyDateRange(rows) {
  let start = null, end = null
  for (const row of rows) {
    if (positivePrice(row.price) == null) continue
    for (const horizon of HORIZONS) {
      if (positivePrice(row[horizon.price]) == null) continue
      const dates = outcomeDates(row, horizon)
      if (!dates) continue
      if (!start || dates.start < start) start = dates.start
      if (!end || dates.end > end) end = dates.end
    }
  }
  return start ? { start, end } : null
}

let yahoo
export async function fetchSpyCloses({ start, end }) {
  const { default: YahooFinance } = await import('yahoo-finance2')
  yahoo ??= new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'] })
  const result = await yahoo.chart('SPY', {
    // Chart range end is exclusive. Add a day's buffer on both edges; the
    // aggregation still requires exact calendar date keys.
    period1: new Date(Date.parse(start) - DAY),
    period2: new Date(Date.parse(end) + 2 * DAY),
    interval: '1d',
  }, { fetchOptions: { signal: AbortSignal.timeout(5500) } })
  const now = new Date()
  const closes = spyCloseMap(result?.quotes)
  // Yahoo may include today's still-open daily bar. It is not a closing
  // mark and must not populate a benchmark before the regular close.
  if (marketClock.format(now) < '16:00') closes.delete(marketDate(now))
  return closes
}

export function spyCloseMap(bars) {
  const closes = new Map()
  for (const bar of bars ?? []) {
    if (bar?.date instanceof Date && Number.isNaN(bar.date.getTime())) continue
    const instant = bar?.date instanceof Date ? bar.date.toISOString() : bar?.date
    // Some historical feeds label dates with UTC midnight, others supply
    // the actual US market-open time. Both represent the named session.
    const date = /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?Z$/.test(instant ?? '')
      ? instant.slice(0, 10)
      : marketDate(instant)
    const close = positivePrice(bar?.close)
    if (date && close != null) closes.set(date, close)
  }
  return closes
}

export function aggregate(rows, horizon, spyCloses = new Map()) {
  let count = 0, sum = 0, hits = 0
  let matchedCount = 0, pairedSum = 0, spySum = 0

  for (const row of rows) {
    const baseline = positivePrice(row.price)
    const evaluation = positivePrice(row[horizon.price])
    if (baseline == null || evaluation == null) continue
    const ret = ((evaluation - baseline) / baseline) * 100
    if (!Number.isFinite(ret)) continue
    count += 1
    sum += ret
    if ((row.verdict === 'BUY' && ret > 0) ||
        (row.verdict === 'SELL' && ret < 0) ||
        (row.verdict === 'HOLD' && Math.abs(ret) < 3)) hits += 1

    const dates = outcomeDates(row, horizon)
    if (!dates) continue
    const from = positivePrice(spyCloses.get(dates.start))
    const to = positivePrice(spyCloses.get(dates.end))
    if (from == null || to == null) continue
    matchedCount += 1
    pairedSum += ret
    spySum += ((to - from) / from) * 100
  }

  return {
    count,
    avgReturn: count ? sum / count : null,
    hitRate: count ? hits / count * 100 : null,
    benchmark: {
      count: matchedCount,
      avgReturn: matchedCount ? spySum / matchedCount : null,
      stockAvgReturn: matchedCount ? pairedSum / matchedCount : null,
      excessReturn: matchedCount ? (pairedSum - spySum) / matchedCount : null,
    },
  }
}

export function buildTrackRecord(rows, spyCloses) {
  const byVerdict = { BUY: [], HOLD: [], SELL: [] }
  const bins = { '60-70': [], '70-80': [], '80-90': [], '90+': [] }
  for (const row of rows) {
    if (Object.hasOwn(byVerdict, row.verdict)) byVerdict[row.verdict].push(row)
    const score = row.confidence ?? 0
    if (score >= 90) bins['90+'].push(row)
    else if (score >= 80) bins['80-90'].push(row)
    else if (score >= 70) bins['70-80'].push(row)
    else if (score >= 60) bins['60-70'].push(row)
  }
  const all = sample => Object.fromEntries(HORIZONS.map(h => [h.key, aggregate(sample, h, spyCloses)]))
  return {
    total: rows.length,
    overall: all(rows),
    byVerdict: Object.fromEntries(Object.entries(byVerdict).map(([label, sample]) => [label, all(sample)])),
    byConfidenceBucket: Object.fromEntries(Object.entries(bins).map(([label, sample]) => [
      label, { d30: aggregate(sample, HORIZONS[1], spyCloses) },
    ])),
  }
}
