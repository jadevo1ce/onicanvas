import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

type CanvasView = { id: string; title: string; trigger: HTMLButtonElement };
type CanvasViewer = {
  activeId?: string;
  target: HTMLDivElement | null;
  open: (view: CanvasView) => void;
  updateTitle: (id: string, title: string) => void;
};
const CanvasViewerContext = createContext<CanvasViewer | null>(null);

/** Keep the document mounted so its scroll position and example settings survive viewing a graph. */
export function DocumentCanvasViewer({ children }: { children: ReactNode }) {
  const { t } = useTranslation('calculation');
  const [view, setView] = useState<CanvasView | null>(null);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setView(null);
    requestAnimationFrame(() => view?.trigger.focus({ preventScroll: true }));
  }, [view]);
  const updateTitle = useCallback((id: string, title: string) => {
    setView(current => current?.id === id && current.title !== title ? { ...current, title } : current);
  }, []);
  const context = useMemo(() => ({ activeId: view?.id, target, open: setView, updateTitle }),
    [view?.id, target, updateTitle]);

  useEffect(() => {
    if (!view) return;
    backRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    };
    const onMessage = (event: MessageEvent) => {
      // Sandboxed examples have an opaque origin. Only accept the visible viewer's own frame.
      const frame = viewerRef.current?.querySelector('iframe');
      if (frame && event.source === frame.contentWindow && event.data?.type === 'oni-doc-canvas-escape') close();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('message', onMessage);
    };
  }, [view, close]);

  return (
    <CanvasViewerContext.Provider value={context}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className={`flex min-h-0 flex-1 ${view ? 'invisible' : ''}`} inert={view != null} aria-hidden={view != null || undefined}>
          {children}
        </div>
        {view && (
          <div ref={viewerRef} className="absolute inset-0 flex min-h-0 flex-col bg-surface" data-document-canvas-viewer>
            <header className="flex min-h-[76px] shrink-0 items-center gap-3 border-b border-divider px-5 pr-16 max-md:min-h-[64px] max-md:px-3 max-md:pr-14">
              <button ref={backRef} type="button" onClick={close}
                className="flex min-h-10 shrink-0 items-center gap-1.5 rounded px-2 text-[13px] font-medium text-ink/75 hover:bg-surface-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-focus-ring">
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="m8 4-6 6 6 6M2 10h16" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {t('learning.backToDocument')}
              </button>
              <h2 className="min-w-0 flex-1 truncate border-l border-divider pl-3 text-[14px] font-semibold text-ink/85" title={view.title}>{view.title}</h2>
            </header>
            <div ref={setTarget} className="relative min-h-0 flex-1 overflow-hidden" />
          </div>
        )}
      </div>
    </CanvasViewerContext.Provider>
  );
}

export function ExpandableDocumentCanvas({ title, children }: {
  title: string;
  children: (expanded: boolean) => ReactNode;
}) {
  const { t } = useTranslation('calculation');
  const viewer = useContext(CanvasViewerContext);
  const id = useId();
  const expanded = viewer?.activeId === id;
  useEffect(() => {
    if (expanded) viewer?.updateTitle(id, title);
  }, [expanded, viewer?.updateTitle, id, title]);
  return (
    <div className="relative" data-document-canvas-preview>
      {children(false)}
      {viewer && (
        <button type="button" onClick={(event) => viewer.open({ id, title, trigger: event.currentTarget })}
          className="absolute right-2 top-2 z-10 flex min-h-10 items-center gap-1.5 rounded border border-border bg-surface px-3 text-[12px] font-medium text-ink/80 shadow-sm hover:bg-surface-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-focus-ring"
          aria-label={t('learning.expandCanvasLabel', { title })}>
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M7 2H2v5m11-5h5v5M2 13v5h5m11-5v5h-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {t('learning.expandCanvas')}
        </button>
      )}
      {/* Render from the live example instead of freezing its theme, locale and title at opening. */}
      {expanded && viewer?.target && createPortal(children(true), viewer.target)}
    </div>
  );
}
