import { formatMetric } from '../../lib/scannerRules.js'

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const positive = value => Number.isFinite(value) && value > 0

export function scannerSessionLabel(date, { long = true } = {}) {
  if (typeof date !== 'string' || !DATE_ONLY.test(date)) return null
  const parsed = new Date(date + 'T12:00:00Z')
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== date) return null
  return new Intl.DateTimeFormat('en-US', long
    ? { dateStyle: 'medium', timeZone: 'UTC' }
    : { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(parsed)
}

function describeCriterion(reason) {
  const match = /^(.+): (.+) ([≥≤]) (.+)$/.exec(reason)
  if (!match) return null
  const [, label, actual, comparison, threshold] = match
  return `${label.toLowerCase()} was ${actual}, ${comparison === '≥' ? 'at or above' : 'at or below'} the ${threshold} threshold`
}

export function explainScannerMatch(stock, setup, reasons = []) {
  if (!stock) return null
  const reasonTexts = Array.isArray(reasons) ? reasons.filter(r => typeof r === 'string') : []
  const { rsi, previous_rsi: previousRsi, price, previous_price: previousPrice } = stock
  if (setup === 'rebounding' && Number.isFinite(previousRsi) && Number.isFinite(rsi) &&
      previousRsi <= 30 && rsi > previousRsi && positive(previousPrice) && positive(price) && price > previousPrice) {
    return `It matched the rebound setup because RSI rose from an oversold ${formatMetric('rsi', previousRsi)} to ${formatMetric('rsi', rsi)} and the closing price rose from ${formatMetric('price', previousPrice)} to ${formatMetric('price', price)}.`
  }
  if (setup === 'oversold' && Number.isFinite(rsi) && rsi <= 30) {
    return `It matched the oversold setup because its RSI was ${formatMetric('rsi', rsi)} at the scan close, within the preset’s cutoff of 30 or lower.`
  }
  const numeric = reasonTexts.map(describeCriterion).find(Boolean)
  if (numeric) return `It met your custom rules at the latest scanned close; for example, ${numeric}.`
  if (reasonTexts.includes('No earnings listed in the next 7 calendar days')) {
    return 'It passed your earnings filter because no earnings event was listed for it in the calendar window used by this scan.'
  }
  const sector = reasonTexts.find(r => /^Sector \/ industry: /.test(r))?.slice('Sector / industry: '.length)
  if (sector) return `It appeared because you included ${sector} in this scan with no technical rule selected.`
  if (reasonTexts.length) return 'It matched the scan criteria listed below at the latest scanned close.'
  return 'It appeared because it was in the scanned universe, with no technical rules selected.'
}

export function compareScannerBenchmark(stock, benchmark) {
  const session = stock?.candle_date
  const previousSession = stock?.previous_candle_date
  if (!session || !previousSession || !DATE_ONLY.test(session) || !DATE_ONLY.test(previousSession) ||
      session <= previousSession || session !== benchmark?.session || previousSession !== benchmark?.previousSession ||
      ![stock.price, stock.previous_price, benchmark.close, benchmark.previousClose].every(positive)) return null
  const stockMove = (stock.price / stock.previous_price - 1) * 100
  const spyMove = (benchmark.close / benchmark.previousClose - 1) * 100
  return { session, previousSession, stockMove, spyMove, relative: stockMove - spyMove }
}

const tickerKey = value => typeof value === 'string' ? value.toUpperCase().replace('-', '.') : ''
const hourLabels = { bmo: 'before market open', amc: 'after market close', dmh: 'during market hours' }

export function describeScannerEarnings(ticker, calendar, today) {
  const through = calendar?.through ?? calendar?.to
  const from = calendar?.from
  if (!through || !from || !today || !DATE_ONLY.test(today) || !scannerSessionLabel(through) ||
      !scannerSessionLabel(from) || from !== today || through < today) return null
  const key = tickerKey(ticker)
  if (!key) return null
  const events = calendar.earnings ?? calendar.events
  const event = Array.isArray(events) ? events
    .filter(e => e && tickerKey(e.symbol) === key && typeof e.date === 'string' && scannerSessionLabel(e.date) && e.date >= today && e.date <= through)
    .sort((a, b) => a.date.localeCompare(b.date))[0] : null
  if (event) return { status: 'dated', date: event.date, timing: hourLabels[event.hour] ?? null, through }
  if (Array.isArray(calendar.symbols) && calendar.symbols.some(symbol => tickerKey(symbol) === key)) {
    return { status: 'listed', through }
  }
  return Array.isArray(events) || Array.isArray(calendar.symbols) ? { status: 'none-listed', through } : null
}
