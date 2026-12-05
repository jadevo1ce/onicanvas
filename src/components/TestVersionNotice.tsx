import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { BILIBILI_DEVELOPER_COLUMN_URL } from '../externalLinks';

function NoticeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <path d="M12 3.5 21 20H3L12 3.5Z" strokeLinejoin="round" />
      <path d="M12 9v5" strokeLinecap="round" />
      <circle cx="12" cy="17.25" r=".9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function TestVersionNotice() {
  const { t } = useTranslation('shell');
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-overlay p-4 backdrop-blur-[1px]">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="test-version-notice-title"
        data-escape-layer="test-version-notice"
        className="oni-floating-window flex max-h-[calc(100vh-2rem)] w-full max-w-[620px] flex-col overflow-hidden border border-border bg-surface shadow-[var(--shadow-dialog)]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-center gap-3 px-6 py-4">
          <span className="text-accent"><NoticeIcon /></span>
          <div>
            <div className="mb-0.5 text-[10px] font-bold tracking-[0.14em] text-accent">{t('testNotice.eyebrow')}</div>
            <h2 id="test-version-notice-title" className="text-[17px] font-bold text-ink">{t('testNotice.title')}</h2>
          </div>
        </header>

        <div className="min-h-0 space-y-4 overflow-y-auto px-6 py-5 text-[13px] leading-6 text-ink">
          <p className="font-semibold">{t('testNotice.welcome')}</p>

          <p>{t('testNotice.development')}</p>

          <p>
            <Trans
              i18nKey="testNotice.accuracy"
              ns="shell"
              components={{ feedback: <span className="font-bold text-accent" /> }}
            />
          </p>

          <p className="text-ink-soft">{t('testNotice.support')}</p>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 bg-surface-subtle px-6 py-4">
          <a
            href={BILIBILI_DEVELOPER_COLUMN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center justify-center border border-border bg-control px-5 py-2.5 text-[13px] font-bold text-fg transition hover:border-accent/45 hover:bg-surface-hover hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            {t('testNotice.developerAction')}
          </a>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="bg-accent-fill px-6 py-2.5 text-[13px] font-bold text-on-accent transition hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            {t('testNotice.enter')}
          </button>
        </footer>
      </section>
    </div>
  );
}
