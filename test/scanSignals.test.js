import { describe, expect, it, vi } from 'vitest'
import { getCompletedScanCloses, matchesScanPreset, scanMetrics } from '../lib/scanSignals.js'

const bars = [
  { date: '2026-11-30T14:30:00Z', close: 94 },
  { date: '2026-11-27T14:30:00Z', close: 93 },
]

describe('completed daily scan candles', () => {
  it('excludes an in-progress regular session, sorts by session date, and accepts date-only bars', () => {
    expect(getCompletedScanCloses([
      ...bars, { date: '2026-11-26', close: 98 },
      { date: '2026-11-29T14:30:00Z', close: 106 },
      { date: '2026-12-01T14:30:00Z', close: 108 },
      { date: '2026-11-25T14:30:00Z', close: 0 },
    ], { asOf: '2026-11-30T20:59:00Z' })).toEqual([
      { date: '2026-11-26', close: 98 }, { date: '2026-11-27', close: 93 },
    ])
  })

  it('includes the current session at the Eastern close, respecting daylight saving time', () => {
    const summer = [{ date: '2026-07-14T13:30:00Z', close: 23 }]
    expect(getCompletedScanCloses(summer, { asOf: '2026-07-14T19:59:59Z' })).toEqual([])
    expect(getCompletedScanCloses(summer, { asOf: '2026-07-14T20:00:00Z' })).toEqual([{ date: '2026-07-14', close: 23 }])
  })

  it('uses a same-day exchange early close, but ignores a different day’s close metadata', () => {
    const early = Date.parse('2026-11-27T18:00:00Z') / 1000
    expect(getCompletedScanCloses(bars, { asOf: '2026-11-27T18:01:00Z', regularEnd: early })).toEqual([{ date: '2026-11-27', close: 93 }])
    expect(getCompletedScanCloses(bars, { asOf: '2026-11-30T18:00:00Z', regularEnd: early })).toEqual([{ date: '2026-11-27', close: 93 }])
  })

  it('does not present old data as a current scan', () => {
    expect(getCompletedScanCloses(bars, { asOf: '2026-12-10T21:00:00Z' })).toEqual([])
  })
})

describe('scan metrics and preset rules', () => {
  it('stores current and previous RSI from histories ending on their respective sessions', () => {
    const rsi = vi.fn().mockReturnValueOnce(32).mockReturnValueOnce(29)
    expect(scanMetrics([{ date: '2026-11-27', close: 93 }, { date: '2026-11-30', close: 94 }], rsi)).toEqual({
      candle_date: '2026-11-30', price: 94, rsi: 32, previous_price: 93, previous_rsi: 29,
    })
    expect(rsi.mock.calls).toEqual([[[93, 94]], [[93]]])
  })

  it('keeps a usable default result even without a usable consecutive comparison', () => {
    const rsi = vi.fn(() => 22)
    expect(scanMetrics([{ date: '2026-11-20', close: 93 }, { date: '2026-11-30', close: 94 }], rsi)).toEqual({
      candle_date: '2026-11-30', price: 94, rsi: 22, previous_price: null, previous_rsi: null,
    })
    expect(rsi).toHaveBeenCalledTimes(1)
  })

  it('preserves RSI ≤30 for Oversold even on old data and accepts a rebound above 30', () => {
    expect(matchesScanPreset({ rsi: 30 }, 'oversold')).toBe(true)
    expect(matchesScanPreset({ rsi: 30.01 }, 'oversold')).toBe(false)
    expect(matchesScanPreset({ rsi: 33, previous_rsi: 30, previous_price: 98, price: 100, candle_date: '2026-11-30' }, 'rebounding')).toBe(true)
  })

  it('requires real dated comparisons, higher RSI and higher price after a prior RSI ≤30', () => {
    const base = { rsi: 33, previous_rsi: 30, previous_price: 98, price: 100, candle_date: '2026-11-30' }
    for (const missingOrNegative of [
      { previous_rsi: 30.01 }, { rsi: 30 }, { price: 98 }, { previous_price: null }, { candle_date: null }, { rsi: null },
    ]) expect(matchesScanPreset({ ...base, ...missingOrNegative }, 'rebounding')).toBe(false)
  })
})
