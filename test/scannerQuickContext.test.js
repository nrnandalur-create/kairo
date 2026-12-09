import { describe, expect, it } from 'vitest'
import { compareScannerBenchmark, describeScannerEarnings, explainScannerMatch, scannerSessionLabel } from '../src/utils/scannerQuickContext.js'
import { scannerRow } from '../lib/scannerSnapshots.js'

const rebound = {
  ticker: 'MRVL', price: 102, previous_price: 96, rsi: 34, previous_rsi: 27,
  candle_date: '2026-12-09', previous_candle_date: '2026-12-08',
}

describe('scanner quick view context', () => {
  it('describes the triggering observed RSI and closing price without forecasting', () => {
    expect(explainScannerMatch(rebound, 'rebounding')).toBe(
      'It matched the rebound setup because RSI rose from an oversold 27 to 34 and the closing price rose from $96.00 to $102.00.',
    )
    expect(explainScannerMatch({ ...rebound, rsi: 30 }, 'oversold')).toContain('RSI was 30')
    expect(explainScannerMatch({ ...rebound, previous_price: null }, 'rebounding')).not.toContain('price rose')
  })

  it('uses an actual matched rule to explain a custom scan and avoids inventing a technical signal', () => {
    expect(explainScannerMatch(rebound, 'any', ['Relative volume (20d): 1.7× ≥ 1.5×'])).toContain('relative volume (20d) was 1.7×, at or above the 1.5× threshold')
    expect(explainScannerMatch(rebound, 'any', ['Sector / industry: Semiconductors'])).toContain('no technical')
    expect(explainScannerMatch(rebound, 'any', [])).toContain('no technical rules selected')
  })

  it('compares real closing price changes over exactly the same pair of sessions', () => {
    const spy = { session: '2026-12-09', previousSession: '2026-12-08', close: 510, previousClose: 500 }
    const result = compareScannerBenchmark(rebound, spy)
    expect(result?.stockMove).toBeCloseTo(6.25)
    expect(result?.spyMove).toBeCloseTo(2)
    expect(result?.relative).toBeCloseTo(4.25)
    expect(compareScannerBenchmark(rebound, { ...spy, previousSession: '2026-12-07' })).toBeNull()
    expect(compareScannerBenchmark({ ...rebound, previous_candle_date: null }, spy)).toBeNull()
    expect(compareScannerBenchmark(rebound, { ...spy, previousClose: 0 })).toBeNull()
  })

  it('labels previous stock session only when the prior price is usable', () => {
    const row = scannerRow([{ date: '2026-12-08', close: 96 }, { date: '2026-12-09', close: 102 }],
      { ticker: 'MRVL' }, () => 28, '2026-12-09')
    expect(row?.previous_candle_date).toBe('2026-12-08')
    const gap = scannerRow([{ date: '2026-12-01', close: 96 }, { date: '2026-12-09', close: 102 }],
      { ticker: 'MRVL' }, () => 28, '2026-12-09')
    expect(gap?.previous_candle_date).toBeNull()
  })

  it('labels only current covered earnings windows and dates without equating missing and none listed', () => {
    const calendar = {
      from: '2026-12-09', to: '2026-12-15', symbols: ['BRK.B', 'MRVL'],
      events: [{ symbol: 'BRK.B', date: '2026-12-14', hour: 'bmo' }],
    }
    expect(describeScannerEarnings('BRK-B', calendar, '2026-12-09')).toMatchObject({ status: 'dated', date: '2026-12-14', timing: 'before market open' })
    expect(describeScannerEarnings('MRVL', calendar, '2026-12-09')).toEqual({ status: 'listed', through: '2026-12-15' })
    expect(describeScannerEarnings('AAPL', calendar, '2026-12-09')).toEqual({ status: 'none-listed', through: '2026-12-15' })
    expect(describeScannerEarnings('AAPL', calendar, '2026-12-10')).toBeNull()
    expect(describeScannerEarnings('AAPL', { ...calendar, symbols: null, events: null }, '2026-12-09')).toBeNull()
    expect(scannerSessionLabel('2026-02-31')).toBeNull()
  })
})
