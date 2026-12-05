import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

export function DocsModal({ title, subtitle, onClose, children }: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation('interaction');
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div data-escape-layer="docs-modal" className="fixed inset-0 z-[90] flex items-center justify-center bg-overlay p-4" onMouseDown={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="oni-floating-window flex max-w-full flex-col overflow-hidden border border-border bg-surface shadow-[var(--shadow-dialog)]"
        style={{ width: 'min(720px, calc(100vmin - 32px))', aspectRatio: '1 / 1' }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-divider bg-surface px-6 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[17px] font-semibold tracking-[-0.01em] text-ink/84">{title}</h2>
            {subtitle != null && <div className="mt-0.5 truncate text-[11px] font-normal text-ink/44">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose}
            className="oni-floating-close flex h-8 w-8 shrink-0 items-center justify-center text-3xl leading-none text-ink-soft transition-colors hover:text-ink"
            aria-label={t('documentation.close')}>
            ×
          </button>
        </header>
        <main className="oni-scroll flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </section>
    </div>,
    document.body,
  );
}
