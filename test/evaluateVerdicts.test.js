import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeReq, makeRes } from './helpers.js'

const db = vi.hoisted(() => ({ pending: vi.fn(), write: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      select: () => {
        const query = {
          is: column => { query.column = column; return query },
          gte: () => query,
          lte: () => query,
          limit: () => db.pending(query.column),
        }
        return query
      },
      update: patch => ({
        eq: (_idKey, id) => ({ is: () => db.write(id, patch) }),
      }),
    }),
  }),
}))

let evaluate
const stamp = '2026-12-04T22:00:00.000Z'
const todayQuote = Date.parse('2026-12-04T21:00:00Z') / 1000
beforeEach(async () => {
  vi.resetModules()
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date(stamp))
  vi.stubEnv('FINNHUB_API_KEY', 'mock-only')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ c: 104, t: todayQuote }) }))
  db.pending.mockImplementation(async column => ({
    data: column === 'price_at_5d' || column === 'price_at_30d' ? [{ id: column, ticker: 'ABC' }] : [],
  }))
  db.write.mockResolvedValue({})
  evaluate = (await import('../lib/jobs/evaluateVerdicts.js')).default
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('verdict evaluation dates', () => {
  it('saves each horizon quote date and deduplicates same-ticker provider calls', async () => {
    const res = makeRes()
    await evaluate(makeReq(), res)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(res.body.evaluated).toBe(2)
    expect(db.write.mock.calls).toEqual([
      ['price_at_5d', { price_at_5d: 104, evaluated_at: stamp, market_date_at_5d: '2026-12-04' }],
      ['price_at_30d', { price_at_30d: 104, evaluated_at: stamp, market_date_at_30d: '2026-12-04' }],
    ])
  })

  it('does not stamp a prior-session quote as a fresh outcome', async () => {
    fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ c: 104, t: todayQuote - 86400 }) })
    const res = makeRes()
    await evaluate(makeReq(), res)
    expect(db.write).not.toHaveBeenCalled()
    expect(res.body.evaluated).toBe(0)
  })

  it('keeps prior-schema prices working without inventing dates', async () => {
    db.write.mockResolvedValueOnce({ error: { code: 'PGRST204' } })
    const res = makeRes()
    await evaluate(makeReq(), res)
    expect(res.body.evaluated).toBe(2)
    expect(db.write.mock.calls.slice(1)).toEqual([
      ['price_at_5d', { price_at_5d: 104, evaluated_at: stamp }],
      ['price_at_30d', { price_at_30d: 104, evaluated_at: stamp }],
    ])
  })
})
