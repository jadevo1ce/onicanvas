import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { formatLocalizedDate } from '../i18n/format';
import { useStore } from '../store';
import { SHARE_ARCHIVE_MAX_BYTES, SHARE_RETENTION_DAYS, shareUrl, systemShareData } from '../shareLink';
import { copyText } from '../clipboard';

type ShareResult = {
  id: string;
  createdAt: string;
  expiresAt: string;
  nodeCount: number;
  edgeCount: number;
};

export type ShareCreationErrorCode = 'rateLimited' | 'canvasTooLarge' | 'invalidCanvas' | 'createFailed';

export function shareCreationErrorCode(status: number, serverCode?: unknown): ShareCreationErrorCode {
  if (serverCode === 'rate_limited' || status === 429) return 'rateLimited';
  if (serverCode === 'canvas_too_large' || status === 413) return 'canvasTooLarge';
  if (serverCode === 'invalid_canvas' || serverCode === 'invalid_request' || status === 400) return 'invalidCanvas';
  return 'createFailed';
}

export function ShareIcon({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <circle cx="5" cy="10" r="2.25" />
      <circle cx="14.5" cy="5" r="2.25" />
      <circle cx="14.5" cy="15" r="2.25" />
      <path d="m7 9 5.4-2.9M7 11l5.4 2.9" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
    </svg>
  );
}

export function ShareDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation('share');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ShareResult | null>(null);
  const [link, setLink] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const actionRef = useRef<HTMLButtonElement>(null);
  const submittingRef = useRef(false);

  useEffect(() => { submittingRef.current = submitting; }, [submitting]);

  const formatDate = (value: string) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return value;
    return formatLocalizedDate(date, {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  };

  useEffect(() => {
    if (!open) return;
    setSubmitting(false);
    setError('');
    setResult(null);
    setLink('');
    setCopyNotice('');
    const timer = window.setTimeout(() => actionRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || submittingRef.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onOpenChange(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onOpenChange, open]);

  if (!open) return null;

  const createShare = async () => {
    const state = useStore.getState();
    if (state.nodes.length === 0) {
      setError(t('create.errors.emptyCanvas'));
      return;
    }
    const archive = state.exportCanvas();
    if (new TextEncoder().encode(archive).byteLength > SHARE_ARCHIVE_MAX_BYTES) {
      setError(t('create.errors.canvasTooLarge', { maximum: 5 }));
      return;
    }
    setSubmitting(true);
    setError('');
    setCopyNotice('');
    try {
      const response = await fetch('/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ canvas: JSON.parse(archive) }),
      });
      const payload = await response.json().catch(() => ({})) as Partial<ShareResult> & { error?: unknown };
      if (!response.ok || !payload.id || !payload.expiresAt) {
        const code = shareCreationErrorCode(response.status, payload.error);
        setError(t(`create.errors.${code}`, { maximum: 5 }));
        return;
      }
      const nextResult = payload as ShareResult;
      const nextLink = shareUrl(window.location.origin, nextResult.id);
      setResult(nextResult);
      setLink(nextLink);
      const copied = await copyText(nextLink);
      setCopyNotice(copied ? t('notices.linkCopied') : t('notices.linkReady'));
    } catch {
      setError(t('create.errors.createFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const copyLink = async () => {
    if (!link) return;
    try {
      const copied = await copyText(link);
      setCopyNotice(copied ? t('notices.linkCopied') : t('notices.copyDenied'));
    } catch {
      setCopyNotice(t('notices.copyDenied'));
    }
  };

  const systemShare = async () => {
    if (!link || !navigator.share) return;
    try {
      await navigator.share({
        ...systemShareData(link),
        title: t('systemShare.title'),
        text: t('systemShare.text', { link }),
      });
    } catch (shareError) {
      if (!(shareError instanceof DOMException && shareError.name === 'AbortError')) {
        setCopyNotice(t('notices.systemShareIncomplete'));
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-overlay p-4 backdrop-blur-[1px]"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onOpenChange(false); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-dialog-title"
        data-escape-layer="share-modal"
        className="oni-floating-window flex w-full max-w-[520px] flex-col overflow-hidden border border-border bg-surface shadow-[var(--shadow-dialog)]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex h-14 shrink-0 items-center border-b border-divider px-5">
          <span className="mr-2.5 text-accent"><ShareIcon size={20} /></span>
          <div>
            <h2 id="share-dialog-title" className="text-[15px] font-bold text-ink">{t('create.title')}</h2>
            <p className="text-[11px] text-ink-soft">{t('create.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            aria-label={t('create.close')}
            className="oni-floating-close ml-auto grid h-8 w-8 place-items-center text-ink-soft transition-colors hover:text-ink disabled:opacity-40"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="px-5 py-5">
          {!result ? (
            <>
              <div className="space-y-3 text-[13px] leading-6 text-ink">
                <p><Trans t={t} i18nKey="create.description" components={{ strong: <strong /> }} /></p>
                <p className="text-ink-soft">{t('create.retention', { count: SHARE_RETENTION_DAYS })}</p>
              </div>
              {error && <div className="mt-4 border border-danger-border bg-danger-surface px-3 py-2 text-[12px] text-danger">{error}</div>}
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  disabled={submitting}
                  className="border border-border bg-control px-4 py-2 text-[12px] font-bold text-fg transition hover:bg-surface-hover disabled:opacity-40"
                >
                  {t('actions.cancel')}
                </button>
                <button
                  ref={actionRef}
                  type="button"
                  onClick={() => void createShare()}
                  disabled={submitting}
                  className="bg-accent-fill px-5 py-2 text-[12px] font-bold text-on-accent transition hover:bg-accent-hover disabled:cursor-wait disabled:opacity-60"
                >
                  {submitting ? t('actions.generating') : t('actions.generateLink')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="border border-success-border bg-success-surface px-3 py-2.5 text-[12px] text-success">
                {t('result.generated')} · {t('result.nodeCount', { count: result.nodeCount })} · {t('result.connectionCount', { count: result.edgeCount })}
              </div>
              <label htmlFor="share-link" className="mt-4 block text-[11px] font-bold text-ink">{t('result.linkLabel')}</label>
              <input
                id="share-link"
                value={link}
                readOnly
                onFocus={(event) => event.currentTarget.select()}
                className="mt-1 w-full border border-border bg-control px-3 py-2.5 text-[12px] text-fg outline-none focus:border-accent focus:ring-2 focus:ring-focus-ring/25"
              />
              <div className="mt-2 flex items-center justify-between gap-3 text-[10px] text-ink-soft">
                <span>{t('result.expiresAt', { date: formatDate(result.expiresAt) })}</span>
                <span>{copyNotice}</span>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                {typeof navigator.share === 'function' && (
                  <button
                    type="button"
                    onClick={() => void systemShare()}
                    className="border border-border bg-control px-4 py-2 text-[12px] font-bold text-fg transition hover:bg-surface-hover"
                  >
                    {t('actions.systemShare')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="bg-accent-fill px-5 py-2 text-[12px] font-bold text-on-accent transition hover:bg-accent-hover"
                >
                  {t('actions.copyLink')}
                </button>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
