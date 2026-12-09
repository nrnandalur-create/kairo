import { scanMetrics } from './scanSignals.js'
export const SCANNER_BATCH_SIZE = 28

const avg = values => values.reduce((sum, item) => sum + item, 0) / values.length
const pctAbove = (price, base) => base > 0 ? (price / base - 1) * 100 : null
const positive = n => Number.isFinite(n) && n > 0

// All minimum histories and denominators are explicit. A missing volume
// observation never silently means zero. Liquidity excludes the current bar.
export function scannerRow(bars, stock, calcRSI, session) {
  const complete = bars.filter(bar => bar.date <= session)
  const last = complete.at(-1)
  if (last?.date !== session) return null
  const technicals = scanMetrics(complete, calcRSI)
  const closes = complete.map(x => x.close)
  const ma20 = closes.length >= 20 ? avg(closes.slice(-20)) : null
  const ma50 = closes.length >= 50 ? avg(closes.slice(-50)) : null
  const top = closes.length >= 20 ? Math.max(...closes.slice(-20)) : null
  const stdev = ma20 ? Math.sqrt(avg(closes.slice(-20).map(x => (x - ma20) ** 2))) : null
  const previous20 = complete.slice(-21, -1)
  const usableVolume = previous20.length === 20 && previous20.every(x => positive(x.volume))
  return {
    ticker: stock.ticker, name: stock.name, sector: stock.sector, subIndustry: stock.subIndustry,
    ...technicals, price: last.close, candle_date: last.date,
    previous_candle_date: positive(technicals?.previous_price) ? complete.at(-2)?.date ?? null : null,
    relativeVolume: usableVolume && positive(last.volume) ? last.volume / avg(previous20.map(x => x.volume)) : null,
    dollarVolume: usableVolume ? avg(previous20.map(x => x.volume * x.close)) : null,
    aboveSma20: pctAbove(last.close, ma20),
    aboveSma50: pctAbove(last.close, ma50),
    belowHigh: top ? (1 - last.close / top) * 100 : null,
    change: pctAbove(last.close, technicals?.previous_price),
    bollinger: stdev == null ? null : stdev === 0 ? 50 : Math.min(100, Math.max(0, 50 + (last.close - ma20) / (4 * stdev) * 100)),
    spark: closes.slice(-20),
  }
}
