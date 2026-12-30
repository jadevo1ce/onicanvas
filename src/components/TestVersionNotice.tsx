import { useLayoutEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { FLOW_ENGINE_REPO_URL, GITHUB_REPO_URL } from '../externalLinks';
import { GitHubIcon } from './GitHubIcon';

// v1 recorded every dismissal. Only an explicit opt-out hides this announcement on future visits.
export const OPEN_SOURCE_NOTICE_STORAGE_KEY = 'oni-canvas.open-source-notice.v2';

type NoticeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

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

export function setOpenSourceNoticeOptOut(
  optOut: boolean,
  storage: NoticeStorage | null = defaultNoticeStorage(),
): void {
  if (!storage) return;
  try {
    if (optOut) storage.setItem(OPEN_SOURCE_NOTICE_STORAGE_KEY, '1');
    else storage.removeItem(OPEN_SOURCE_NOTICE_STORAGE_KEY);
  } catch {
    // Without storage the notice still closes for this page and returns on reload.
  }
}

export function TestVersionNotice() {
  const { t } = useTranslation('shell');
  const { t: tCommon } = useTranslation('common');
  const [open, setOpen] = useState(() => shouldShowOpenSourceNotice());
  const dialogRef = useRef<HTMLDialogElement>(null);
  const enterRef = useRef<HTMLButtonElement>(null);
  const dismiss = () => setOpen(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    dialog.showModal();
    enterRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [open]);

  if (!open) return null;

  const linkClass = 'font-semibold text-accent underline decoration-accent/45 underline-offset-2 hover:decoration-current';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="test-version-notice-title"
      data-escape-layer="test-version-notice"
      className="oni-floating-window m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[526px] flex-col overflow-hidden border border-border bg-surface p-0 text-fg shadow-[var(--shadow-dialog)] backdrop:bg-overlay open:flex"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      // Keep window shortcuts and the document underneath from consuming Escape before native cancel.
      onKeyDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="min-h-0 space-y-3.5 overflow-y-auto overscroll-contain px-5 py-5 text-[14px] leading-[1.7] sm:px-7 sm:py-6">
        <header>
          <div className="text-[15px] font-black leading-none tracking-[-0.035em]">
            <span className="text-accent">{tCommon('app.brandAccent')}</span>
            <span className="text-fg-muted">{tCommon('app.brandBody')}</span>
          </div>
          <h2 id="test-version-notice-title" className="mt-2.5 text-balance text-[19px] font-bold leading-snug sm:text-[21px]">
            {t('openSourceNotice.title')}
          </h2>
        </header>
        <p>
          <Trans
            t={t}
            i18nKey="openSourceNotice.intro"
            components={{
              engine: <a href={FLOW_ENGINE_REPO_URL} target="_blank" rel="noopener noreferrer" className={linkClass} />,
              strong: <strong />,
            }}
          />
        </p>
        <blockquote className="border-l-[3px] border-accent/55 pl-3.5 text-[13.5px] text-fg-muted">
          {t('openSourceNotice.language')}
        </blockquote>
        <p>
          <Trans t={t} i18nKey="openSourceNotice.accuracy" components={{ strong: <strong /> }} />
        </p>
        <p className="text-[12px] leading-5 text-fg-muted">
          <Trans
            t={t}
            i18nKey="openSourceNotice.license"
            components={{
              canvasRepo: <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className={linkClass} />,
            }}
          />
        </p>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-divider bg-surface-subtle px-5 py-3 sm:px-7 sm:py-3.5">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-fg">
          <input
            type="checkbox"
            className="oni-checkbox cursor-pointer"
            onChange={(event) => setOpenSourceNoticeOptOut(event.currentTarget.checked)}
          />
          {t('openSourceNotice.dontShowAgain')}
        </label>
        <div className="flex grow justify-end gap-2.5">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={dismiss}
            className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[6px] border border-border bg-control px-3 text-[13px] font-bold text-fg transition hover:border-accent/45 hover:bg-surface-hover hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:px-4"
          >
            <GitHubIcon size={15} />
            {t('openSourceNotice.starAction')}
          </a>
          <button
            ref={enterRef}
            type="button"
            onClick={dismiss}
            className="inline-flex h-10 items-center justify-center whitespace-nowrap rounded-[6px] bg-accent-fill px-4 text-[13px] font-bold text-on-accent transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:px-5"
          >
            {t('openSourceNotice.enter')}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
