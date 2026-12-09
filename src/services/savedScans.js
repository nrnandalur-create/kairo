import { supabase } from '../lib/supabase'

export async function requestSavedScans(method = 'GET', body, signal, archive) {
  const query = new URLSearchParams({ type: 'saved-scans' })
  if (archive) { query.set('scanId', archive.scanId); query.set('session', archive.session) }
  const { data: { session } } = await supabase.auth.getSession()
  const response = await fetch('/api/screener?' + query, {
    method, signal, cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session?.access_token ?? ''}`,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error ?? 'Saved scans are temporarily unavailable.')
  return payload
}

// Both views can be open at once. Invalidate only same-page saved-scan reads
// after a confirmed write, not on every input change.
const savedScanListeners = new Set()
export function onSavedScansChanged(listener) {
  savedScanListeners.add(listener)
  return () => savedScanListeners.delete(listener)
}
export function notifySavedScansChanged() {
  for (const listener of savedScanListeners) listener()
}
