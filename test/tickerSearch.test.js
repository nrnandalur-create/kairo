import { afterEach, describe, expect, it, vi } from 'vitest'
import search from '../api/search.js'
import { indexSymbol, getTickerProfile } from '../src/data/tickerProfiles.js'
import { tickerHoldings } from '../src/data/tickerHoldings.js'
import { makeReq, makeRes } from './helpers.js'

async function lookup(query) {
  const res = makeRes()
  await search(makeReq({ method: 'GET', query }), res)
  return res
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('instrument search', () => {
  it('finds NVDA by ticker with its type and plain-English description', async () => {
    expect((await lookup({ q: 'nvda' })).body.results[0]).toMatchObject({
      symbol: 'NVDA', type: 'Stock', blurb: expect.stringContaining('AI data centers'),
    })
  })

  it('puts the benchmark before matching ETFs, even without an API key', async () => {
    vi.stubEnv('FINNHUB_API_KEY', '')
    const results = (await lookup({ q: 'S&P 500' })).body.results
    expect(results[0]).toMatchObject({ symbol: '^GSPC', type: 'Index' })
    expect(results).toContainEqual(expect.objectContaining({ symbol: 'SPY', type: 'ETF' }))
    expect(indexSymbol(' spx ')).toBe('^GSPC')
    expect(indexSymbol('nasdaq 100')).toBe('^NDX')
    expect(indexSymbol('QQQ')).toBeNull()
  })

  it('uses the local industry for less common S&P 500 stocks', async () => {
    vi.stubEnv('FINNHUB_API_KEY', '')
    expect((await lookup({ q: 'Agilent' })).body.results[0]).toMatchObject({ symbol: 'A', type: 'Stock', blurb: expect.stringContaining('Life Sciences') })
  })

  it('preserves supported remote ETFs and class shares without duplicating local rows', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'fake')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: [
      { type: 'ETF', symbol: 'TLT', description: 'iShares 20+ Year Treasury Bond ETF' },
      { type: 'Common Stock', symbol: 'BRK-B', displaySymbol: 'BRK.B', description: 'Berkshire Hathaway' },
      { type: 'Common Stock', symbol: 'INVALID-FOREIGN', description: 'Skip' },
    ] }))))
    const results = (await lookup({ q: 'unlisted name' })).body.results
    expect(results.map(r => [r.symbol, r.type])).toEqual([['TLT', 'ETF'], ['BRK.B', 'Stock']])
  })

  it('does not widen the overview endpoint to arbitrary index or foreign symbols', async () => {
    expect((await lookup({ action: 'overview', symbol: '^UNKNOWN' })).statusCode).toBe(400)
    expect((await lookup({ action: 'overview', symbol: 'NVDA' })).body.profile).toEqual(getTickerProfile('NVDA'))
  })

  it('keeps valid, date-stamped, ticker-specific snapshots', () => {
    for (const [symbol, data] of Object.entries(tickerHoldings)) {
      expect(['Index', 'ETF']).toContain(getTickerProfile(symbol).type)
      expect(data.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(data.rows.every(x => x.name && x.weight > 0)).toBe(true)
      expect(data.rows.reduce((sum, x) => sum + x.weight, 0)).toBeLessThan(100)
      expect(data.rows.map(x => x.weight)).toEqual(data.rows.map(x => x.weight).sort((a,b) => b-a))
    }
    expect(tickerHoldings.SPY.rows[0].weight).not.toBe(tickerHoldings['^GSPC'].rows[0].weight)
    expect(tickerHoldings.QQQ.rows[0].weight).not.toBe(tickerHoldings.QQQM.rows[0].weight)
  })
})
