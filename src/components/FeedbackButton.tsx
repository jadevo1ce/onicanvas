import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { PROJECT_REPOSITORY_URL } from '../externalLinks';
import { GitHubStarLink } from './GitHubStarLink';

const BILIBILI_FEEDBACK_URL = 'https://www.bilibili.com/opus/1242656410972454920';

const FeedbackIcon = ({ size = 18 }: { size?: number }) => (
  <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
    <path d="M4.25 3.5h11.5A1.75 1.75 0 0 1 17.5 5.25v7A1.75 1.75 0 0 1 15.75 14H9l-4.25 3v-3.18a1.75 1.75 0 0 1-2-1.73V5.25A1.75 1.75 0 0 1 4.25 3.5Z" strokeLinejoin="round" />
    <path d="M6.25 7.25h7.5M6.25 10.25h5" strokeLinecap="round" />
  </svg>
);

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
    </svg>
  );
}

function BilibiliIcon() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="m8.5 3.5 3 3M19.5 3.5l-3 3" strokeLinecap="round" />
      <rect x="3" y="7" width="22" height="17" rx="4" />
      <path d="M9.5 13v4M18.5 13v4" strokeLinecap="round" />
    </svg>
  );
}

function ExternalLinkIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M9.5 2.5h4v4M13.25 2.75 7.5 8.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 8.5v3A1.5 1.5 0 0 1 10.5 13h-7A1.5 1.5 0 0 1 2 11.5v-7A1.5 1.5 0 0 1 3.5 3h3" strokeLinecap="round" />
    </svg>
  );
}

export function FeedbackButton({ open, onOpenChange }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('feedback');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onOpenChange(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onOpenChange, open]);

  return (
    <>
      <div
        className="oni-project-actions absolute right-4 top-[76px] z-40 flex items-center gap-4 text-[12px] font-semibold text-ink-soft"
        style={{ textShadow: '0 1px 2px var(--color-paper), 0 0 3px var(--color-paper)' }}
      >
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-haspopup="dialog"
          className="oni-feedback-entry flex items-center gap-1.5 transition hover:text-codex-maroon hover:underline hover:underline-offset-4"
          title={t('entry.feedbackTitle')}
        >
          <FeedbackIcon size={14} />
          {t('entry.feedback')}
        </button>
        <GitHubStarLink className="inline-flex items-center justify-center gap-1.5 hover:text-accent hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring" />
      </div>

      {open && (
        <div
          className="oni-feedback-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-overlay p-4 backdrop-blur-[1px]"
          onMouseDown={(event) => { if (event.target === event.currentTarget) onOpenChange(false); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-title"
            data-escape-layer="feedback-modal"
            className="oni-feedback-dialog oni-floating-window oni-mobile-fullscreen w-full max-w-[480px] border border-border bg-surface px-6 py-5 shadow-[var(--shadow-dialog)]"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="flex items-start">
              <span className="mr-3 mt-0.5 text-accent"><FeedbackIcon size={20} /></span>
              <div>
                <h2 id="feedback-title" className="text-[15px] font-bold text-ink">{t('dialog.title')}</h2>
                <p className="mt-0.5 text-[11px] text-ink-soft">{t('dialog.subtitle')}</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={t('dialog.close')}
                className="oni-floating-close -mr-2 -mt-1 ml-auto grid h-8 w-8 place-items-center text-ink-soft transition-colors hover:text-ink"
              >
                <CloseIcon />
              </button>
            </header>

            <div className="mt-5">
              <p className="text-[13px] leading-6 text-ink">{t('discussion.description')}</p>

              <a
                href={`${PROJECT_REPOSITORY_URL}/issues`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 flex min-h-11 items-center gap-2 bg-surface-subtle px-4 text-[13px] font-bold text-ink hover:bg-surface-hover hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                {t('discussion.github')}
                <ExternalLinkIcon />
              </a>

              <a
                href={BILIBILI_FEEDBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onOpenChange(false)}
                className="group mt-2 flex items-center gap-3 bg-surface-subtle px-4 py-3 transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center bg-accent-fill text-on-accent transition group-hover:bg-accent-hover">
                  <BilibiliIcon />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13px] font-bold text-ink transition group-hover:text-accent">
                    {t('discussion.linkTitle')}
                    <ExternalLinkIcon />
                  </span>
                  <span className="mt-0.5 block text-[11px] text-ink-soft">{t('discussion.linkDescription')}</span>
                </span>
              </a>

              <p className="mt-4 text-[11px] leading-5 text-ink-soft">{t('discussion.hint')}</p>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
