import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeReq, makeRes } from './helpers.js'

const mocks = vi.hoisted(() => ({ trackPage: vi.fn(), chart: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      select: columns => {
        const query = {
          order: () => query,
          range: (start, end) => mocks.trackPage(columns, start, end),
        }
        return query
      },
    }),
  }),
}))
vi.mock('yahoo-finance2', () => ({ default: class { chart = mocks.chart } }))
import handler from '../api/insights.js'

const observation = {
  verdict: 'BUY', confidence: 85, price: 100, price_at_5d: 110,
  viewed_at: '2026-11-02T16:00:00Z', market_date_at_5d: '2026-11-09',
}
const query = { kind: 'track-record' }

beforeEach(() => {
  vi.resetAllMocks()
  mocks.trackPage.mockResolvedValue({ data: [observation] })
  mocks.chart.mockResolvedValue({ quotes: [
    { date: new Date('2026-11-02T14:30:00Z'), close: 500 },
    { date: new Date('2026-11-09T14:30:00Z'), close: 510 },
  ] })
})

describe('/api/insights?kind=track-record', () => {
  it('returns the SPY result and both counts through the public route', async () => {
    const res = makeRes()
    await handler(makeReq({ query }), res)
    expect(mocks.chart).toHaveBeenCalledWith('SPY', expect.objectContaining({ interval: '1d' }), expect.any(Object))
    expect(res.body.overall.d5).toMatchObject({
      count: 1, avgReturn: 10,
      benchmark: { count: 1, avgReturn: 2, stockAvgReturn: 10, excessReturn: 8 },
    })
  })

  it('preserves stock data during SPY outage', async () => {
    mocks.chart.mockRejectedValue(new Error('provider unavailable'))
    const res = makeRes()
    await handler(makeReq({ query }), res)
    expect(res.body.spyUnavailable).toBe(true)
    expect(res.body.overall.d5).toMatchObject({ count: 1, benchmark: { count: 0, avgReturn: null } })
  })

  it('reads old schema gracefully and does not request a guessed benchmark', async () => {
    const { market_date_at_5d: ignored, ...legacy } = observation
    expect(ignored).toBeTruthy()
    mocks.trackPage.mockResolvedValueOnce({ error: { code: '42703' } }).mockResolvedValueOnce({ data: [legacy] })
    const res = makeRes()
    await handler(makeReq({ query }), res)
    expect(res.body.overall.d5).toMatchObject({ count: 1, benchmark: { count: 0, avgReturn: null } })
    expect(mocks.chart).not.toHaveBeenCalled()
  })
})
