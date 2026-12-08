import { afterEach, describe, expect, it, vi } from 'vitest'
import { earningsReaction, loadEarningsReactions, reportedEarnings } from '../lib/earningsReactions.js'
import handler from '../api/insights.js'

const report = { symbol: 'NVDA', date: '2026-11-25', hour: 'amc', epsActual: 0, epsEstimate: -0.12, revenueActual: 5e9, revenueEstimate: 4.8e9 }
const spy = new Map([['2026-11-24', 100], ['2026-11-25', 101], ['2026-11-27', 103], ['2026-11-30', 104]])
const stock = new Map([['2026-11-24', 100], ['2026-11-25', 102], ['2026-11-27', 110], ['2026-11-30', 111]])

describe('watchlist earnings reactions', () => {
  it('uses actual regular sessions and skips Thanksgiving for an after-close report', () => {
    const result = earningsReaction(report, stock, spy, '2026-12-01')
    expect(result).toMatchObject({ status: 'ready', baselineDate: '2026-11-25', sessionDate: '2026-11-27' })
    expect(result.stockPct).toBeCloseTo(7.8431)
    expect(result.spyPct).toBeCloseTo(1.9802)
    expect(result.differencePp).toBeCloseTo(5.8629)
  })

  it.each(['bmo', 'dmh'])('uses same-day regular close for %s', hour => {
    expect(earningsReaction({ ...report, hour }, stock, spy, '2026-12-01')).toMatchObject({
      status: 'ready', baselineDate: '2026-11-24', sessionDate: '2026-11-25',
    })
  })

  it('never skips a missing stock session, estimates release timing, or uses a partial current bar', () => {
    expect(earningsReaction(report, new Map([['2026-11-25', 102], ['2026-11-30', 111]]), spy, '2026-12-01')).toEqual({ status: 'unavailable' })
    expect(earningsReaction({ ...report, hour: null }, stock, spy, '2026-12-01')).toEqual({ status: 'timing-unknown' })
    expect(earningsReaction(report, stock, spy, '2026-11-27')).toEqual({ status: 'pending' })
  })

  it('filters the watchlist and report dates and preserves legitimate zero EPS and null estimates', () => {
    expect(reportedEarnings([
      { ...report, epsEstimate: null },
      { ...report, symbol: 'ABC' },
      { ...report, date: '2026-12-02' },
      { ...report, date: '2026-11-18', epsActual: null, revenueActual: 0 },
      { ...report, date: '2026-11-17' },
    ], ['NVDA'], { from: '2026-11-01', to: '2026-12-01' })).toEqual([{ ...report, epsEstimate: null }])
  })

  it('bounds lookups and preserves reports if the price feed is unavailable', async () => {
    const calendar = vi.fn(async () => ['NVDA', 'AMD', 'MRVL', 'INTC', 'ARM', 'TSM'].map(symbol => ({ ...report, symbol })))
    const closes = vi.fn(async symbol => {
      if (symbol === 'SPY') return spy
      throw new Error('Provider unavailable')
    })
    const result = await loadEarningsReactions(['NVDA', 'AMD', 'MRVL', 'INTC', 'ARM', 'TSM'], 'unused', {
      now: new Date('2026-12-01T18:00:00Z'), calendar, closes,
    })
    expect(calendar).toHaveBeenCalledOnce()
    expect(closes).toHaveBeenCalledTimes(5)
    expect(closes.mock.calls.filter(([symbol]) => symbol === 'SPY')).toHaveLength(1)
    expect(result.cards.map(card => card.reaction.status)).toEqual(Array(4).fill('unavailable'))
    expect(result.omitted).toBe(2)
  })

  it('does not query price data for a newly released report awaiting a settled close', async () => {
    const closes = vi.fn()
    const result = await loadEarningsReactions(['NVDA'], 'unused', {
      now: new Date('2026-11-26T02:00:00Z'), calendar: async () => [report], closes,
    })
    expect(result.cards[0].reaction.status).toBe('pending')
    expect(closes).not.toHaveBeenCalled()
  })
})

describe('earnings reactions route', () => {
  function call(query, method = 'GET') {
    const res = { status: vi.fn().mockReturnThis(), setHeader: vi.fn(), end: vi.fn(), json: vi.fn() }
    return Promise.resolve(handler({ query: { kind: 'earnings-reactions', ...query }, method, headers: {} }, res)).then(() => res)
  }
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
  it('rejects malformed lists and wrong methods', async () => {
    expect((await call({ symbols: 'NVD[A' })).status).toHaveBeenCalledWith(400)
    expect((await call({ symbols: 'NVDA' }, 'POST')).status).toHaveBeenCalledWith(405)
  })
  it('serves empty calendar results without touching Supabase and keeps watchlist responses private', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'server-test-only')
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ earningsCalendar: [] }) }))
    vi.stubGlobal('fetch', fetch)
    const response = await call({ symbols: 'NVDA' })
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ cards: [] }))
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, max-age=120')
    expect(fetch).toHaveBeenCalledOnce()
    const [url, options] = fetch.mock.calls[0]
    expect(new URL(url).hostname).toBe('finnhub.io')
    expect(url.searchParams.has('token')).toBe(false)
    expect(options.headers['X-Finnhub-Token']).toBe('server-test-only')
  })
})
