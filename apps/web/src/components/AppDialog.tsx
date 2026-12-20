import { X } from 'lucide-react';
import { useContext, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BigFishThemeContext } from '../theme';

interface AppDialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}

export function AppDialog({ title, onClose, children, className = '' }: AppDialogProps) {
  const bigFish = useContext(BigFishThemeContext);
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
      if (event.key !== 'Tab') return;
      const focusable = [...(panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
      ) ?? [])];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, []);

  return createPortal(
    <div className={`app-dialog-backdrop${bigFish ? ' big-fish-mode' : ''}`}>
      <section className={`app-dialog-panel ${className}`} role="dialog" aria-modal="true" aria-label={title} ref={panelRef}>
        <header className="app-dialog-header">
          <h2>{title}</h2>
          <button className="app-dialog-close" type="button" aria-label="关闭弹窗" onClick={onClose} ref={closeRef}><X size={20} /></button>
        </header>
        <div className="app-dialog-body">{children}</div>
      </section>
    </div>,
    document.body,
  );
}
