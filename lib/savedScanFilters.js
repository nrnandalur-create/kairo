import sp500 from '../src/data/sp500.json' with { type: 'json' }
import { matchesScanPreset } from './scanSignals.js'

export const SCAN_SECTORS = [...new Set(sp500.map(stock => stock.sector))].sort()
export const SEMICONDUCTORS = 'Semiconductors'
export const SCAN_FILTERS = [...SCAN_SECTORS, SEMICONDUCTORS]
export const SCAN_PRESETS = {
  oversold: 'Oversold',
  rebounding: 'Oversold + Rebounding',
}
export const SEMICONDUCTOR_TICKERS = sp500
  .filter(stock => /^(Semiconductors|Semiconductor Materials & Equipment)$/.test(stock.subIndustry))
  .map(stock => stock.ticker)
const semiconductors = new Set(SEMICONDUCTOR_TICKERS)

export function matchesSavedScan(row, preset, sector) {
  return (!sector || (sector === SEMICONDUCTORS ? semiconductors.has(row.ticker) : row.sector === sector))
    && matchesScanPreset(row, preset)
}
