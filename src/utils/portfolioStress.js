export const ALL_HOLDINGS = 'all'
export const SEMICONDUCTORS = 'industry:semiconductors'

export function groupMatches(holding, target) {
  if (target === ALL_HOLDINGS) return true
  if (target === SEMICONDUCTORS) return /^(Semiconductors|Semiconductor Materials & Equipment)$/i.test(holding.subIndustry ?? '')
  return !!holding.sector && target === `sector:${holding.sector}`
}

export function stressGroups(holdings) {
  const sectors = [...new Set(holdings.map(h => h.sector).filter(Boolean))].sort()
  return [
    { id: ALL_HOLDINGS, label: 'All holdings' },
    ...(holdings.some(h => groupMatches(h, SEMICONDUCTORS)) ? [{ id: SEMICONDUCTORS, label: 'Semiconductors & equipment' }] : []),
    ...sectors.map(sector => ({ id: `sector:${sector}`, label: sector })),
  ]
}

export function parseShock(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const shock = Number(value)
  return Number.isFinite(shock) && shock >= -100 && shock <= 100 ? shock : null
}

export function calculateStress(holdings, target, shock) {
  if (!Number.isFinite(shock) || shock < -100 || shock > 100) return null
  const priced = holdings.filter(h => Number.isFinite(h.value) && h.value > 0)
  const missingPrices = holdings.filter(h => !Number.isFinite(h.value) || h.value <= 0)
  const unclassified = target === ALL_HOLDINGS ? [] : priced.filter(h =>
    target === SEMICONDUCTORS ? !h.subIndustry : !h.sector,
  )
  const base = priced.reduce((sum, holding) => sum + holding.value, 0)
  const contributions = priced.filter(h => groupMatches(h, target)).map(h => ({
    ...h,
    impact: h.value * (shock / 100),
  })).sort((a, b) => b.value - a.value || a.ticker.localeCompare(b.ticker))
  const impact = contributions.reduce((sum, holding) => sum + holding.impact, 0)
  return {
    base,
    impact,
    impactPct: base > 0 ? impact / base * 100 : null,
    modeledValue: base + impact,
    pricedCount: priced.length,
    missingPrices,
    unclassified,
    contributions,
  }
}
