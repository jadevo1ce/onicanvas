import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GitHubStarLink } from './GitHubStarLink';

const SEEN_KEY = 'oni-canvas-open-source-notice-seen';

export function OpenSourceNotice() {
  const { t } = useTranslation('shell');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const enterButtonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem(SEEN_KEY) !== '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    dialog.showModal();
    enterButtonRef.current?.focus();
    return () => dialog.close();
  }, [open]);

  function dismiss() {
    try {
      window.localStorage.setItem(SEEN_KEY, '1');
    } catch {
      // The visitor can still dismiss the notice when browser storage is unavailable.
    }
    setOpen(false);
  }

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="open-source-notice-title"
      data-escape-layer="open-source-notice"
      className="oni-floating-window m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[500px] overflow-y-auto border border-border bg-surface p-0 text-ink shadow-[var(--shadow-dialog)] backdrop:bg-overlay"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }
      }}
    >
      <div className="space-y-3 px-5 py-5 sm:px-6">
        <h2 id="open-source-notice-title" className="text-xl font-bold text-ink">{t('openSourceNotice.title')}</h2>
        <p className="text-sm leading-6">{t('openSourceNotice.invitation')}</p>
        <p className="text-sm leading-6">{t('openSourceNotice.star')}</p>
        <p className="text-xs leading-5 text-ink-soft">{t('openSourceNotice.license')}</p>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-divider bg-surface-subtle px-5 py-4 sm:px-6">
        <GitHubStarLink onClick={dismiss} className="inline-flex min-h-11 items-center justify-center gap-2 border border-border bg-control px-4 text-[13px] font-bold text-fg hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-focus-ring" />
        <button
          ref={enterButtonRef}
          type="button"
          onClick={dismiss}
          className="min-h-11 bg-accent-fill px-5 text-[13px] font-bold text-on-accent hover:bg-accent-hover focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          {t('openSourceNotice.enter')}
        </button>
      </footer>
    </dialog>
  );
}
