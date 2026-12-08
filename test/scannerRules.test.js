import { describe, expect, it } from 'vitest'
import { evaluateScannerRow, parseRule } from '../lib/scannerRules.js'
import { scannerRow } from '../lib/scannerSnapshots.js'
import { getCompletedScanCloses } from '../lib/scanSignals.js'

const stock = { ticker: 'MRVL', name: 'Marvell', sector: 'Technology', subIndustry: 'Semiconductors' }
const sample = { ...stock, rsi: 34, previous_rsi: 27, price: 102, previous_price: 96, relativeVolume: 1.7, dollarVolume: 22e6 }
const rules = [{ field: 'relativeVolume', op: 'gte', value: 1.5 }, { field: 'dollarVolume', op: 'gte', value: 20e6 }]
const options = { setup: 'rebounding', rules, earningsOnly: false, scheduled: null }
const history = Array.from({ length: 51 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0,10), close: i === 50 ? 110 : 100, volume: i === 50 ? 150 : 100,
}))
const close = history.at(-1).date
const calc = () => 30

describe('scanner workbench', () => {
  it('stacks rules with AND and returns the exact rebound evidence', () => {
    const result = evaluateScannerRow(sample, options)
    expect(result.match).toBe(true)
    expect(result.reasons).toEqual([
      'RSI rose from 27 (≤ 30) to 34; close rose from $96.00 to $102.00',
      'Relative volume (20d): 1.7× ≥ 1.5×',
      'Avg. dollar volume (20d): $22M ≥ $20M',
    ])
    expect(evaluateScannerRow({ ...sample, dollarVolume: 15e6 }, options).match).toBe(false)
  })

  it('does not interpret absent volume as zero or absent earnings as no event', () => {
    expect(evaluateScannerRow({ ...sample, relativeVolume: null }, options)).toMatchObject({ match: false, missing: true })
    const earnings = { ...options, earningsOnly: true }
    expect(evaluateScannerRow(sample, earnings)).toMatchObject({ match: false, missing: true })
    expect(evaluateScannerRow(sample, { ...earnings, scheduled: new Set(['MRVL']) })).toMatchObject({ match: false, missing: false })
    expect(evaluateScannerRow(sample, { ...earnings, scheduled: new Set() }).match).toBe(true)
  })

  it('validates thresholds without treating a blank as zero', () => {
    expect(parseRule({ field: 'rsi', op: 'lte', value: '' })).toBeNull()
    expect(parseRule({ field: 'rsi', op: 'lte', value: 'Infinity' })).toBeNull()
    expect(parseRule({ field: 'rsi', op: 'lte', value: 101 })).toBeNull()
    expect(parseRule({ field: 'rsi', op: 'lte', value: '30' })).toEqual({field:'rsi',op:'lte',value:30})
  })

  it('calculates relative and dollar volume from the previous 20 bars only', () => {
    const data = scannerRow(history, stock, calc, close)
    expect(data.relativeVolume).toBe(1.5)
    expect(data.dollarVolume).toBe(10000)
    expect(data.aboveSma20).toBeCloseTo((110/100.5-1)*100)
    expect(data.aboveSma50).toBeCloseTo((110/100.2-1)*100)
    expect(data.belowHigh).toBe(0)
    expect(data.spark).toHaveLength(20)
  })

  it('requires enough observations at the requested close', () => {
    expect(scannerRow(history, stock, calc, '2026-11-25')).toBeNull()
    const short = scannerRow(history.slice(-10), stock, calc, close)
    expect(short).toMatchObject({ relativeVolume: null, dollarVolume: null, aboveSma20: null, aboveSma50: null })
    const missingLastVol = history.map((b, i) => i === 50 ? { ...b, volume: null } : b)
    expect(scannerRow(missingLastVol, stock, calc, close)).toMatchObject({ relativeVolume: null, dollarVolume: 10000 })
  })

  it('preserves volume only when requested and never includes a partial daily bar', () => {
    const bars = [{date:'2026-12-07T14:30:00Z',close:100,volume:1000},{date:'2026-12-08T14:30:00Z',close:110,volume:2000}]
    const info = {asOf:'2026-12-08T20:00:00Z', regularEnd:Date.parse('2026-12-08T21:00:00Z')/1000}
    expect(getCompletedScanCloses(bars, info)).toEqual([{ date:'2026-12-07', close:100 }])
    expect(getCompletedScanCloses(bars, { ...info, includeVolume: true })).toEqual([{date:'2026-12-07',close:100,volume:1000}])
  })
})
