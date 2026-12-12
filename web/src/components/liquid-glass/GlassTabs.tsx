import { useRef, useState } from 'react'

export interface TabOption<T extends string> {
  value: T
  label: string
}

interface Props<T extends string> {
  value: T
  options: TabOption<T>[]
  onValueChange: (val: T) => void
}

export function GlassTabs<T extends string>({ value, options, onValueChange }: Props<T>) {
  const trackRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef({ pointerId: -1, startX: 0, moved: false })
  const [dragging, setDragging] = useState(false)
  const [lensPct, setLensPct] = useState<number | null>(null)
  const [scale, setScale] = useState({ sx: 1, sy: 1 })

  const activeIndex = Math.max(0, options.findIndex(o => o.value === value))
  const displayPct = lensPct !== null ? lensPct : activeIndex * 100

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { pointerId: e.pointerId, startX: e.clientX, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
    setScale({ sx: 1.08, sy: 0.94 })
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return
    if (Math.abs(e.clientX - dragRef.current.startX) > 6) {
      dragRef.current.moved = true
      setDragging(true)
    }
    if (!dragRef.current.moved || !trackRef.current) return
    const r = trackRef.current.getBoundingClientRect()
    const segW = (r.width - 7) / options.length
    const raw = (e.clientX - r.left - 3.5 - segW / 2) / segW
    const clamped = Math.max(-0.08, Math.min(options.length - 0.92, raw))
    setLensPct(clamped * 100)
    setScale({ sx: 1.14, sy: 0.90 })
  }

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch (_) {}
    const wasMoved = dragRef.current.moved
    dragRef.current.pointerId = -1
    setDragging(false)
    setLensPct(null)
    setScale({ sx: 1, sy: 1 })

    if (wasMoved && trackRef.current) {
      const r = trackRef.current.getBoundingClientRect()
      const idx = Math.max(0, Math.min(options.length - 1, Math.floor((e.clientX - r.left) / ((r.width - 7) / options.length))))
      onValueChange(options[idx].value)
    }
  }

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label="Builder Mode"
      className={`lg-tabs ${dragging ? 'dragging' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <div
        className="lg-tab-lens"
        style={{ transform: `translateX(${displayPct}%) scaleX(${scale.sx}) scaleY(${scale.sy})` }}
      />
      {options.map(opt => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={opt.value === value}
          className={opt.value === value ? 'active' : ''}
          onClick={() => onValueChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}
