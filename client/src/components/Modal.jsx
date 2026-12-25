import { useEffect, useRef } from 'react';
import Icon from './Icon';
import { GhostButton } from './ui';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Accessible dialog: Esc and backdrop close it, focus stays inside, page scroll is locked. */
export default function Modal({ open, onClose, title, subtitle, children, footer, busy }) {
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const first = ref.current?.querySelector('[data-autofocus]') ?? ref.current?.querySelector(FOCUSABLE);
    first?.focus();

    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onCloseRef.current();
      }
      if (e.key === 'Tab' && ref.current) {
        const items = [...ref.current.querySelectorAll(FOCUSABLE)];
        if (items.length === 0) return;
        const firstEl = items[0];
        const lastEl = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open, busy]);

  if (!open) return null;
  return (
    <div
      className="bk-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div ref={ref} className="bk-modal bk-card" role="dialog" aria-modal="true" aria-labelledby="bk-modal-title">
        <div className="bk-modal__head">
          <div>
            <h2 className="bk-modal__title" id="bk-modal-title">{title}</h2>
            {subtitle && <p className="bk-modal__sub">{subtitle}</p>}
          </div>
          <GhostButton size="icon" aria-label="Close" onClick={onClose} disabled={busy}>
            <Icon name="x" size={14} stroke={2.25} />
          </GhostButton>
        </div>
        {children}
        {footer && <div className="bk-modal__foot">{footer}</div>}
      </div>
    </div>
  );
}
