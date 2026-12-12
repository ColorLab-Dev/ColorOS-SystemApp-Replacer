import { createPortal } from 'react-dom'

export interface ToastMessage {
  id: number
  title: string
  desc: string
}

interface Props {
  toasts: ToastMessage[]
  onDismiss: (id: number) => void
}

export function GlassToaster({ toasts, onDismiss }: Props) {
  return createPortal(
    <div className="lg-toaster" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className="lg-toast">
          <div>
            <div className="lg-toast-title">{t.title}</div>
            <div className="lg-toast-desc">{t.desc}</div>
          </div>
          <button type="button" className="lg-toast-x" aria-label="Dismiss" onClick={() => onDismiss(t.id)}>&times;</button>
        </div>
      ))}
    </div>,
    document.body
  )
}
