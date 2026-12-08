import { describe, expect, it } from 'vitest'
import { HORIZONS, aggregate, buildTrackRecord, marketDate, spyCloseMap, spyDateRange } from '../lib/trackRecord.js'

const first = {
  verdict: 'BUY', confidence: 92, price: 100, viewed_at: '2026-11-03T01:00:00Z',
  price_at_5d: 108, market_date_at_5d: '2026-11-09',
  price_at_30d: 104, market_date_at_30d: '2026-12-02',
}
const legacy = {
  verdict: 'SELL', confidence: 79, price: 100, viewed_at: '2026-11-04T14:40:00Z',
  price_at_5d: 90, price_at_30d: 93, evaluated_at: '2026-12-04T22:00:00Z',
}
const later = {
  verdict: 'HOLD', confidence: 60, price: '100', viewed_at: '2026-08-28T14:40:00Z',
  price_at_5d: 101, market_date_at_5d: '2026-09-03',
  price_at_30d: 102, market_date_at_30d: '2026-09-29',
  price_at_90d: 99, market_date_at_90d: '2026-11-27',
}
const spy = new Map([
  ['2026-11-02', 500], ['2026-11-09', 510], ['2026-12-02', 520],
  ['2026-11-04', 502], ['2026-12-04', 523],
  ['2026-08-28', 490], ['2026-09-03', 494], ['2026-09-29', 496], ['2026-11-27', 510],
])

describe('Track Record benchmark', () => {
  it('compares prices only on exact New York dates and only for the same sample', () => {
    const result = aggregate([first, legacy], HORIZONS[0], spy)
    expect(result.count).toBe(2)
    expect(result.avgReturn).toBe(-1)
    expect(result.hitRate).toBe(100)
    expect(result.benchmark).toEqual({ count: 1, stockAvgReturn: 8, avgReturn: 2, excessReturn: 6 })
    expect(marketDate(first.viewed_at)).toBe('2026-11-02')
    expect(spyDateRange([first, legacy])).toEqual({ start: '2026-11-02', end: '2026-12-02' })
  })

  it('uses independent dates and sample sizes for each horizon', () => {
    const track = buildTrackRecord([first, legacy, later], spy)
    expect(track.overall.d5.count).toBe(3)
    expect(track.overall.d30.count).toBe(3)
    expect(track.overall.d90.count).toBe(1)
    expect(track.overall.d30.benchmark.count).toBe(2)
    expect(track.overall.d90.benchmark.stockAvgReturn).toBe(-1)
    expect(track.overall.d90.benchmark.avgReturn).toBeCloseTo(4.0816)
    expect(track.byVerdict.SELL.d30.benchmark.count).toBe(0)
    expect(track.byConfidenceBucket['90+'].d30.count).toBe(1)
  })

  it('does not impute a nearby SPY close or use overwritten legacy timestamps', () => {
    const noExactDate = new Map([...spy].filter(([key]) => key !== '2026-11-09'))
    const result = aggregate([first, legacy], HORIZONS[0], noExactDate)
    expect(result.count).toBe(2)
    expect(result.benchmark).toEqual({ count: 0, stockAvgReturn: null, avgReturn: null, excessReturn: null })
    expect(spyDateRange([legacy])).toBeNull()
  })

  it('keeps real 0% separate from unavailable data and ignores invalid stock prices', () => {
    const zero = { ...first, price_at_5d: 100 }
    const flatSpy = new Map([['2026-11-02', 500], ['2026-11-09', 500]])
    const result = aggregate([zero, { ...first, price: 0 }, { ...first, price_at_5d: null }], HORIZONS[0], flatSpy)
    expect(result.benchmark).toEqual({ count: 1, stockAvgReturn: 0, avgReturn: 0, excessReturn: 0 })
    expect(result.count).toBe(1)
    expect(aggregate([], HORIZONS[0])).toMatchObject({ count: 0, avgReturn: null, hitRate: null })
  })

  it('normalizes daily Yahoo bar dates without shifting midnight session labels', () => {
    expect(spyCloseMap([
      { date: new Date('2026-11-02T14:30:00Z'), close: 500 },
      { date: new Date('2026-11-09T00:00:00Z'), close: 510 },
      { date: new Date('2026-11-10T14:30:00Z'), close: 0 },
    ])).toEqual(new Map([['2026-11-02', 500], ['2026-11-09', 510]]))
  })
})
