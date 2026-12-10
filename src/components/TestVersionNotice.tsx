import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GITHUB_REPO_URL } from '../externalLinks';
import { GitHubIcon } from './GitHubIcon';

export const OPEN_SOURCE_NOTICE_STORAGE_KEY = 'oni-canvas.open-source-notice.v1';

type NoticeStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultNoticeStorage(): NoticeStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function shouldShowOpenSourceNotice(storage: NoticeStorage | null = defaultNoticeStorage()): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(OPEN_SOURCE_NOTICE_STORAGE_KEY) !== '1';
  } catch {
    return true;
  }
}

export function markOpenSourceNoticeDismissed(storage: NoticeStorage | null = defaultNoticeStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(OPEN_SOURCE_NOTICE_STORAGE_KEY, '1');
  } catch {
    // Storage unavailable (e.g. private browsing); still dismiss for the current session.
  }
}

export function TestVersionNotice() {
  const { t } = useTranslation('shell');
  const { t: tCommon } = useTranslation('common');
  const [open, setOpen] = useState(() => shouldShowOpenSourceNotice());

  const dismiss = useCallback(() => {
    markOpenSourceNoticeDismissed();
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      dismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dismiss, open]);

  if (!open) return null;

  const brandAccent = tCommon('app.brandAccent');
  const brandBody = tCommon('app.brandBody');

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-overlay p-4 backdrop-blur-[1px]">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="test-version-notice-title"
        data-escape-layer="test-version-notice"
        className="oni-floating-window flex max-h-[calc(100vh-2rem)] w-full max-w-[476px] flex-col overflow-hidden border border-border bg-surface shadow-[var(--shadow-dialog)]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="px-7 pt-6">
          <h2
            id="test-version-notice-title"
            className="whitespace-nowrap text-[23px] font-black leading-none tracking-[-0.045em]"
            aria-label={t('openSourceNotice.title')}
          >
            <span className="text-codex-maroon/90">{brandAccent}</span>
            <span className="text-ink/72">{brandBody}</span>
          </h2>
        </header>

        <div className="min-h-0 space-y-3 overflow-y-auto px-7 pb-6 pt-4 text-[13.5px] leading-[1.7] text-ink">
          <p>{t('openSourceNotice.intro')}</p>
          <p>{t('openSourceNotice.starPitch')}</p>
          <p className="pt-1.5 text-[12px] leading-5 text-ink-soft">{t('openSourceNotice.license')}</p>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2.5 border-t border-divider bg-surface-subtle px-7 py-3.5">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={dismiss}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[6px] border border-border bg-control px-4 text-[13px] font-bold text-fg transition hover:border-accent/45 hover:bg-surface-hover hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <GitHubIcon size={15} />
            {t('openSourceNotice.starAction')}
          </a>
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex h-10 items-center justify-center rounded-[6px] bg-accent-fill px-5 text-[13px] font-bold text-on-accent transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            {t('openSourceNotice.enter')}
          </button>
        </footer>
      </section>
    </div>
  );
}
