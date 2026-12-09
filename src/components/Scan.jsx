import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SCAN_FILTERS, SEMICONDUCTOR_TICKERS } from '../../lib/savedScanFilters.js'
import { ALL_OPERATORS, DEFAULT_OPERATOR, evaluateScannerRow, formatMetric, MAX_RULES, parseRule, SCANNER_FIELDS } from '../../lib/scannerRules.js'
import { readScannerSnapshot, runScanner } from '../services/scanner'
import SavedScansPanel from './SavedScansPanel'
import ScannerQuickView from './ScannerQuickView'
import { supabase } from '../lib/supabase'

const button = 'k-scan-button'
const input = 'k-scan-input'
const label = 'text-xs font-medium text-[var(--c-text-muted)]'
const panel = 'k-scan-section'
const dateFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const dateLabel = iso => dateFmt.format(new Date(iso + 'T12:00:00Z'))
const marketDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const setups = [
  { id: 'oversold', name: 'Oversold', desc: 'RSI is 30 or lower at the latest completed close.' },
  { id: 'rebounding', name: 'Oversold + Rebounding', desc: 'RSI was 30 or lower, then both RSI and price rose at the next close.' },
  { id: 'any', name: 'Custom', desc: 'Build a screen with your own rules. All enabled rules have to match.' },
]
const semiconductorSet = new Set(SEMICONDUCTOR_TICKERS)
const storageKey = id => `kairo_scanner_recipes_v1:${id ?? 'guest'}`

function loadRecipes(id) {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(id)))
    return Array.isArray(data) ? data.filter(x => typeof x?.name === 'string' && setups.some(s => s.id === x.setup) &&
      Array.isArray(x.rules) && x.rules.length <= MAX_RULES && x.rules.every(parseRule)).slice(0, 25) : []
  } catch { return [] }
}

function Sparkline({ values }) {
  if (!Array.isArray(values) || values.length < 2 || !values.every(Number.isFinite)) return null
  const lo = Math.min(...values), hi = Math.max(...values)
  const points = values.map((v, i) => `${2 + 92 * i / (values.length - 1)},${hi === lo ? 12 : 22 - 20 * (v - lo) / (hi - lo)}`).join(' ')
  return <svg viewBox="0 0 96 24" width="96" height="24" role="img" aria-label="Last 20 completed closes"
    className="block max-w-full text-[var(--c-text-muted)]" preserveAspectRatio="none">
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
}

function RuleRow({ rule, index, update, remove }) {
  return <div className="k-scan-rule">
    <select aria-label={`Rule ${index + 1} metric`} value={rule.field} className={input} onChange={event => {
      const field = event.target.value
      update({ field, op: DEFAULT_OPERATOR[field] ?? 'gte', value: SCANNER_FIELDS[field].suggested })
    }}>
      {Object.entries(SCANNER_FIELDS).map(([key, meta]) => <option value={key} key={key}>{meta.label}</option>)}
    </select>
    <select aria-label={`Rule ${index + 1} comparison`} value={rule.op} className={input}
      onChange={e => update({ ...rule, op: e.target.value })}>
      {Object.entries(ALL_OPERATORS).map(([key, symbol]) => <option key={key} value={key}>{symbol}</option>)}
    </select>
    <input type="number" inputMode="decimal" step="any" min={SCANNER_FIELDS[rule.field].min} max={SCANNER_FIELDS[rule.field].max}
      aria-label={`Rule ${index + 1} threshold`} value={rule.value} className={input} onChange={e => update({ ...rule, value: e.target.value })} />
    <button type="button" aria-label={`Remove rule ${index + 1}`} onClick={remove}
      className={button + ' k-scan-remove-rule'}>×</button>
  </div>
}

async function readBasicSnapshot(signal) {
  // Instant fallback for users with a completed classic scan. No writes and
  // no pretending this older format contains volume or moving averages.
  const { data: job } = await supabase.from('scan_jobs')
    .select('id,scan_date,total').eq('status', 'done').order('started_at', { ascending: false }).limit(1).abortSignal(signal).maybeSingle()
  if (!job || signal.aborted) return null
  const { data } = await supabase.from('scan_results').select('*').eq('scan_date', job.scan_date).eq('job_id', job.id).abortSignal(signal)
  const counts = new Map()
  for (const row of data ?? []) if (row.candle_date) counts.set(row.candle_date, (counts.get(row.candle_date) ?? 0) + 1)
  const session = [...counts].sort(([a, n], [b, m]) => m - n || b.localeCompare(a))[0]?.[0]
  if (!session || !job.total) return null
  return { session, total: job.total, basic: true, rows: data.filter(x => x.candle_date === session).map(x => ({ ...x, name: x.company_name })) }
}

const narrowLayout = '(max-width: 1023px)'
const reduceMotion = '(prefers-reduced-motion: reduce)'

function ScannerChip({ children, onRemove }) {
  return onRemove
    ? <button type="button" className="k-scanner-chip" aria-label={`Remove filter: ${children}`} onClick={event => {
        const toolbar = event.currentTarget.closest('.k-scanner-toolbar')
        onRemove()
        toolbar?.querySelector('.k-scanner-count')?.focus({ preventScroll: true })
      }}>
        <span>{children}</span><span aria-hidden="true">×</span>
      </button>
    : <span className="k-scanner-chip">{children}</span>
}

function ScannerBoard({ open, onClose, onAnalyze, userId }) {
  const [setup, setSetup] = useState('oversold')
  const [sector, setSector] = useState('')
  const [rules, setRules] = useState([])
  const [earningsOnly, setEarningsOnly] = useState(false)
  const [snapshot, setSnapshot] = useState(readScannerSnapshot)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [sort, setSort] = useState('rsi')
  const [recipes, setRecipes] = useState(() => loadRecipes(userId))
  const [name, setName] = useState('')
  const [recipeError, setRecipeError] = useState('')
  const [limit, setLimit] = useState(36)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [selected, setSelected] = useState(null)
  const [narrow, setNarrow] = useState(() => window.matchMedia(narrowLayout).matches)
  const activeScan = useRef(null)
  const touched = useRef(false)
  const closeRef = useRef(null)
  const filterToggleRef = useRef(null)
  const sectorInputRef = useRef(null)
  const scrollRef = useRef(null)
  const positions = useRef(null)
  const pendingRestore = useRef(false)
  const quickRef = useRef(null)
  const gridRef = useRef(null)
  const lastAnimatedInputs = useRef(null)
  const resultButtons = useRef(new Map())

  useEffect(() => {
    const media = window.matchMedia(narrowLayout)
    function update() { setNarrow(media.matches) }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [open])

  useEffect(() => {
    const prior = document.activeElement
    closeRef.current?.focus()
    const controller = new AbortController()
    if (!readScannerSnapshot()) void readBasicSnapshot(controller.signal).then(data => {
      if (!controller.signal.aborted && !touched.current && data) setSnapshot(data)
    }).catch(() => {})
    return () => {
      controller.abort()
      activeScan.current?.abort()
      if (prior instanceof HTMLElement && document.activeElement === document.body) prior.focus({ preventScroll: true })
    }
  }, [])

  async function refresh() {
    touched.current = true
    activeScan.current?.abort()
    const controller = new AbortController()
    activeScan.current = controller
    setError('')
    setProgress({ done: 0, total: 0 })
    try {
      const data = await runScanner(controller.signal, setProgress)
      if (!controller.signal.aborted) setSnapshot(data)
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message)
    } finally {
      if (!controller.signal.aborted) setProgress(null)
    }
  }

  const parsed = useMemo(() => rules.map(parseRule), [rules])
  const valid = parsed.every(Boolean)
  const matches = useMemo(() => {
    if (!snapshot || !valid) return { list: [], missing: 0, considered: 0 }
    const scheduled = snapshot.earnings?.from === marketDay() ? new Set(snapshot.earnings.symbols) : null
    const list = []
    // A changed earnings window is not comparable to a prior snapshot.
    const previous = !earningsOnly && snapshot.previous?.session < snapshot.session && snapshot.previous?.rows
      ? new Map(snapshot.previous.rows.map(row => [row.ticker, row])) : null
    let missing = 0, considered = 0
    for (const row of snapshot.rows) {
      if (sector && (sector === 'Semiconductors' ? !semiconductorSet.has(row.ticker) : row.sector !== sector)) continue
      considered++
      const result = evaluateScannerRow(row, { setup, rules: parsed, earningsOnly, scheduled })
      if (result.match) {
        const before = previous?.get(row.ticker)
        const beforeMatch = before && evaluateScannerRow(before, { setup, rules: parsed, earningsOnly: false, scheduled: null })
        list.push({ ...row, reasons: result.reasons, newSince: beforeMatch && !beforeMatch.match && !beforeMatch.missing ? snapshot.previous.session : null })
      }
      if (result.missing) missing++
    }
    const val = row => Number.isFinite(row[sort]) ? row[sort] : sort === 'rsi' ? Infinity : -Infinity
    list.sort((a, b) => (sort === 'rsi' ? val(a) - val(b) : val(b) - val(a)) || a.ticker.localeCompare(b.ticker))
    return { list, missing, considered }
  }, [snapshot, valid, sector, setup, parsed, earningsOnly, sort])

  const position = selected ? matches.list.findIndex(row => row.ticker === selected) : -1
  const inspected = position >= 0 ? matches.list[position] : null
  const inspectedTicker = inspected?.ticker

  useLayoutEffect(() => {
    if (!open) return
    if (inspectedTicker) {
      if (!narrow) resultButtons.current.get(inspectedTicker)?.scrollIntoView({ block: 'nearest' })
      if (quickRef.current) quickRef.current.scrollTop = 0
      quickRef.current?.querySelector('[data-scanner-quick-heading]')?.focus({ preventScroll: true })
      return
    }
    if (!pendingRestore.current) return
    pendingRestore.current = false
    const last = positions.current
    if (!last || !scrollRef.current) return
    scrollRef.current.scrollTop = last.top
    const trigger = resultButtons.current.get(last.ticker)
    ;(trigger ?? filterToggleRef.current ?? closeRef.current)?.focus({ preventScroll: true })
  }, [open, inspectedTicker, narrow])

  useEffect(() => {
    const inputs = [snapshot, setup, sector, parsed, earningsOnly, sort]
    const prior = lastAnimatedInputs.current
    lastAnimatedInputs.current = inputs
    if (!open || !prior || inputs.every((input, i) => input === prior[i]) ||
        window.matchMedia(reduceMotion).matches || !gridRef.current) return
    const animation = gridRef.current.animate?.([{ opacity: .68 }, { opacity: 1 }], { duration: 155, easing: 'ease-out' })
    return () => animation?.cancel()
  }, [open, snapshot, setup, sector, parsed, earningsOnly, sort])

  function inspect(ticker) {
    if (!inspected) positions.current = { top: scrollRef.current?.scrollTop ?? 0, ticker }
    if (!inspected) setFiltersOpen(false)
    setSelected(ticker)
  }

  function backToMatches() {
    pendingRestore.current = true
    setSelected(null)
  }

  function fullAnalysis(ticker) {
    backToMatches()
    onAnalyze(ticker.replace('-', '.'))
  }

  function jumpMatch(offset) {
    const next = matches.list[position + offset]
    if (!next) return
    if (position + offset >= limit) setLimit(current => current + 36)
    setSelected(next.ticker)
  }

  function toggleFilters() {
    if (filtersOpen) {
      setFiltersOpen(false)
      filterToggleRef.current?.focus({ preventScroll: true })
      scrollRef.current?.scrollTo({ top: 0 })
    } else {
      if (inspected) {
        pendingRestore.current = false
        setSelected(null)
      }
      setFiltersOpen(true)
      scrollRef.current?.scrollTo({ top: 0 })
      requestAnimationFrame(() => sectorInputRef.current?.focus({ preventScroll: true }))
    }
  }

  function removeRule(index) {
    setRules(current => current.filter((_, i) => i !== index))
    setLimit(36)
  }

  function apply(recipe) {
    setSetup(recipe.setup)
    setSector(recipe.sector ?? '')
    setRules(recipe.rules)
    setEarningsOnly(recipe.earningsOnly === true)
    setLimit(36)
  }

  function persist(next) {
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(next))
      setRecipes(next)
      setRecipeError('')
      return true
    } catch {
      setRecipeError('This browser couldn’t save the scan.')
      return false
    }
  }

  function save(event) {
    event.preventDefault()
    const title = name.trim()
    if (!valid || !title) return
    const previous = recipes.find(r => r.name.toLowerCase() === title.toLowerCase())
    if (!previous && recipes.length >= 25) { setRecipeError('This browser already has 25 custom scans. Delete one first.'); return }
    const recipe = { id: previous?.id ?? crypto.randomUUID(), name: title, setup, sector, rules: parsed, earningsOnly }
    if (persist([...recipes.filter(r => r.id !== recipe.id), recipe])) setName('')
  }

  const coverage = snapshot ? snapshot.total - snapshot.rows.length : 0
  const candidateEarnings = snapshot?.earnings?.from === marketDay()
  const emptyTitle = !valid ? 'Fix the highlighted rule values' : matches.missing && matches.missing === matches.considered
    ? 'Data unavailable for these rules' : 'No matches on this snapshot'
  return (
    <div hidden={!open} className={open ? "fixed inset-0 z-50 flex justify-end" : "hidden"}>
      <div className="absolute inset-0 bg-black/55" aria-hidden="true" onClick={onClose} />
      <section role="dialog" aria-modal="true" aria-labelledby="scanner-title" className="k-scanner-shell relative w-full max-w-[1240px] h-full min-h-0 flex flex-col border-l border-[var(--c-border)]"
        onKeyDown={event => {
          if (event.key === 'Escape') { event.stopPropagation(); if (inspected) backToMatches(); else onClose(); return }
          if (event.key !== 'Tab') return
          const nodes = [...event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], summary')]
            .filter(node => node.getClientRects().length && !node.closest('[inert]'))
          const first = nodes[0], last = nodes.at(-1)
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
        }}>
        <header className="k-scanner-header flex items-center justify-between shrink-0 gap-2 border-b border-[var(--c-border)]">
          <div className="k-dialog-heading">
            <h2 id="scanner-title">Stock Scanner</h2>
            <p>S&amp;P 500 <span aria-hidden="true">·</span> Daily close</p>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3">
            {progress ? <button className={button} type="button" onClick={() => { activeScan.current?.abort(); setProgress(null) }}>Cancel scan</button>
              : <button type="button" onClick={refresh} className="k-primary k-scan-primary">{snapshot ? 'Refresh scan' : 'Run scan'}</button>}
            <button ref={closeRef} type="button" className="k-close" aria-label="Close scanner" onClick={onClose}>×</button>
          </div>
        </header>
        <div className="k-scanner-workspace" data-inspecting={Boolean(inspected)}>
          <div ref={scrollRef} className="k-scanner-scroll" inert={narrow && inspected ? true : undefined}>
            <div className="k-scanner-toolbar">
              <div className="k-scanner-toolbar-head">
                <div className="k-scanner-summary">
                  <p className="k-scanner-count" tabIndex={-1} aria-live="polite">
                    {snapshot && valid ? `${matches.list.length} ${matches.list.length === 1 ? 'match' : 'matches'}` : 'Scan results'}
                  </p>
                  {snapshot && <p className="k-scanner-session"><time dateTime={snapshot.session}>{dateLabel(snapshot.session)}</time> close</p>}
                </div>
                <button ref={filterToggleRef} type="button" className={button + ' k-scanner-filter-toggle'} aria-controls="scanner-filter-builder"
                  aria-expanded={filtersOpen} onClick={toggleFilters}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path d="M2 4h12M4 8h8M6 12h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>{filtersOpen ? 'Hide filters' : 'Filters'}</button>
                <label className={label + ' k-scanner-sort'}>Sort
                  <select aria-label="Sort matches" className={input} value={sort} onChange={e => { setSort(e.target.value); setLimit(36) }}>
                    <option value="rsi">Lowest RSI</option><option value="relativeVolume">Relative volume</option>
                    <option value="dollarVolume">Dollar volume</option><option value="change">Biggest gain</option>
                  </select>
                </label>
              </div>
              <div className="k-scanner-chips" role="group" aria-label="Active filters">
                {setup !== 'any' ? <ScannerChip onRemove={() => { setSetup('any'); setLimit(36) }}>{setups.find(s => s.id === setup)?.name}</ScannerChip> : <ScannerChip>Custom</ScannerChip>}
                {sector && <ScannerChip onRemove={() => { setSector(''); setLimit(36) }}>{sector}</ScannerChip>}
                {rules.map((rule, index) => <ScannerChip key={index} onRemove={() => removeRule(index)}>
                  {`${SCANNER_FIELDS[rule.field].label} ${ALL_OPERATORS[rule.op]} ${parsed[index] ? formatMetric(rule.field, parsed[index].value) : '…'}`}
                </ScannerChip>)}
                {earningsOnly && <ScannerChip onRemove={() => { setEarningsOnly(false); setLimit(36) }}>Exclude upcoming earnings</ScannerChip>}
              </div>
            </div>
            <div className="k-scanner-grid" data-filters-open={filtersOpen}>
          <div id="scanner-filter-builder" className="k-scanner-filters min-w-0">
            <div className={panel + ' space-y-3'}>
              <fieldset>
                <legend className={label + ' mb-2'}>Start with a setup</legend>
                <div className="flex flex-wrap gap-1.5">
                  {setups.map(s => <button type="button" className={button + (s.id === setup ? ' k-scan-preset-active' : '')}
                    key={s.id} aria-pressed={s.id === setup} onClick={() => { setSetup(s.id); setLimit(36) }}>{s.name}</button>)}
                </div>
              </fieldset>
              <p className={label}>{setups.find(s => s.id === setup)?.desc}</p>
              <label className="block">
                <span className={label}>Sector / industry</span>
                <select ref={sectorInputRef} aria-label="Sector or industry" className={input + ' mt-1'} value={sector} onChange={e => { setSector(e.target.value); setLimit(36) }}>
                  <option value="">All S&amp;P 500</option>
                  {SCAN_FILTERS.map(s => <option key={s}>{s}</option>)}
                </select>
              </label>
              <div className="space-y-2">
                <p className="text-sm font-semibold text-[var(--c-text)]">All rules must match</p>
                {rules.map((r, i) => <RuleRow key={i} rule={r} index={i}
                  update={rule => setRules(curr => curr.map((v, n) => i === n ? rule : v))}
                  remove={() => removeRule(i)} />)}
                <button type="button" className={button} disabled={rules.length >= MAX_RULES}
                  onClick={() => setRules([...rules, { field: 'relativeVolume', op: 'gte', value: 1.5 }])}>+ Add rule</button>
                {!valid && <p role="alert" className="text-xs text-[#ef5454]">Enter a valid number within the metric’s range for each rule.</p>}
              </div>
              <label className={'flex items-start gap-2 ' + label}>
                <input type="checkbox" className="mt-0.5" checked={earningsOnly} onChange={e => setEarningsOnly(e.target.checked)} />
                Exclude stocks with earnings listed in the next 7 calendar days
              </label>
              {earningsOnly && !candidateEarnings && <p className={label}>The earnings calendar is unavailable for this snapshot. Refresh to retry.</p>}
              <details className={label}>
                <summary className="cursor-pointer underline underline-offset-2">How the metrics are calculated</summary>
                <p className="mt-2">Relative volume compares final session volume to the previous 20 sessions. Average dollar volume uses close × volume over those same previous sessions. Moving averages and the 20-day closing high include the latest completed close. The earnings calendar includes today and six more calendar days; dates may change.</p>
              </details>
            </div>
            <details className={panel}>
              <summary className="cursor-pointer text-sm font-semibold text-[var(--c-text)]">Custom scans on this device {recipes.length ? `(${recipes.length})` : ''}</summary>
              <div className="mt-2 space-y-2">
                <p className={label}>Saves all your rules in this browser. These custom scans don’t send alerts or sync across devices.</p>
                <form onSubmit={save} className="flex gap-2">
                  <input aria-label="Custom scan name" maxLength={48} placeholder="Name this scan" className={input} value={name} onChange={e => setName(e.target.value)} />
                  <button type="submit" disabled={!valid || !name.trim()} className={button}>Save</button>
                </form>
                {recipeError && <p role="alert" className={label}>{recipeError}</p>}
                {recipes.map(x => <div key={x.id} className="flex gap-2 justify-between items-center border-t border-[var(--c-border)] pt-2">
                  <button type="button" onClick={() => apply(x)} className="text-sm break-all text-left text-[var(--c-text)] underline">{x.name}</button>
                  <button type="button" aria-label={`Delete custom scan ${x.name}`} className={button} onClick={() => persist(recipes.filter(y => y.id !== x.id))}>Delete</button>
                </div>)}
              </div>
            </details>
            {userId && <SavedScansPanel userId={userId}
              preset={setup === 'rebounding' ? 'rebounding' : 'oversold'} sector={sector || null}
              allowSave={setup !== 'any' && !rules.length && !earningsOnly}
              onActivate={scan => apply({ setup: scan.preset, sector: scan.sector, rules: [], earningsOnly: false })} />}
            <button type="button" className={button + " k-scanner-view-results"} onClick={toggleFilters}>View results</button>
          </div>
          <div className="k-scanner-results min-w-0">
            {snapshot?.basic && <p className={panel + ' ' + label}>Showing the last basic RSI scan. Refresh to calculate volume, moving averages, chart previews, and earnings filters.</p>}
            {progress && <p role="status" className={panel + ' ' + label}>{progress.total ? `Scanning batches ${progress.done}/${progress.total}…` : 'Checking the latest market close…'}
              {snapshot && ' Showing the prior snapshot until this scan finishes.'}</p>}
            {error && <p role="alert" className={panel + ' text-sm text-[var(--c-text)]'}>{error}</p>}
            {!snapshot && !progress && !error && <p className={panel + ' ' + label}>Run a scan to check the latest completed S&amp;P 500 session. The last full snapshot opens instantly on this device.</p>}
            {snapshot && !matches.list.length && <div className={panel}>
              <p className="font-semibold text-sm text-[var(--c-text)]">{emptyTitle}</p>
              <p className={label + ' mt-1'}>{!valid ? 'The scan will update once the values are valid.' : matches.missing ? 'Missing data was excluded, not counted as a match.' : 'Try a different setup or loosen one of your rules.'}</p>
            </div>}
            {matches.list.length > 0 && <table ref={gridRef} className="k-scanner-table">
              <caption className="sr-only">Matching stocks at the latest scanned close</caption>
              <colgroup>
                <col className="k-scan-col-symbol" /><col className="k-scan-col-price" /><col className="k-scan-col-rsi" />
                <col className="k-scan-col-trend" /><col className="k-scan-col-reason" />
              </colgroup>
              <thead><tr>
                <th scope="col">Symbol</th><th scope="col" className="k-scan-number">Close</th>
                <th scope="col" className="k-scan-number">RSI (14)</th>
                <th scope="col" className="k-scan-trend">20-day trend</th>
                <th scope="col" className="k-scan-reason">Why it matched</th>
              </tr></thead>
              <tbody>{matches.list.slice(0, limit).map(stock => {
                const reason = stock.reasons[0] ?? (sector ? `In ${sector}` : 'No rules applied')
                const additionalReasons = Math.max(0, stock.reasons.length - 1) + Number(Boolean(sector && stock.reasons.length))
                return <tr key={stock.ticker} data-selected={inspected?.ticker === stock.ticker} className="k-scanner-result"
                  onClick={event => {
                    if (!event.target.closest('button') && !window.getSelection()?.toString()) inspect(stock.ticker)
                  }}>
                  <th scope="row">
                    <button type="button" ref={el => { if (el) resultButtons.current.set(stock.ticker, el); else resultButtons.current.delete(stock.ticker) }}
                      onClick={() => inspect(stock.ticker)} aria-label={`Quick view ${stock.ticker}`} aria-expanded={inspected?.ticker === stock.ticker} aria-controls={inspected?.ticker === stock.ticker ? "scanner-ticker-quick-view" : undefined}
                      className="k-scanner-result-trigger">{stock.ticker}<span aria-hidden="true">›</span></button>
                    <div className="k-scan-company">{stock.name}</div>
                    {stock.newSince && <div className="k-scan-new">New since {dateLabel(stock.newSince)}</div>}
                    <div className="k-scan-inline-reason">{reason}{additionalReasons > 0 && ` · +${additionalReasons} more`}</div>
                  </th>
                  <td className="k-scan-number">{Number.isFinite(stock.price) ? formatMetric('price', stock.price) : <span aria-label="Unavailable">—</span>}</td>
                  <td className="k-scan-number">{Number.isFinite(stock.rsi) ? formatMetric('rsi', stock.rsi) : <span aria-label="Unavailable">—</span>}</td>
                  <td className="k-scan-trend"><Sparkline values={stock.spark} /></td>
                  <td className="k-scan-reason">{reason}{additionalReasons > 0 && <span className="k-scan-reason-more"> +{additionalReasons} more</span>}</td>
                </tr>
              })}</tbody>
            </table>}
            {matches.list.length > limit && <button type="button" onClick={() => setLimit(limit + 36)} className={button + ' k-scan-more'}>Show more results</button>}
            <footer className="k-scanner-footnote">
              {snapshot && <p>{snapshot.rows.length}/{snapshot.total} tickers covered{coverage > 0 && ` · ${coverage} unavailable`}
                {matches.missing > 0 && ` · ${matches.missing} lacked inputs for your rules`}</p>}
              {snapshot && !snapshot.basic && <p>Market data: Yahoo Finance. Earnings calendar: Finnhub. Not live quotes.</p>}
              <p>Technical signals are for research, not buy or sell recommendations.</p>
            </footer>
          </div>
            </div>
          </div>
          {inspected && <aside id="scanner-ticker-quick-view" ref={quickRef} className="k-scanner-detail" aria-label="Ticker quick view">
            <ScannerQuickView stock={sector ? { ...inspected, reasons: [`Sector / industry: ${sector}`, ...inspected.reasons] } : inspected} session={snapshot?.session} position={position} count={matches.list.length}
              onBack={backToMatches} onPrevious={() => jumpMatch(-1)} onNext={() => jumpMatch(1)} onAnalyze={fullAnalysis} />
          </aside>}
        </div>
      </section>
    </div>
  )
}

export default function Scan(props) {
  return <ScannerBoard {...props} key={props.userId ?? 'guest'} />
}
