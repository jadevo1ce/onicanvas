import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLocalizedDate } from '../i18n/format';
import {
  CanvasDocumentError,
  canvasDocumentErrorTranslationKey,
  decodeCanvasDocument,
  type CanvasDocumentErrorCode,
} from '../persistence/canvasDocument';
import { countCanvasContents, shareRouteFromPathname } from '../shareLink';
import { useStore } from '../store';
import { ShareIcon } from './ShareDialog';

type ReadyShare = {
  id: string;
  archive: string;
  createdAt: string;
  expiresAt: string;
  title: string;
  updatedAt: string;
  nodeCount: number;
  edgeCount: number;
  migratedTransport: boolean;
};

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; error: SharedCanvasError }
  | { kind: 'ready'; share: ReadyShare };

export type SharedCanvasErrorCode =
  | 'invalidLink'
  | 'expired'
  | 'unavailable'
  | 'loadFailed'
  | 'openFailed';

type SharedCanvasError =
  | { kind: 'share'; code: SharedCanvasErrorCode }
  | { kind: 'canvas-document'; code: CanvasDocumentErrorCode };

export function sharedCanvasHttpErrorCode(status: number, body: string): SharedCanvasErrorCode {
  let serverCode: string | undefined;
  try {
    const payload = JSON.parse(body) as unknown;
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      const error = (payload as Record<string, unknown>).error;
      if (typeof error === 'string') serverCode = error;
    }
  } catch {
    // HTTP status remains the stable fallback when the response is not JSON.
  }
  if (serverCode === 'share_expired' || status === 410) return 'expired';
  if (serverCode === 'share_not_found' || serverCode === 'not_found' || status === 404) return 'unavailable';
  if (serverCode === 'internal_error' || status >= 500) return 'loadFailed';
  return 'unavailable';
}

function leaveSharePath() {
  window.history.replaceState(null, '', '/');
}

function downloadArchive(share: ReadyShare) {
  const url = URL.createObjectURL(new Blob([share.archive], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `oni-canvas-share-${share.id}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function SharedCanvasDialog() {
  const { t } = useTranslation(['share', 'common']);
  const [route] = useState(() => shareRouteFromPathname(window.location.pathname));
  const isShowcase = route?.kind === 'showcase';
  const [dismissed, setDismissed] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [state, setState] = useState<LoadState>(() => (
    route?.id ? { kind: 'loading' } : { kind: 'error', error: { kind: 'share', code: 'invalidLink' } }
  ));
  const hasCurrentCanvas = useStore((store) => store.nodes.length > 0 || store.edges.length > 0);

  const formatDate = (value: string) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return t('dates.unknown');
    return formatLocalizedDate(date, {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  };

  useEffect(() => {
    if (!route?.id) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(`/api/${isShowcase ? 'showcases' : 'shares'}/${encodeURIComponent(route.id!)}`, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        const archive = await response.text();
        if (!response.ok) {
          setState({
            kind: 'error',
            error: { kind: 'share', code: sharedCanvasHttpErrorCode(response.status, archive) },
          });
          return;
        }
        const document = decodeCanvasDocument(archive);
        const counts = countCanvasContents(document);
        setState({
          kind: 'ready',
          share: {
            id: route.id!,
            archive,
            createdAt: response.headers.get('X-Share-Created-At') || '',
            expiresAt: response.headers.get('X-Share-Expires-At') || '',
            title: isShowcase ? decodeURIComponent(response.headers.get('X-Share-Title') || '') : '',
            updatedAt: response.headers.get('X-Share-Updated-At') || '',
            migratedTransport: document.migration != null,
            ...counts,
          },
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setState({
          kind: 'error',
          error: error instanceof CanvasDocumentError
            ? { kind: 'canvas-document', code: error.code }
            : { kind: 'share', code: 'loadFailed' },
        });
      }
    };
    void load();
    return () => controller.abort();
  }, [route?.id, isShowcase]);

  if (!route || dismissed) return null;

  const close = () => {
    leaveSharePath();
    setDismissed(true);
  };

  const openShare = (share: ReadyShare) => {
    if (hasCurrentCanvas && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    try {
      useStore.getState().importCanvas(share.archive);
      leaveSharePath();
      setDismissed(true);
      // Import explains changed transport semantics and unresolved directions.
      // A generic success toast must not overwrite that migration notice.
      if (!share.migratedTransport) useStore.getState().setNotice(t('open.openedNotice'));
    } catch (error) {
      setState({
        kind: 'error',
        error: error instanceof CanvasDocumentError
          ? { kind: 'canvas-document', code: error.code }
          : { kind: 'share', code: 'openFailed' },
      });
    }
  };

  const errorMessage = state.kind === 'error'
    ? state.error.kind === 'canvas-document'
      ? t('open.errors.invalidCanvas', {
        reason: t(canvasDocumentErrorTranslationKey(state.error.code), { ns: 'common' }),
      })
      : t(`open.errors.${state.error.code}`)
    : '';

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-overlay p-4 backdrop-blur-[1px]">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="shared-canvas-title"
        data-escape-layer="shared-canvas-modal"
        className="oni-floating-window flex w-full max-w-[520px] flex-col overflow-hidden border border-border bg-surface shadow-[var(--shadow-dialog)]"
      >
        <header className="flex items-center gap-3 border-b border-divider px-5 py-4">
          <span className="text-accent"><ShareIcon size={21} /></span>
          <div>
            <div className="mb-0.5 text-[10px] font-bold tracking-[0.12em] text-accent">{t(isShowcase ? 'showcase.eyebrow' : 'open.eyebrow')}</div>
            <h2 id="shared-canvas-title" className="text-[16px] font-bold text-ink">{isShowcase && state.kind === 'ready' ? state.share.title : t(isShowcase ? 'showcase.title' : 'open.title')}</h2>
          </div>
        </header>

        <div className="px-5 py-5">
          {state.kind === 'loading' && (
            <div className="py-8 text-center text-[13px] text-ink-soft">{t('open.loading')}</div>
          )}

          {state.kind === 'error' && (
            <>
              <div className="border border-danger-border bg-danger-surface px-3 py-3 text-[13px] text-danger">{errorMessage}</div>
              <div className="mt-5 flex justify-end">
                <button type="button" onClick={close} className="bg-accent-fill px-5 py-2 text-[12px] font-bold text-on-accent hover:bg-accent-hover">
                  {t('open.actions.returnToCanvas')}
                </button>
              </div>
            </>
          )}

          {state.kind === 'ready' && (
            <>
              <p className="text-[13px] leading-6 text-ink">
                {t(isShowcase ? 'showcase.description' : 'open.description')}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-px border border-border bg-divider text-[11px]">
                <div className="bg-surface-raised px-3 py-2"><span className="text-ink-soft">{t('open.content')}</span><div className="mt-0.5 font-bold text-ink">{t('open.nodeCount', { count: state.share.nodeCount })} · {t('open.connectionCount', { count: state.share.edgeCount })}</div></div>
                <div className="bg-surface-raised px-3 py-2"><span className="text-ink-soft">{t(isShowcase ? 'showcase.updatedAt' : 'open.createdAt')}</span><div className="mt-0.5 font-bold text-ink">{formatDate(isShowcase ? state.share.updatedAt : state.share.createdAt)}</div></div>
              </div>
              <div className="mt-2 text-[10px] text-ink-soft">{isShowcase ? t('showcase.permanent') : t('open.expiresAt', { date: formatDate(state.share.expiresAt) })}</div>

              {confirmReplace && (
                <div className="mt-4 border border-warning-border bg-warning-surface px-3 py-2.5 text-[12px] leading-5 text-warning">
                  {t('open.replaceWarning')}
                </div>
              )}

              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button type="button" onClick={close} className="border border-border bg-control px-4 py-2 text-[12px] font-bold text-fg hover:bg-surface-hover">
                  {t('open.actions.returnToCanvas')}
                </button>
                <button type="button" onClick={() => downloadArchive(state.share)} className="border border-border bg-control px-4 py-2 text-[12px] font-bold text-fg hover:bg-surface-hover">
                  {t('open.actions.downloadJson')}
                </button>
                {confirmReplace && (
                  <button type="button" onClick={() => setConfirmReplace(false)} className="border border-border bg-control px-4 py-2 text-[12px] font-bold text-fg hover:bg-surface-hover">
                    {t('open.actions.cancelReplace')}
                  </button>
                )}
                <button type="button" onClick={() => openShare(state.share)} className="bg-accent-fill px-5 py-2 text-[12px] font-bold text-on-accent hover:bg-accent-hover">
                  {confirmReplace ? t('open.actions.confirmReplace') : t('open.actions.openCopy')}
                </button>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
