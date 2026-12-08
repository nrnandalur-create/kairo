import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeReq, makeRes } from './helpers.js'
import { earningsWindow, selectWatchlistBriefing } from '../src/utils/watchlistBriefing.js'
import { fetchWatchlistQuotes } from '../src/services/watchlistQuotes.js'
import handler from '../api/quotes.js'

const now = new Date('2026-12-08T02:00:00Z')

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Home watchlist briefing', () => {
  it('uses the New York market date across UTC midnight', () => {
    expect(earningsWindow(now)).toEqual({ from: '2026-12-07', through: '2026-12-20' })
  })

  it('shows only saved tickers and ranks price moves by absolute daily change', () => {
    const saved = [{ ticker: 'AMD' }, { ticker: 'NVDA' }, { ticker: 'SPY' }]
    const quotes = [
      { symbol: 'AMD', price: 100, changePct: 2 },
      { symbol: 'NVDA', price: 100, changePct: -4 },
      { symbol: 'SPY', price: 0, changePct: 0 },
      { symbol: 'AAPL', price: 100, changePct: 12 },
    ]
    const calendar = {
      through: '2026-12-20',
      earnings: [
        { symbol: 'AMD', date: '2026-12-19' },
        { symbol: 'AMD', date: '2026-12-09' },
        { symbol: 'NVDA', date: '2026-12-06' },
        { symbol: 'NVDA', date: '2026-12-07' },
        { symbol: 'SPY', date: '2026-12-21' },
        { symbol: 'AAPL', date: '2026-12-08' },
      ],
    }
    const { movers, earnings } = selectWatchlistBriefing(saved, quotes, calendar, now)
    expect(movers.map(row => row.symbol)).toEqual(['NVDA', 'AMD'])
    expect(earnings.map(row => [row.symbol, row.date])).toEqual([['NVDA', '2026-12-07'], ['AMD', '2026-12-09']])
  })

  it('distinguishes threshold hits from past triggers and handles unavailable quotes', () => {
    const saved = [
      { ticker: 'ABV', alert_price: '42', alert_direction: 'above' },
      { ticker: 'BEL', alert_price: 12, alert_direction: 'below' },
      { ticker: 'OLD', alert_price: 2, alert_direction: 'below', last_fired_at: '2026-11-28T18:00:00Z' },
      { ticker: 'HIT', alert_price: 15, alert_direction: 'above', last_fired_at: '2026-12-04T18:00:00Z' },
      { ticker: 'BAD', alert_price: 99, alert_direction: 'below' },
    ]
    const quotes = [
      { symbol: 'ABV', price: 42 },
      { symbol: 'BEL', price: 12 },
      { symbol: 'HIT', price: 14 },
      { symbol: 'BAD', price: 0 },
    ]
    const { alerts, unavailableAlertCount } = selectWatchlistBriefing(saved, quotes, null, now)
    expect(alerts.map(row => [row.symbol, row.met])).toEqual([['ABV', true], ['BEL', true], ['HIT', false]])
    expect(unavailableAlertCount).toBe(2)
  })

  it('splits large watchlists into quote batches and retains successful batches', async () => {
    const response = { ok: true, json: async () => ({ quotes: [{ symbol: 'LAST', price: 20 }] }) }
    const fetch = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(response)
    vi.stubGlobal('fetch', fetch)
    const symbols = Array.from({ length: 20 }, (_, i) => `A${String.fromCharCode(65 + i)}`).concat('LAST')
    expect(await fetchWatchlistQuotes(symbols)).toEqual([{ symbol: 'LAST', price: 20 }])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(new URL(fetch.mock.calls[0][0], 'https://example.test').searchParams.get('symbols').split(',')).toHaveLength(20)
  })
})

describe('watchlist earnings feed', () => {
  it('queries the bounded shared calendar and returns only necessary fields', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    vi.stubEnv('FINNHUB_API_KEY', 'fixture')
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ earningsCalendar: [
        { symbol: 'NVDA', date: '2026-12-08', hour: 'amc', epsEstimate: 2 },
        { symbol: 'AAPL', date: '2026-12-21', hour: 'bmo' },
        { symbol: 'INVALID/TICKER', date: '2026-12-08' },
      ] }),
    })
    vi.stubGlobal('fetch', fetch)
    const res = makeRes()
    await handler(makeReq({ method: 'GET', query: { action: 'earnings' } }), res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({
      from: '2026-12-07', through: '2026-12-20',
      earnings: [{ symbol: 'NVDA', date: '2026-12-08', hour: 'amc' }],
    })
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0][0].searchParams.get('to')).toBe('2026-12-20')
  })

  it('does not report provider errors as an empty calendar', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'fixture')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    const res = makeRes()
    await handler(makeReq({ method: 'GET', query: { action: 'earnings' } }), res)
    expect(res.statusCode).toBe(502)
    expect(res.body).not.toHaveProperty('earnings')
  })
})
