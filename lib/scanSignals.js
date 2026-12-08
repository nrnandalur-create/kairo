// One snapshot of completed regular-session closes, shared by both presets.
const MARKET_TZ = 'America/New_York'
const marketClock = new Intl.DateTimeFormat('en-US', {
  timeZone: MARKET_TZ,
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23',
})

function marketParts(date) {
  return Object.fromEntries(marketClock.formatToParts(date).map(({ type, value }) => [type, value]))
}

function marketDate(parts) {
  return `${parts.year}-${parts.month}-${parts.day}`
}

const asDay = value => Date.parse(`${value}T00:00:00Z`) / 86_400_000

export function getCompletedScanCloses(bars, { asOf, regularEnd, includeVolume = false } = {}) {
  const now = new Date(asOf ?? Date.now())
  if (!Array.isArray(bars) || !Number.isFinite(+now)) return []
  const local = marketParts(now)
  const today = marketDate(local)
  // Yahoo's regular trading-period end, when available for today's session,
  // handles early closes. Otherwise conservatively use 4 p.m. New York.
  const end = new Date(Number(regularEnd) * 1000)
  const knownClose = Number.isFinite(+end) && marketDate(marketParts(end)) === today
  const sessionClosed = knownClose ? now >= end : Number(local.hour) >= 16
  const byDate = new Map()
  for (const bar of bars) {
    if (!bar?.date || !Number.isFinite(bar.close) || bar.close <= 0) continue
    const timestamp = new Date(bar.date)
    if (!Number.isFinite(+timestamp)) continue
    const utc = timestamp.toISOString()
    // Some Yahoo daily date-only bars serialize as midnight UTC rather than
    // the 9:30 ET session timestamp. Preserve the date label in that case.
    const date = utc.endsWith('T00:00:00.000Z') ? utc.slice(0, 10) : marketDate(marketParts(timestamp))
    const day = new Date(`${date}T00:00:00Z`).getUTCDay()
    if (day === 0 || day === 6 || date > today || (date === today && !sessionClosed)) continue
    byDate.set(date, { date, close: bar.close, ...(includeVolume ? { volume: Number.isFinite(bar.volume) ? bar.volume : null } : {}) })
  }
  const completed = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
  const latest = completed.at(-1)
  // Exclude stale/delisted symbols instead of presenting old candles as current.
  return latest && asDay(today) - asDay(latest.date) <= 4 ? completed : []
}

export function scanMetrics(bars, calcRSI) {
  const latest = bars.at(-1)
  if (!latest) return null
  const closes = bars.map(bar => bar.close)
  const rsi = calcRSI(closes)
  if (!Number.isFinite(rsi)) return null
  const prior = bars.at(-2)
  // Consecutive observed sessions can straddle a long weekend, but a larger
  // gap should not be interpreted as a one-session rebound.
  const priorUsable = prior && asDay(latest.date) - asDay(prior.date) <= 4
  return {
    price: latest.close,
    rsi,
    candle_date: latest.date,
    previous_price: priorUsable ? prior.close : null,
    previous_rsi: priorUsable ? calcRSI(closes.slice(0, -1)) : null,
  }
}

export function matchesScanPreset(row, preset) {
  if (!Number.isFinite(row.rsi)) return false
  if (preset !== 'rebounding') return row.rsi <= 30
  return Boolean(row.candle_date) &&
    Number.isFinite(row.previous_rsi) && row.previous_rsi <= 30 && row.rsi > row.previous_rsi &&
    Number.isFinite(row.previous_price) && row.previous_price > 0 &&
    Number.isFinite(row.price) && row.price > row.previous_price
}
