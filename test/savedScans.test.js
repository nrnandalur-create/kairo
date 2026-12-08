import { describe, expect, it, vi } from 'vitest'
import { makeReq, makeRes } from './helpers.js'
import { handleSavedScans } from '../lib/savedScans.js'
import { matchesSavedScan } from '../lib/savedScanFilters.js'
import handler, { scanMarketSession } from '../lib/jobs/savedScanDigest.js'

const viewer = '00000000-0000-4000-8000-000000000123'
const scanId = '00000000-0000-4000-8000-000000000456'
const valid = { name: 'Semis after close', preset: 'rebounding', sector: 'Semiconductors', alertsEnabled: false }

function admin({ isPro = false, createId = scanId, scans = [], digests = [] } = {}) {
  const filters = []
  const db = {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: viewer, email: 'user@example.org' } } })) },
    rpc: vi.fn(async () => ({ data: createId })),
    from: vi.fn(table => {
      const chain = {
        select: vi.fn(() => chain),
        delete: vi.fn(() => chain),
        update: vi.fn(() => chain),
        eq: vi.fn((field, val) => { filters.push([table, field, val]); return chain }),
        gte: vi.fn(() => chain),
        in: vi.fn(() => chain),
        neq: vi.fn(() => chain),
        order: vi.fn(() => chain),
        maybeSingle: vi.fn(async () => ({ data: table === 'user_subscriptions' && isPro ? { subscription_status: 'active' } : null })),
        limit: vi.fn(async () => ({ data: table === 'saved_scans' ? scans : digests })),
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
    expect(db.rpc).toHaveBeenCalledWith('create_saved_scan', {
      p_user: viewer, p_name: valid.name, p_preset: valid.preset, p_sector: valid.sector, p_alerts: false, p_is_pro: false,
    })
  })

  it('rejects free alert opt-in and reports the atomic save cap', async () => {
    const locked = await send({ method: 'POST', body: { ...valid, alertsEnabled: true, isPro: true } })
    expect(locked.res.statusCode).toBe(403)
    expect(locked.db.rpc).not.toHaveBeenCalled()
    const cap = await send({ method: 'POST', body: valid }, { createId: null })
    expect(cap.res.statusCode).toBe(409)
  })

  it('only displays opt-in digests that postdate re-enabling a scan', async () => {
    const { res, filters } = await send({ method: 'GET' }, {
      isPro: true,
      scans: [{ id: scanId, name: 'Chips', alerts_enabled: true, alerts_enabled_at: '2026-12-08T19:00:00Z' }],
      digests: [{ scan_id: scanId, session_date: '2026-12-08', created_at: '2026-12-08T18:00:00Z', tickers: ['NVDA'] }],
    })
    expect(filters).toContainEqual(['saved_scans', 'user_id', viewer])
    expect(filters).toContainEqual(['saved_scan_digests', 'user_id', viewer])
    expect(res.body.digest).toEqual([])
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
    const rpc = vi.fn().mockResolvedValue({ data: 'no-subscribers' })
    const res = makeRes()
    await handler({}, res, { admin: { rpc }, now, scan })
    expect(scan).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(res.body.skipped).toBe('no-subscribers')
  })

  it('evaluates a reused same-session snapshot without an extra market scan', async () => {
    const scan = vi.fn()
    const rpc = vi.fn().mockResolvedValueOnce({ data: 'reuse' }).mockResolvedValueOnce({ data: 1 })
    const res = makeRes()
    await handler({}, res, { admin: { rpc }, now, scan })
    expect(scan).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenLastCalledWith('evaluate_saved_scan_digests', expect.objectContaining({ p_session: '2026-12-08' }))
    expect(res.body.digests).toBe(1)
  })

  it('does not evaluate stale or insufficient scheduled observations', async () => {
    const scan = vi.fn().mockResolvedValue([{ ticker: 'MSFT', candle_date: '2026-12-07' }, { ticker: 'NVDA', candle_date: '2026-12-08' }])
    const rpc = vi.fn().mockResolvedValueOnce({ data: 'start' })
    const update = vi.fn().mockReturnValue({ eq: () => ({ eq: async () => ({ error: null }) }) })
    const res = makeRes()
    await handler({}, res, { admin: { rpc, from: () => ({ update }) }, now, scan })
    expect(update).toHaveBeenCalledWith({ status: 'failed' })
    expect(res.body).toMatchObject({ skipped: 'no-fresh-complete-session', evaluated: 1 })
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
