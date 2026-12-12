interface Props {
  label: string
  checked: boolean
  shape?: 'square' | 'circle'
  onChange: (checked: boolean) => void
}

export function GlassCheckbox({ label, checked, shape = 'square', onChange }: Props) {
  return (
    <label className={`lg-check ${shape === 'circle' ? 'circle' : ''}`}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="lg-check-box">
        <svg viewBox="0 0 16 16"><polyline points="3.2 8.5 6.5 11.8 12.8 4.5" /></svg>
      </span>
      {label}
    </label>
  )
}
