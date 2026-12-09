import { describe, expect, it, vi } from 'vitest'
import { makeReq, makeRes } from './helpers.js'
import { handleSavedScans } from '../lib/savedScans.js'
import { matchesSavedScan } from '../lib/savedScanFilters.js'
import handler, { scanMarketSession } from '../lib/jobs/savedScanDigest.js'

const viewer = '00000000-0000-4000-8000-000000000123'
const scanId = '00000000-0000-4000-8000-000000000456'
const valid = { name: 'Semis after close', preset: 'rebounding', sector: 'Semiconductors', alertsEnabled: false }

function admin({ isPro = false, createId = scanId, scans = [], digests = [], archive = null, legacy = false } = {}) {
  const filters = []
  const db = {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: viewer, email: 'user@example.org' } } })) },
    rpc: vi.fn(async name => legacy && (name.endsWith('_v2') || name === 'latest_saved_scan_digests')
      ? { error: { code: 'PGRST202', message: 'Missing function ' + name } }
      : { data: name === 'latest_saved_scan_digests' ? digests : createId }),
    from: vi.fn(table => {
      let selected = ''
      const chain = {
        select: vi.fn(fields => { selected = fields; return chain }),
        delete: vi.fn(() => chain),
        update: vi.fn(() => chain),
        eq: vi.fn((field, val) => { filters.push([table, field, val]); return chain }),
        gte: vi.fn((field, val) => { filters.push([table, field, val]); return chain }),
        in: vi.fn(() => chain),
        neq: vi.fn(() => chain),
        order: vi.fn(() => chain),
        maybeSingle: vi.fn(async () => ({ data:
          table === 'user_subscriptions' && isPro ? { subscription_status: 'active' }
            : table === 'saved_scans' ? scans[0] ?? null
              : table === 'saved_scan_digests' ? digests[0] ?? null
                : table === 'saved_scan_snapshots' ? archive : null,
        })),
        limit: vi.fn(async () => legacy && selected.includes('earnings_only')
          ? { error: { code: '42703', message: 'missing earnings_only column' } }
          : { data: table === 'saved_scans' ? scans : digests }),
      }
      return chain
    }),
  }
  return { db, filters }
}

async function send(options, settings) {
  const { db, filters } = admin(settings)
  const req = makeReq({ headers: { authorization: 'Bearer user-token' }, ...options })
  const res = makeRes()
  await handleSavedScans(req, res, db)
  return { res, db, filters }
}

describe('saved scan API', () => {
  it('rejects unsigned requests before accessing private scans', async () => {
    const { res, db } = await send({ method: 'GET', headers: {} })
    expect(res.statusCode).toBe(401)
    expect(db.from).not.toHaveBeenCalled()
  })

  it('uses the authenticated owner and server plan, not values sent by the client', async () => {
    const { res, db } = await send({ method: 'POST', body: { ...valid, isPro: true, userId: 'other' } })
    expect(res.statusCode).toBe(201)
    expect(db.rpc).toHaveBeenCalledWith('create_saved_scan_v2', {
      p_user: viewer, p_name: valid.name, p_preset: valid.preset, p_sector: valid.sector, p_alerts: false, p_is_pro: false, p_rules: [], p_earnings_only: false,
    })
  })

  it('rejects free alert opt-in and reports the atomic save cap', async () => {
    const locked = await send({ method: 'POST', body: { ...valid, alertsEnabled: true, isPro: true } })
    expect(locked.res.statusCode).toBe(403)
    expect(locked.db.rpc).not.toHaveBeenCalled()
    const cap = await send({ method: 'POST', body: valid }, { createId: null })
    expect(cap.res.statusCode).toBe(409)
  })

  it('fetches the latest digest per active scan using the authenticated owner', async () => {
    const { res, filters, db } = await send({ method: 'GET' }, {
      isPro: true,
      scans: [{ id: scanId, name: 'Chips', alerts_enabled: true, alerts_enabled_at: '2026-12-08T19:00:00Z',
        last_session: '2026-12-08' }],
      digests: [{ scan_id: scanId, session_date: '2026-12-08', tickers: ['NVDA'] }],
    })
    expect(filters).toContainEqual(['saved_scans', 'user_id', viewer])
    expect(db.rpc).toHaveBeenCalledWith('latest_saved_scan_digests', { p_user: viewer })
    expect(res.body.scans[0].last_session).toBe('2026-12-08')
    expect(res.body.digest[0].tickers).toEqual(['NVDA'])
  })

  it('allows custom rule saves only for Pro and never enables a moving earnings rule', async () => {
    const body = { ...valid, preset: 'custom', rules: [{ field: 'relativeVolume', op: 'gte', value: '1.5' }] }
    expect((await send({ method: 'POST', body })).res.statusCode).toBe(403)
    const { db, res } = await send({ method: 'POST', body: { ...body, earningsOnly: true } }, { isPro: true })
    expect(res.statusCode).toBe(201)
    expect(db.rpc).toHaveBeenCalledWith('create_saved_scan_v2', expect.objectContaining({
      p_rules: [{ field: 'relativeVolume', op: 'gte', value: 1.5 }], p_earnings_only: true,
    }))
    expect((await send({ method: 'POST', body: { ...body, alertsEnabled: true, earningsOnly: true } }, { isPro: true })).res.statusCode).toBe(400)
  })

  it('saves sector-only and earnings-only custom scans but rejects unfiltered custom', async () => {
    const opts = { method: 'POST', body: { ...valid, preset: 'custom', sector: null } }
    expect((await send(opts, { isPro: true })).res.statusCode).toBe(400)
    expect((await send({ ...opts, body: { ...opts.body, sector: 'Financials' } }, { isPro: true })).res.statusCode).toBe(201)
    expect((await send({ ...opts, body: { ...opts.body, earningsOnly: true } }, { isPro: true })).res.statusCode).toBe(201)
  })

  it('keeps legacy preset APIs usable before migration without weakening custom access', async () => {
    const legacy = { legacy: true, isPro: true,
      scans: [{ id: scanId, name: 'Chips', preset: 'oversold', alerts_enabled: true, alerts_enabled_at: '2026-12-09T20:00:00Z' }],
      digests: [{ scan_id: scanId, session_date: '2026-12-08', created_at: '2026-12-08T22:20:00Z', tickers: ['NVDA'] }],
    }
    const got = await send({ method: 'GET' }, legacy)
    expect(got.res.body).toMatchObject({ scans: [{ id: scanId, rules: [] }], digest: [] })
    const saved = await send({ method: 'POST', body: valid }, legacy)
    expect(saved.res.statusCode).toBe(201)
    expect(saved.db.rpc).toHaveBeenLastCalledWith('create_saved_scan', expect.objectContaining({ p_user: viewer, p_preset: 'rebounding' }))
    const unsupported = await send({ method: 'POST', body: { ...valid, preset: 'custom' } }, legacy)
    expect(unsupported.res.statusCode).toBe(503)
    expect(unsupported.db.rpc).toHaveBeenCalledTimes(1)
  })

  it('reopens only an owned, exact on-disk snapshot and never substitutes stale rows', async () => {
    const session = '2026-12-08'
    const options = { method: 'GET', query: { scanId, session } }
    const settings = {
      isPro: true,
      scans: [{ id: scanId, name: 'Chips', preset: 'custom', sector: 'Semiconductors', alerts_enabled: true,
        alerts_enabled_at: '2026-12-08T19:00:00Z', rules: [{ field: 'relativeVolume', op: 'gte', value: 1.5 }] }],
      digests: [{ session_date: session, tickers: ['NVDA'] }],
      archive: { total: 3, results: [
        { ticker: 'AMD', sector: 'Information Technology', relativeVolume: 1.7, candle_date: '2026-12-07' },
        { ticker: 'NVDA', sector: 'Information Technology', relativeVolume: 1.9, candle_date: session },
        { ticker: 'AAPL', sector: 'Information Technology', relativeVolume: 1.9, candle_date: session },
      ] },
    }
    const { res, filters, db } = await send(options, settings)
    expect(filters).toContainEqual(['saved_scan_digests', 'user_id', viewer])
    expect(filters).toContainEqual(['saved_scan_snapshots', 'session_date', session])
    expect(filters).toContainEqual(['saved_scan_digests', 'created_at', '2026-12-08T19:00:00Z'])
    expect(res.body.rows.map(x => x.ticker)).toEqual(['NVDA'])
    expect(res.body).toMatchObject({ tickers: ['NVDA'], session_date: session, total: 3, processed: 2, failedCount: 1 })
    expect(db.from).toHaveBeenCalledWith('saved_scan_snapshots')
    const missingOwner = await send(options, { ...settings, scans: [] })
    expect(missingOwner.res.statusCode).toBe(404)
    expect(missingOwner.db.from).not.toHaveBeenCalledWith('saved_scan_snapshots')
  })

  it('bounds deletion and modification by the signed-in owner', async () => {
    for (const method of ['PATCH', 'DELETE']) {
      const { filters } = await send({ method, body: { id: scanId, alertsEnabled: false } })
      expect(filters).toContainEqual(['saved_scans', 'user_id', viewer])
      expect(filters).toContainEqual(['saved_scans', 'id', scanId])
    }
  })

  it('recognizes semiconductor tickers without matching all tech shares', () => {
    expect(matchesSavedScan({ ticker: 'NVDA', sector: 'Information Technology', rsi: 21 }, 'oversold', 'Semiconductors')).toBe(true)
    expect(matchesSavedScan({ ticker: 'AAPL', sector: 'Information Technology', rsi: 21 }, 'oversold', 'Semiconductors')).toBe(false)
  })
})

describe('saved-scan scheduling', () => {
  const now = new Date('2026-12-08T22:20:00Z')
  it('recognizes Eastern close through daylight saving changes', () => {
    expect(scanMarketSession(now)).toEqual({ session: '2026-12-08', close: '2026-12-08T21:00:00Z' })
    expect(scanMarketSession(new Date('2026-08-18T20:01Z'))?.close).toBe('2026-08-18T20:00:00Z')
    expect(scanMarketSession(new Date('2026-12-08T20:59Z'))).toBeNull()
    expect(scanMarketSession(new Date('2026-12-05T22:20Z'))).toBeNull()
  })

  it('skips all market data work if there are no opt-ins', async () => {
    const scan = vi.fn()
    const rpc = vi.fn().mockResolvedValue({ data: { status: 'no-subscribers' } })
    const res = makeRes()
    await handler({}, res, { admin: { rpc }, now, scan })
    expect(scan).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(res.body.skipped).toBe('no-subscribers')
  })

  it('evaluates a reused same-session snapshot without an extra market scan', async () => {
    const scan = vi.fn()
    const rpc = vi.fn().mockResolvedValueOnce({ data: { status: 'reuse' } }).mockResolvedValueOnce({ data: 1 })
    const res = makeRes()
    await handler({}, res, { admin: { rpc }, now, scan })
    expect(scan).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenLastCalledWith('evaluate_saved_scan_digests_v2', expect.objectContaining({ p_session: '2026-12-08' }))
    expect(res.body.digests).toBe(1)
  })

  it('does not evaluate stale or insufficient scheduled observations', async () => {
    const scan = vi.fn().mockResolvedValue([{ ticker: 'MSFT', candle_date: '2026-12-07' }, { ticker: 'NVDA', candle_date: '2026-12-08' }])
    const rpc = vi.fn().mockResolvedValueOnce({ data: { status: 'start' } })
    const update = vi.fn().mockReturnValue({ eq: () => ({ eq: async () => ({ error: null }) }) })
    const res = makeRes()
    await handler({}, res, { admin: { rpc, from: () => ({ update }) }, now, scan })
    expect(update).toHaveBeenCalledWith({ status: 'failed' })
    expect(res.body).toMatchObject({ skipped: 'no-fresh-complete-session', evaluated: 1 })
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
