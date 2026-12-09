import { useMarketStatus } from '../hooks/useMarketStatus'
import { useNow } from '../hooks/useNow'
import { fmtETClock } from '../utils/format'

// A closed market is neutral, not a loss. Extended hours are informational.
const COLOR = { open: 'var(--k-up)', pre: 'var(--k-info)', after: 'var(--k-info)', closed: 'var(--c-text-muted)' }

// Short labels for phones — the full "Market Closed" form is ~130px and crowds
// the header on a 375px screen. Below sm we show the compact form; the full
// label returns at sm+. Same info, colour dot unchanged.
const SHORT_LABEL = { open: 'OPEN', pre: 'PRE', after: 'AFT', closed: 'CLOSED' }

export default function MarketStatusPill({ compact = false }) {
  const { state, label } = useMarketStatus()
  const now = useNow(1000)              // live wall clock — 1Hz
  const c   = COLOR[state] ?? COLOR.closed
  const showClock = state !== 'closed'
  // Compact = drop the seconds from the clock; the label stays the full "Market Open"
  // form so users always know what they're looking at.
  const clockText = compact ? fmtETClock(now).replace(/:\d{2} /, ' ') : fmtETClock(now)

  return (
    <div
      className="glass flex items-center gap-2 px-2.5 py-1 rounded-full"
      title={`${label} · ${fmtETClock(now)}`}
    >
      <span className="relative flex h-2 w-2">
        {state === 'open' && (
          <span className="absolute inset-0 rounded-full animate-live-pulse" style={{ background: c }} />
        )}
        <span className="relative inline-flex rounded-full h-2 w-2" style={{ background: c }} />
      </span>
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] whitespace-nowrap" style={{ color: c }}>
        <span className="sm:hidden">{SHORT_LABEL[state] ?? label}</span>
        <span className="hidden sm:inline">{label}</span>
      </span>
      {showClock && (
        <span className="hidden sm:inline-flex items-center gap-2">
          <span className="text-[var(--c-text-fainter)]">·</span>
          <span className="font-mono text-[11px] tabular-nums text-[var(--c-text-muted)]">{clockText}</span>
        </span>
      )}
    </div>
  )
}
