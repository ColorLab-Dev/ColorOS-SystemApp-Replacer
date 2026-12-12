import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface SelectOption {
  value: string
  label: string
  sub?: string
}

interface Props {
  label: string
  icon: ReactNode
  value: string
  options: SelectOption[]
  onValueChange: (val: string) => void
  footer?: ReactNode
}

export function GlassSelect({ label, icon, value, options, onValueChange, footer }: Props) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0, width: 300 })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  const selected = options.find(o => o.value === value)

  const updatePos = () => {
    const r = triggerRef.current?.getBoundingClientRect()
    if (!r) return
    const estH = Math.min(300, options.length * 44 + 16)
    const spaceBelow = window.innerHeight - r.bottom - 12
    const top = spaceBelow < estH && r.top > estH ? Math.max(12, r.top - estH - 8) : r.bottom + 8
    setPos({ top, left: r.left, width: r.width })
  }

  useLayoutEffect(() => {
    if (open) updatePos()
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!triggerRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onScrollOrResize = () => updatePos()
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open])

  return (
    <div className="lg-field">
      <label className="lg-label">{label}</label>
      <button
        ref={triggerRef}
        type="button"
        className="lg-select-trigger"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <span className="lg-select-left">
          {icon}
          <span>{selected ? `${selected.label}${selected.sub ? ` (${selected.sub})` : ''}` : value}</span>
        </span>
        <svg className={`lg-select-chev ${open ? 'open' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && createPortal(
        <div
          ref={popRef}
          className="lg-portal-pop lg-select-list"
          style={{ top: pos.top, left: pos.left, width: pos.width }}
        >
          {options.map(opt => {
            const isSel = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                className={`lg-select-opt ${isSel ? 'selected' : ''}`}
                onClick={() => { onValueChange(opt.value); setOpen(false) }}
              >
                <span>
                  {opt.label}
                  {opt.sub && <span className="lg-select-sub"> · {opt.sub}</span>}
                </span>
                {isSel && (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            )
          })}
        </div>,
        document.body
      )}

      {footer}
    </div>
  )
}
