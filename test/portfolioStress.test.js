import { describe, expect, it } from 'vitest'
import { ALL_HOLDINGS, SEMICONDUCTORS, calculateStress, parseShock, stressGroups } from '../src/utils/portfolioStress.js'

const holdings = [
  { ticker: 'AMD', value: 200, sector: 'Information Technology', subIndustry: 'Semiconductors' },
  { ticker: 'NVDA', value: 500, sector: 'Information Technology', subIndustry: 'Semiconductors' },
  { ticker: 'UNH', value: 100, sector: 'Health Care', subIndustry: 'Managed Health Care' },
  { ticker: 'ASML', value: 200 },
  { ticker: 'MRVL', value: null, sector: 'Information Technology', subIndustry: 'Semiconductors' },
]

describe('portfolio stress scenarios', () => {
  it('does not turn an empty or impossible shock into a value', () => {
    expect(['', ' ', 'NaN', 'Infinity', '-101', '101'].map(parseShock)).toEqual(Array(6).fill(null))
    expect(parseShock('-100')).toBe(-100)
    expect(parseShock('0')).toBe(0)
    expect(parseShock('12.5')).toBe(12.5)
    expect(calculateStress(holdings, ALL_HOLDINGS, null)).toBeNull()
  })
  it('shocks all priced holdings, including unclassified positions', () => {
    const result = calculateStress(holdings, ALL_HOLDINGS, -10)
    expect(result).toMatchObject({ base: 1000, impact: -100, impactPct: -10, modeledValue: 900, pricedCount: 4, unclassified: [] })
    expect(result.missingPrices.map(h => h.ticker)).toEqual(['MRVL'])
    expect(result.contributions.map(h => h.impact)).toEqual([-50, -20, -20, -10])
  })
  it('shocks only the chosen industry and shows missing classification', () => {
    const result = calculateStress(holdings, SEMICONDUCTORS, -10)
    expect(result).toMatchObject({ base: 1000, impact: -70, modeledValue: 930 })
    expect(result.impactPct).toBeCloseTo(-7)
    expect(result.unclassified.map(h => h.ticker)).toEqual(['ASML'])
    expect(result.contributions.map(h => h.ticker)).toEqual(['NVDA', 'AMD'])
  })
  it('allows a positive move in one sector and keeps all others flat', () => {
    const result = calculateStress(holdings, 'sector:Health Care', 15)
    expect(result).toMatchObject({ impact: 15, impactPct: 1.5, modeledValue: 1015 })
    expect(result.contributions[0].ticker).toBe('UNH')
  })
  it('offers only known portfolio sectors and does not infer groups for unknowns', () => {
    expect(stressGroups(holdings).map(g => g.id)).toEqual([
      ALL_HOLDINGS, SEMICONDUCTORS, 'sector:Health Care', 'sector:Information Technology',
    ])
    expect(stressGroups([{ ticker: 'SPY', value: 50 }]).map(g => g.id)).toEqual([ALL_HOLDINGS])
  })
  it('distinguishes an unavailable quote from a modeled zero', () => {
    const result = calculateStress([{ ticker: 'MRVL', value: null }], ALL_HOLDINGS, -10)
    expect(result).toMatchObject({ base: 0, impactPct: null, contributions: [], pricedCount: 0 })
    expect(calculateStress(holdings, ALL_HOLDINGS, 0).contributions).toHaveLength(4)
  })
})
