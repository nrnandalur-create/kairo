import { useId, useState } from 'react'
import sp500 from '../data/sp500.json'
import { ALL_HOLDINGS, calculateStress, parseShock, stressGroups } from '../utils/portfolioStress'

const classifications = new Map(sp500.map(company => [company.ticker.replaceAll('-', '.'), company]))
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const fieldStyle = 'min-w-0 w-full rounded-lg border border-[var(--c-input-border)] bg-[var(--c-input-bg)] px-3 py-2 text-sm text-[var(--c-text)] outline-none focus:border-[#22B585]'

function signedMoney(n) {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${dollars.format(Math.abs(n))}`
}

function signedPercent(n) {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}%`
}

function tickerList(holdings) {
  return [...new Set(holdings.map(h => h.ticker))].join(', ')
}

export default function PortfolioStressTest({ holdings }) {
  const titleId = useId()
  const scopeId = useId()
  const shockId = useId()
  const helpId = useId()
  const [target, setTarget] = useState(ALL_HOLDINGS)
  const [input, setInput] = useState('-10')
  const classified = holdings.map(h => ({
    ...h,
    sector: classifications.get(h.ticker)?.sector,
    subIndustry: classifications.get(h.ticker)?.subIndustry,
  }))
  const groups = stressGroups(classified)
  const shock = parseShock(input)
  const scenario = calculateStress(classified, target, shock)
  const partial = scenario && (scenario.missingPrices.length > 0 || scenario.unclassified.length > 0)
  const tone = scenario?.impact > 0 ? 'text-[var(--k-up)]' : scenario?.impact < 0 ? 'text-[var(--k-down)]' : 'text-[var(--c-text)]'

  return (
    <section aria-labelledby={titleId} className="glass-card rounded-xl border border-[var(--c-border)] p-4 sm:p-5 flex flex-col gap-4">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--c-text-faint)]">Scenario analysis</p>
        <h2 id={titleId} className="mt-1 text-lg font-bold text-[var(--c-text-strong)]">Portfolio Stress Test</h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--c-text-faint)]">Model a one-time price move. It’s a hypothetical calculation, not a prediction.</p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
        <div>
          <label htmlFor={scopeId} className="mb-1 block text-xs font-semibold text-[var(--c-text)]">Apply shock to</label>
          <select id={scopeId} value={target} onChange={e => setTarget(e.target.value)} className={fieldStyle}>
            {groups.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={shockId} className="mb-1 block text-xs font-semibold text-[var(--c-text)]">Price shock (%)</label>
          <input
            id={shockId} type="number" min="-100" max="100" step="any"
            aria-describedby={shock === null ? helpId : undefined} aria-invalid={shock === null}
            value={input} onChange={e => setInput(e.target.value)} className={fieldStyle}
          />
        </div>
      </div>

      {shock === null && <p id={helpId} className="text-xs text-[var(--k-down)]">Enter a percentage from −100 to 100.</p>}
      {scenario && (
        <>
          <div aria-live="polite">
            {scenario.base === 0 || scenario.contributions.length === 0 ? (
              <p className="text-xs text-[var(--c-text-faint)]">No usable prices for holdings in this scenario. An impact can’t be calculated.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-[var(--c-input-bg)] p-3">
                  <span className="block text-xs font-semibold text-[var(--c-text-faint)]">{partial ? 'Partial impact' : 'Estimated impact'}</span>
                  <span className={`block text-base font-bold tabular-nums [overflow-wrap:anywhere] ${tone}`}>{signedMoney(scenario.impact)}</span>
                  <span className="text-xs text-[var(--c-text-faint)]">{signedPercent(scenario.impactPct)} of priced value</span>
                </div>
                <div className="rounded-lg bg-[var(--c-input-bg)] p-3">
                  <span className="block text-xs font-semibold text-[var(--c-text-faint)]">Modeled value</span>
                  <span className="block text-base font-bold tabular-nums text-[var(--c-text)] [overflow-wrap:anywhere]">{dollars.format(scenario.modeledValue)}</span>
                  <span className="text-xs text-[var(--c-text-faint)]">From {dollars.format(scenario.base)} priced</span>
                </div>
              </div>
            )}
          </div>
          {(scenario.missingPrices.length > 0 || scenario.unclassified.length > 0) && (
            <div className="rounded-lg border border-[var(--c-border)] px-3 py-2 text-xs leading-relaxed text-[var(--c-text-faint)]">
              <p className="font-semibold text-[var(--c-text)]">{scenario.pricedCount} of {holdings.length} positions priced</p>
              {scenario.missingPrices.length > 0 && <p>No usable quote; excluded from the impact and base: {tickerList(scenario.missingPrices)}.</p>}
              {scenario.unclassified.length > 0 && <p>No classification in Kairo’s S&amp;P 500 data; held flat, not included in the shock: {tickerList(scenario.unclassified)}.</p>}
            </div>
          )}
          {scenario.contributions.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-[var(--c-text)]">Holdings driving the change</h3>
              <ul className="mt-1 divide-y divide-[var(--c-border)]">
                {scenario.contributions.map((holding, i) => (
                  <li key={`${holding.ticker}:${i}`} className="flex flex-wrap items-center justify-between gap-x-3 py-2 text-xs">
                    <span className="font-bold text-[var(--c-text)]">{holding.ticker}</span>
                    <span className="ml-auto tabular-nums text-[var(--c-text-faint)]">{dollars.format(holding.value)} × {signedPercent(shock)}</span>
                    <span className={`font-bold tabular-nums ${tone}`}>{signedMoney(holding.impact)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <p className="border-t border-[var(--c-border)] pt-3 text-xs leading-relaxed text-[var(--c-text-faint)]">
        Uses the quoted prices from this analysis and keeps every other priced position flat. No correlation, taxes, fees, or fund look-through.
      </p>
    </section>
  )
}
