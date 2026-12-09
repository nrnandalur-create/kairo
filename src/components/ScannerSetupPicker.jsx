import { useId } from 'react'
import './scannerSetupPicker.css'

const setups = [
  { id: 'oversold', label: 'Oversold stocks', rule: 'The 14-day RSI is 30 or lower at the latest completed close.' },
  { id: 'rebounding', label: 'Starting to bounce', rule: 'The prior close’s 14-day RSI was 30 or lower. Both RSI and price rose at the latest completed close.' },
  { id: 'any', label: 'Custom rules', rule: 'No preset rules. Without other filters, this shows the whole scanned universe.' },
]

export default function ScannerSetupPicker({ setup, onChange, onCustomize, customizeOpen, customizeRef }) {
  const ruleId = useId()
  const current = setups.find(option => option.id === setup)

  return (
    <div className="k-setup-picker">
      <div className="k-setup-choices" role="group" aria-label="Scan setup" aria-describedby={ruleId}>
        {setups.map(option => (
          <button key={option.id} type="button" aria-pressed={setup === option.id}
            onClick={() => onChange(option.id)}>
            {option.label}
          </button>
        ))}
      </div>
      <div className="k-setup-explanation">
        <p id={ruleId} role="status">
          {current && <><strong>Base rules:</strong> {current.rule}</>}
        </p>
        <button ref={customizeRef} type="button" className="k-scan-button k-setup-customize"
          aria-controls="scanner-filter-builder" aria-expanded={customizeOpen} onClick={onCustomize}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
            <path d="M2 4h12M4 8h8m-6 4h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          {customizeOpen ? 'Hide filters' : 'Customize'}
        </button>
      </div>
    </div>
  )
}
