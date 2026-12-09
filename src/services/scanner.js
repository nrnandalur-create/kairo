export const SNAPSHOT_KEY = 'kairo_scanner_snapshot_v1'

async function request(params, signal) {
  const response = await fetch('/api/screener?' + new URLSearchParams(params), { signal })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error ?? `Scanner request failed (${response.status})`)
  return payload
}

const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

export function readScannerSnapshot() {
  try {
    const result = JSON.parse(localStorage.getItem(SNAPSHOT_KEY))
    if (day(result?.session) && Array.isArray(result.rows) && result.rows.length > 0 && result.rows.length <= result.total) return result
  } catch { /* Storage unavailable or invalid. */ }
  return null
}

export async function runScanner(signal, onProgress) {
  const meta = await request({ type: 'workbench-session' }, signal)
  if (!day(meta.session) || !Number.isInteger(meta.batches) || meta.batches < 1 || meta.batches > 22 ||
      !Number.isInteger(meta.total) || meta.total < 1 || meta.total > 550) throw new Error('Invalid scanner session')
  const rows = new Map()
  let batchesFinished = 0
  let failed = 0
  let latestError
  onProgress({ done: 0, total: meta.batches })
  for (let i = 0; i < meta.batches; i += 2) {
    if (signal.aborted) throw signal.reason
    const current = Array.from({length: Math.min(2, meta.batches - i)}, (_, offset) => i + offset)
    const group = await Promise.allSettled(current.map(chunk => request({
      type: 'workbench-batch', session: meta.session, chunk: String(chunk),
    }, signal)))
    for (const result of group) {
      if (signal.aborted) throw signal.reason
      if (result.status === 'fulfilled' && result.value.session === meta.session && Array.isArray(result.value.rows)) {
        for (const row of result.value.rows) if (row.candle_date === meta.session) rows.set(row.ticker, row)
      } else {
        failed++
        if (result.status === 'rejected') latestError = result.reason
      }
      onProgress({ done: ++batchesFinished, total: meta.batches })
    }
  }
  if (rows.size < meta.total * .75) {
    throw new Error(rows.size
      ? `Only ${rows.size} of ${meta.total} tickers had usable data. The last scan was kept; try again shortly.`
      : latestError?.message ?? 'No usable data for the completed session.')
  }
  const last = readScannerSnapshot()
  // Keep only one older snapshot. No baseline on the first run. Comparing
  // the same date can never turn a result into a new match.
  const previous = last?.session < meta.session ? { session: last.session, rows: last.rows } : last?.previous
  const snapshot = { session: meta.session, total: meta.total, rows: [...rows.values()], earnings: meta.earnings ?? null, benchmark: meta.benchmark ?? null, failed,
    previous: previous?.session < meta.session && Array.isArray(previous.rows) ? previous : null }
  try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot)) } catch { /* still usable for this visit */ }
  return snapshot
}
