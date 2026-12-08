import { beforeEach, describe, expect, it, vi } from 'vitest'
import sp500 from '../src/data/sp500.json'
import { makeReq, makeRes } from './helpers.js'
import { matchesScanPreset } from '../lib/scanSignals.js'

const { db, chart } = vi.hoisted(() => ({ db: vi.fn(), chart: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: db }))
vi.mock('yahoo-finance2', () => ({
  default: class MockYahooFinance { chart(...args) { return chart(...args) } },
}))

import handler from '../api/screener.js'

const job = {
  id: 'scan-id', scan_date: '2026-11-30', status: 'running',
  started_at: '2026-11-30T20:00:00Z', cursor: sp500.length - 1,
  total: sp500.length, processed: sp500.length - 1, failed_count: 0,
}
const dailyCloses = Array.from({ length: 35 }, (_, i) => new Date(Date.UTC(2026, 9, i + 24, 14, 30)))
  .filter(date => date.getUTCDay() > 0 && date.getUTCDay() < 6)
  .filter(date => date.toISOString().slice(0, 10) !== '2026-11-26')
  .map((date, i) => ({ date, close: 125 - i }))
dailyCloses.push(
  { date: new Date('2026-11-30T14:30:00Z'), close: 150 }, // in-progress: must not affect scan
)
// Nov 27 is the latest completed session and is the first price increase.
dailyCloses.at(-2).close = dailyCloses.at(-3).close + 3

const request = () => makeReq({ query: { type: 'scan-tick' }, body: { jobId: job.id } })

describe('scan-tick results storage', () => {
  let upsert, update
  beforeEach(() => {
    upsert = vi.fn().mockResolvedValue({ error: null })
    update = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) })
    chart.mockReset().mockResolvedValue({ quotes: dailyCloses })
    db.mockReturnValue({
      from: vi.fn(table => table === 'scan_results' ? { upsert } : {
        select: () => ({ eq: () => ({ single: async () => ({ data: job, error: null }) }) }),
        update,
      }),
    })
  })

  it('stores real evidence for both presets in one ticker request', async () => {
    const res = makeRes()
    await handler(request(), res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ status: 'done', processed: sp500.length, total: sp500.length, failedCount: 0 })
    const row = upsert.mock.calls[0][0][0]
    expect(row).toMatchObject({
      ticker: sp500.at(-1).ticker, candle_date: '2026-11-27',
      previous_rsi: 0, previous_price: dailyCloses.at(-3).close, price: dailyCloses.at(-2).close,
    })
    expect(matchesScanPreset(row, 'rebounding')).toBe(true)
    expect(chart).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: 'done', cursor: sp500.length }))
  })

  it('retains classic results when the additive columns are not in the schema cache', async () => {
    upsert.mockResolvedValueOnce({ error: { code: 'PGRST204', message: 'could not find candle_date' } })
    const res = makeRes()
    await handler(request(), res)
    expect(res.statusCode).toBe(200)
    expect(upsert).toHaveBeenCalledTimes(2)
    const row = upsert.mock.calls[1][0][0]
    expect(row).not.toHaveProperty('candle_date')
    expect(row).not.toHaveProperty('previous_rsi')
    expect(matchesScanPreset(row, 'oversold')).toBe(true)
  })
})
