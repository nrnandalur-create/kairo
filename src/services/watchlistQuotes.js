const QUOTE_BATCH_SIZE = 20

async function fetchQuoteBatch(tickers, signal) {
  const r = await fetch(`/api/quotes?symbols=${encodeURIComponent(tickers.join(','))}`, { signal })
  if (!r.ok) throw new Error(`quotes ${r.status}`)
  const d = await r.json()
  if (!Array.isArray(d.quotes)) throw new Error('Quotes unavailable')
  return d.quotes
}

export async function fetchWatchlistQuotes(tickers, { signal } = {}) {
  const batches = []
  for (let i = 0; i < tickers.length; i += QUOTE_BATCH_SIZE) {
    batches.push(fetchQuoteBatch(tickers.slice(i, i + QUOTE_BATCH_SIZE), signal))
  }
  const responses = await Promise.allSettled(batches)
  const loaded = responses.filter(result => result.status === 'fulfilled')
  if (responses.length && !loaded.length) throw new Error('Quotes unavailable')
  return loaded.flatMap(result => result.value)
}

export async function fetchWatchlistEarnings({ signal } = {}) {
  const r = await fetch('/api/quotes?action=earnings', { signal })
  if (!r.ok) throw new Error(`earnings ${r.status}`)
  const d = await r.json()
  if (!Array.isArray(d.earnings) || !d.from || !d.through) throw new Error('Earnings unavailable')
  return d
}
