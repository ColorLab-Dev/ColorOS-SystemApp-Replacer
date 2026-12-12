import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface MenuEntry {
  id: string
  label?: string
  icon?: ReactNode
  destructive?: boolean
  separator?: boolean
  onSelect?: () => void
}

interface Props {
  items: MenuEntry[]
}

export function GlassMenu({ items }: Props) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 64, right: 16 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  const updatePos = () => {
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    setPos({ top: r.bottom + 8, right: Math.max(12, window.innerWidth - r.right) })
  }

  useLayoutEffect(() => {
    if (open) updatePos()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', updatePos)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', updatePos)
    }
  }, [open])

  return (
    <>
      <button ref={btnRef} type="button" className="lg-icon-btn" aria-label="More actions" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open && createPortal(
        <div ref={popRef} className="lg-portal-pop" style={{ top: pos.top, right: pos.right, width: 256 }}>
          {items.map(item =>
            item.separator ? (
              <div key={item.id} className="lg-menu-sep" />
            ) : (
              <button
                key={item.id}
                type="button"
                className={`lg-menu-item ${item.destructive ? 'destructive' : ''}`}
                onClick={() => { setOpen(false); item.onSelect?.() }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            )
          )}
        </div>,
        document.body
      )}
    </>
  )
}
