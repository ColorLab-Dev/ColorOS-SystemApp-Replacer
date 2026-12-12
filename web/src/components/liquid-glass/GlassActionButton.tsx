import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  label: string
  pendingLabel: string
  successLabel: string
  variant?: 'primary' | 'danger'
  status: 'idle' | 'pending' | 'success'
  onAction: () => Promise<boolean>
}

export function GlassActionButton({ label, pendingLabel, successLabel, variant = 'primary', status, onAction }: Props) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const [sweep, setSweep] = useState<{ id: number; x: number; y: number; size: number } | null>(null)

  const handleClick = async () => {
    const ok = await onAction()
    if (ok && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      const size = Math.hypot(window.innerWidth, window.innerHeight) * 2.2
      const id = Date.now()
      setSweep({ id, x: r.left + r.width / 2, y: r.top + r.height / 2, size })
      setTimeout(() => setSweep(cur => (cur?.id === id ? null : cur)), 950)
    }
  }

  const text = status === 'pending' ? pendingLabel : status === 'success' ? successLabel : label
  const cls = [
    'lg-action-btn',
    variant === 'danger' && status !== 'success' ? 'danger' : '',
    status === 'pending' ? 'pending' : '',
    status === 'success' ? 'success' : ''
  ].filter(Boolean).join(' ')

  return (
    <>
      <button ref={btnRef} type="button" className={cls} onClick={handleClick}>
        <span className="lg-droplet">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            {status === 'success'
              ? <polyline points="20 6 9 17 4 12" />
              : <path d="M12 5v14M5 12l7 7 7-7" />}
          </svg>
        </span>
        <span>{text}</span>
      </button>

      {sweep && createPortal(
        <div className="lg-sweep-layer" aria-hidden="true">
          <div
            key={sweep.id}
            className="lg-sweep-ring"
            style={{ left: sweep.x, top: sweep.y, width: sweep.size, height: sweep.size }}
          />
        </div>,
        document.body
      )}
    </>
  )
}
