import { useEffect } from 'react'
import { AlertTriangle, LoaderCircle, Trash2, X } from 'lucide-react'

export type ConfirmModalProps = {
  open: boolean
  title: string
  message: string
  warningText?: string
  itemPreview?: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'warning'
  busy?: boolean
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}

export default function ConfirmModal({
  open,
  title,
  message,
  warningText,
  itemPreview,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, busy, onCancel])

  if (!open) return null

  return (
    <div
      className="modal-scrim"
      role="presentation"
      onClick={() => {
        if (!busy) onCancel()
      }}
    >
      <section
        className="confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="icon-btn modal-close"
          aria-label="Close confirmation dialog"
          disabled={busy}
          onClick={onCancel}
        >
          <X size={16} />
        </button>

        <div className={`confirm-modal-icon ${tone}`}>
          {tone === 'danger' ? <Trash2 size={20} /> : <AlertTriangle size={20} />}
        </div>

        <div className="section-kicker">{tone === 'danger' ? 'CONFIRM DELETION' : 'PLEASE CONFIRM'}</div>
        <h2 id="confirm-modal-title">{title}</h2>
        <p className="confirm-modal-copy">{message}</p>

        {warningText && (
          <div className="confirm-modal-warning" role="alert">
            <AlertTriangle size={16} />
            <span>{warningText}</span>
          </div>
        )}

        {itemPreview && <div className="confirm-modal-preview">{itemPreview}</div>}

        <div className="confirm-modal-actions">
          <button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${tone === 'danger' ? 'danger' : 'primary'}`}
            disabled={busy}
            onClick={() => void onConfirm()}
          >
            {busy ? <LoaderCircle size={14} className="loading-spinner" /> : tone === 'danger' ? <Trash2 size={14} /> : null}
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  )
}
