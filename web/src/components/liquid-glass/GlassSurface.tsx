import { useEffect, useRef, type ReactNode } from 'react'

interface Props {
  as?: 'div' | 'header' | 'main' | 'section'
  className?: string
  sheen?: boolean
  children: ReactNode
}

export function GlassSurface({ as = 'div', className = '', sheen = false, children }: Props) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - r.left}px`)
      el.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  const Tag = as as any
  return (
    <Tag ref={ref} className={`lg-surface ${className}`}>
      <div className="lg-bg" aria-hidden="true" />
      <div className="lg-rim" aria-hidden="true" />
      {sheen && <div className="lg-sheen" aria-hidden="true" />}
      <div className="lg-content">{children}</div>
    </Tag>
  )
}
