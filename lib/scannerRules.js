export const SCANNER_FIELDS = Object.freeze({
  rsi: { label: 'RSI (14)', min: 0, max: 100, step: 1, suggested: 30 },
  price: { label: 'Closing price', min: 0, max: 10000000, step: .01, suggested: 10, unit: '$' },
  relativeVolume: { label: 'Relative volume (20d)', min: 0, max: 10000, step: .1, suggested: 1.5, unit: '×' },
  dollarVolume: { label: 'Avg. dollar volume (20d)', min: 0, max: 1000000000000, step: 1000, suggested: 20000000, unit: '$' },
  aboveSma20: { label: 'Distance from 20-day MA', min: -100, max: 10000, step: .1, suggested: 0, unit: '%' },
  aboveSma50: { label: 'Distance from 50-day MA', min: -100, max: 10000, step: .1, suggested: 0, unit: '%' },
  belowHigh: { label: 'Below 20-day closing high', min: 0, max: 100, step: .1, suggested: 5, unit: '%' },
  change: { label: '1-day close change', min: -100, max: 10000, step: .1, suggested: 0, unit: '%' },
  bollinger: { label: 'Bollinger Band position', min: 0, max: 100, step: 1, suggested: 25, unit: '%' },
})
export const MAX_RULES = 8
export const ALL_OPERATORS = { gte: '≥', lte: '≤' }
export const DEFAULT_OPERATOR = { rsi: 'lte', belowHigh: 'lte', bollinger: 'lte' }

export function parseRule(rule) {
  if (!rule || !Object.hasOwn(SCANNER_FIELDS, rule.field) || !Object.hasOwn(ALL_OPERATORS, rule.op)) return null
  if (typeof rule.value !== 'number' && (typeof rule.value !== 'string' || !rule.value.trim())) return null
  const value = Number(rule.value)
  const { min, max } = SCANNER_FIELDS[rule.field]
  return Number.isFinite(value) && value >= min && value <= max ? { field: rule.field, op: rule.op, value } : null
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
export function formatMetric(field, value) {
  if (!Number.isFinite(value)) return 'Unavailable'
  if (field === 'price') return '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (field === 'dollarVolume') return '$' + compact.format(value)
  return plain.format(value) + (SCANNER_FIELDS[field]?.unit ?? '')
}

export function evaluateScannerRow(row, { setup, rules, earningsOnly, scheduled }) {
  const reasons = []
  let missing = false
  let mismatch = false
  if (setup === 'oversold') {
    if (!Number.isFinite(row.rsi)) missing = true
    else if (row.rsi > 30) mismatch = true
    else reasons.push(`RSI (14) ${formatMetric('rsi', row.rsi)} ≤ 30`)
  } else if (setup === 'rebounding') {
    if (![row.previous_rsi, row.rsi, row.previous_price, row.price].every(Number.isFinite)) missing = true
    else if (row.previous_rsi > 30 || row.rsi <= row.previous_rsi || row.price <= row.previous_price) mismatch = true
    else reasons.push(`RSI rose from ${row.previous_rsi} (≤ 30) to ${row.rsi}; close rose from ${formatMetric('price', row.previous_price)} to ${formatMetric('price', row.price)}`)
  }
  for (const rule of rules) {
    const value = row[rule.field]
    if (!Number.isFinite(value)) { missing = true; continue }
    if (!(rule.op === 'gte' ? value >= rule.value : value <= rule.value)) { mismatch = true; continue }
    const formatted = formatMetric(rule.field, value)
    const threshold = formatMetric(rule.field, rule.value)
    // Near a threshold, avoid displaying two rounded values as if they were the same.
    const shown = formatted === threshold && value !== rule.value && rule.field !== 'dollarVolume'
      ? Number(value.toPrecision(9)).toString() + (SCANNER_FIELDS[rule.field].unit || '') : formatted
    reasons.push(`${SCANNER_FIELDS[rule.field].label}: ${shown} ${ALL_OPERATORS[rule.op]} ${threshold}`)
  }
  if (earningsOnly) {
    if (scheduled === null) missing = true
    else if (scheduled.has(row.ticker)) mismatch = true
    else reasons.push('No earnings listed in the next 7 calendar days')
  }
  return { match: !missing && !mismatch, missing: missing && !mismatch, reasons }
}
