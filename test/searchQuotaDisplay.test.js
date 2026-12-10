import { describe, expect, it } from 'vitest'
import { decideTickerSearch } from '../src/hooks/useSearchQuota.js'

describe('ticker search allowance', () => {
  const used = ['AAPL', 'NVDA', 'SPY', 'MSFT', 'AMD']

  it('uses one slot for a new ticker and stops at zero', () => {
    const firstFour = used.slice(0, 4)
    expect(decideTickerSearch(firstFour, '  amd  ')).toEqual({ ok: true, remaining: 0, searches: used })
    expect(firstFour).toHaveLength(4)
    expect(decideTickerSearch(used, 'MRVL')).toEqual({ ok: false, remaining: 0, searches: used })
  })

  it('allows reopening a counted ticker even at zero', () => {
    expect(decideTickerSearch(used, 'aapl')).toEqual({ ok: true, remaining: 0, searches: used })
  })

  it('shows five at the start of a new day and leaves Pro uncapped', () => {
    expect(decideTickerSearch([], '').remaining).toBe(5)
    expect(decideTickerSearch(used, 'MRVL', true)).toEqual({ ok: true, remaining: Infinity, searches: used })
  })
})
