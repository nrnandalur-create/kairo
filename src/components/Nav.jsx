import { useState, useRef } from 'react'
import KairoLogo from './KairoLogo'

function HomeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M1.5 7L8 1.5 14.5 7v7.5a.5.5 0 01-.5.5H3a.5.5 0 01-.5-.5V7z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
      <path d="M5.5 15.5V10h5v5.5" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
    </svg>
  )
}

function ScreenerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M1.5 3.5h13M4 8h8M6.5 12.5h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  )
}

function PortfolioIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.4"/>
      <path d="M8 8V2.5M8 8l4.5 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
    </svg>
  )
}

function AlertsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.5A4 4 0 0112 5.5v3.3l1.2 2H2.8l1.2-2V5.5A4 4 0 018 1.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
      <path d="M6.5 13a1.5 1.5 0 003 0" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
    </svg>
  )
}

function NewsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.4"/>
      <path d="M5 6h6M5 9h6M5 12h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
    </svg>
  )
}

function SectorsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.4"/>
      <rect x="9"   y="1.5" width="5.5" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.4"/>
      <rect x="1.5" y="9"   width="5.5" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.4"/>
      <rect x="9"   y="9"   width="5.5" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.4"/>
    </svg>
  )
}

function CompareIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.5v13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeDasharray="2 1.5"/>
      <rect x="1.5" y="4"   width="5"   height="8" rx="1" stroke="currentColor" strokeWidth="1.4"/>
      <rect x="9.5" y="4"   width="5"   height="8" rx="1" stroke="currentColor" strokeWidth="1.4"/>
    </svg>
  )
}

function ScanIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M1.5 5V2a.5.5 0 01.5-.5h3M11 1.5h3a.5.5 0 01.5.5v3M14.5 11v3a.5.5 0 01-.5.5h-3M5 14.5H2a.5.5 0 01-.5-.5v-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M3.5 10.5L6 6l2 3 2.5-4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}

function SettingsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.4"/>
      <path d="M8 1v2M8 13v2M1 8h2M13 8h2M2.93 2.93l1.41 1.41M11.66 11.66l1.41 1.41M2.93 13.07l1.41-1.41M11.66 4.34l1.41-1.41" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
    </svg>
  )
}

function TrackIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 2v11.5H14M5 10l2.5-3 2 1.5 3.5-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
}
function MoreIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="13" cy="8" r="1.3"/></svg>
}

const GROUPS = [
  { label: 'Research', items: [
    ['home', 'Overview', HomeIcon], ['scan', 'RSI Scan', ScanIcon],
    ['screener', 'Screener', ScreenerIcon], ['compare', 'Compare', CompareIcon],
    ['sectors', 'Sectors', SectorsIcon], ['news', 'News', NewsIcon],
  ] },
  { label: 'Monitor', items: [
    ['portfolio', 'Portfolio', PortfolioIcon], ['alerts', 'Alerts', AlertsIcon],
    ['receipts', 'Track Record', TrackIcon],
  ] },
]
const ITEMS = GROUPS.flatMap(group => group.items)
const SETTINGS = ['settings', 'Settings', SettingsIcon]
const MOBILE_KEYS = ['home', 'scan', 'portfolio']

function NavItem({ item: [key, label, Icon], activeKey, onSelect, mobile }) {
  return (
    <button type="button" className={mobile ? 'k-mobile-link' : 'k-nav-link'}
      aria-current={activeKey === key ? 'page' : undefined} onClick={() => onSelect(key)}>
      <Icon /><span>{label}</span>
    </button>
  )
}

export default function Nav({ activeKey, onSelect }) {
  const [more, setMore] = useState(false)
  const moreRef = useRef(null)
  return (
    <>
      <nav aria-label="Kairo workspace" className="k-sidebar hidden lg:flex">
        <button type="button" className="k-wordmark" onClick={() => onSelect('home')} aria-label="Kairo home">
          <span className="k-logo-tile"><KairoLogo size={25} /></span><span>kairo</span>
        </button>
        <div className="k-nav-groups">
          {GROUPS.map(group => <div key={group.label} className="k-nav-group">
            <p>{group.label}</p>
            {group.items.map(item => <NavItem key={item[0]} item={item} activeKey={activeKey} onSelect={onSelect} />)}
          </div>)}
        </div>
        <div className="k-nav-settings"><NavItem item={SETTINGS} activeKey={activeKey} onSelect={onSelect} /></div>
      </nav>
      <nav aria-label="Mobile workspace" className="k-mobile-nav lg:hidden"
        onKeyDown={event => {
          if (event.key === 'Escape' && more) {
            setMore(false)
            moreRef.current?.focus()
          }
        }}>
        {more && <button type="button" aria-label="Dismiss more tools" className="k-mobile-scrim" onClick={() => setMore(false)} tabIndex={-1} />}
        <div className="k-mobile-tabs">
          {MOBILE_KEYS.map(key => <NavItem key={key} item={ITEMS.find(item => item[0] === key)}
            activeKey={activeKey} mobile onSelect={id => { setMore(false); onSelect(id) }} />)}
          <button ref={moreRef} type="button" className="k-mobile-link" aria-expanded={more} aria-controls="k-more-tools"
            onClick={() => setMore(value => !value)}><MoreIcon /><span>More</span></button>
        </div>
        <div id="k-more-tools" hidden={!more} className="k-mobile-tools">
          <p>Workspace tools</p>
          <div className="k-more-grid">
            {[...ITEMS.filter(item => !MOBILE_KEYS.includes(item[0])), SETTINGS].map(item => (
              <NavItem key={item[0]} item={item} activeKey={activeKey} onSelect={id => {
                setMore(false)
                moreRef.current?.focus()
                onSelect(id)
              }} />
            ))}
          </div>
        </div>
      </nav>
    </>
  )
}
