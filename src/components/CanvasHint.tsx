import { useLayoutEffect, useRef } from 'react';
import { reviewKind } from '../diagnostics/solveOverview';
import { isIntegerSearchIncompleteNotice, selectedNodesDeep, useStore } from '../store';
import { useTranslation } from 'react-i18next';
import type { PlacementSelection } from './Palette';
import { ConflictBanner } from './ConflictBanner';
import { canvasHintMode, hasConnectedDriverPair } from './canvasHintPriority';
import { useCanvasPersistenceNotice } from '../persistence/canvasPersistenceNotice';
import { builtinSystemDefaultName, SYSTEM_TEMPLATES } from '../data/systemTemplates';
import type { SupportedLocale } from '../i18n';

// Keep the original centered hint. Only a diagnostic needs an interactive panel.
export function CanvasHint({ paletteOpen, placement, inputMode, onCancelPlacement }: {
  paletteOpen: boolean;
  placement: PlacementSelection | null;
  inputMode: 'click' | 'drag';
  onCancelPlacement: () => void;
}) {
  const { t, i18n } = useTranslation('shell');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const builtinPlacementTemplate = placement?.payload.kind === 'system' && placement.payload.source === 'builtin'
    ? SYSTEM_TEMPLATES.find((template) => template.id === placement.payload.id)
    : undefined;
  const placementName = builtinPlacementTemplate
    ? builtinSystemDefaultName(builtinPlacementTemplate, locale)
    : placement?.name;
  const materialSelected = useStore((state) => (
    state.nodes.some((node) => node.selected && node.data.kind === 'material')
  ));
  const hasBlockingError = useStore((state) =>
    state.diagnostics.some((diagnostic) => diagnostic.blocking || diagnostic.severity === 'warning')
    || !!state.conflict?.messages.length);
  const isEmptyCanvas = useStore((state) => state.nodes.length === 0);
  const showConnectionOnboarding = useStore((state) => (
    state.nodes.length > 0 && !hasConnectedDriverPair(state.nodes, state.edges)
  ));
  const hasPanelSelection = useStore((state) => (
    selectedNodesDeep(state.nodes).some((node) => (
      node.data.kind === 'material'
      || node.data.kind === 'process'
      || node.data.kind === 'group'
    ))
  ));
  const review = useStore(s => s.solveStatus === 'idle' && (!s.solveDirty || !!s.solveIncomplete)
    && !s.conflict && !s.diagnostics.some(d => d.blocking || d.severity === 'warning')
    ? reviewKind(s.solveTrace, !!s.solveIncomplete) : undefined);
  const notice = useStore((state) => review === 'budget' && isIntegerSearchIncompleteNotice(state.notice)
    ? null : state.notice);
  const showUsageHints = useStore((state) => state.showUsageHints);
  const inspectedEdge = useStore(s => !!s.inspectedEdge);
  const preview = useStore(s => !!s.previewGroup);
  const persistenceNotice = useCanvasPersistenceNotice();
  const visibleNotice = notice ?? persistenceNotice.notice?.message ?? null;
  const visibleNoticeTone = notice ? 'warning' : persistenceNotice.notice?.tone ?? 'warning';
  const mode = canvasHintMode({
    hasNotice: !!visibleNotice,
    hasPlacement: placement != null,
    hasBlockingError,
    hasReview: !!review,
    showEmptyCanvas: isEmptyCanvas && !paletteOpen,
    showConnectionOnboarding,
    paletteOpen,
    hasPanelSelection,
    materialSelected,
  });

  // A temporary notice must not discard an in-flight supply trial.
  const result = hasBlockingError || (!!review && !isEmptyCanvas);
  const hint = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = hint.current;
    const shell = el?.closest<HTMLElement>('.oni-app-shell');
    if (!result || !preview || !el || !shell) return;
    const update = () => {
      const bottom = el.getBoundingClientRect().bottom - shell.getBoundingClientRect().top;
      shell.style.setProperty('--oni-diagnostic-bottom', `${Math.ceil(bottom + 8)}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--oni-diagnostic-bottom');
    };
  }, [result, preview]);

  if (mode === 'empty-canvas') return null;
  if (!showUsageHints && (
    mode === 'connection-onboarding'
    || mode === 'palette'
    || mode === 'material-merge'
    || mode === 'shortcuts'
  )) return null;

  return (
    <div ref={hint} data-result={result && !placement || undefined} data-fold-open={preview || undefined}
      data-panel-open={paletteOpen || hasPanelSelection || inspectedEdge || undefined}
      className="oni-canvas-hint pointer-events-none absolute left-1/2 top-[72px] z-10 flex -translate-x-1/2 select-none flex-col items-center whitespace-nowrap text-[13px] font-medium text-ink/35"
      role="status" aria-live="polite">
      {result && (
        <div hidden={!!placement} className="oni-diagnostic" onKeyDown={event => {
          if (event.key !== 'Escape' || event.defaultPrevented) return;
          const toggle = event.currentTarget.querySelector<HTMLButtonElement>('[data-message-toggle][aria-expanded="true"]');
          if (!toggle) return;
          event.preventDefault();
          event.stopPropagation();
          toggle.click();
          toggle.focus({ preventScroll: true });
        }}>
          <ConflictBanner key={review ?? 'issues'} review={review} />
        </div>
      )}
      {mode === 'notice' ? (
        <span className={`oni-canvas-notice pointer-events-auto flex max-w-[min(960px,calc(100vw-32px))] items-start justify-center gap-2 whitespace-normal text-center text-[16px] font-medium leading-[1.4] ${visibleNoticeTone === 'danger' ? 'text-danger' : 'text-warning'}`}>
          <span>{visibleNotice}</span>
          {!notice && persistenceNotice.notice && (
            <button type="button" onClick={persistenceNotice.dismiss} aria-label={t('hint.dismissSystemNotice')}
              className="oni-floating-close -mt-0.5 shrink-0 px-1 text-[18px] font-normal leading-none text-current opacity-65 transition-opacity hover:opacity-100">
              ×
            </button>
          )}
        </span>
      ) : mode === 'placement' && placement ? (
        <span className="oni-canvas-placement-active-hint pointer-events-auto flex max-w-[calc(100vw-24px)] items-center gap-3 text-left">
          <img src={placement.iconUrl} alt="" className="h-10 w-10 shrink-0 object-contain drop-shadow-sm"
            onError={(event) => (event.currentTarget.style.visibility = 'hidden')} />
          <span className="min-w-0">
            <span className="block max-w-40 truncate text-[13px] font-bold leading-tight text-ink/70">{placementName}</span>
            <span className="mt-0.5 block text-[11px] font-medium leading-tight text-ink/45">{t('hint.placeOnCanvas')}</span>
          </span>
          <button type="button" onClick={onCancelPlacement}
            className="shrink-0 border-0 bg-transparent px-1 py-2 text-[12px] font-bold leading-none text-codex-maroon/80">
            {t('actions.cancel', { ns: 'common' })}
          </button>
        </span>
      ) : result ? null : mode === 'connection-onboarding' ? (
        <span className="oni-canvas-connection-onboarding max-w-[min(960px,calc(100vw-32px))] whitespace-normal text-center">
          {t('hint.connectionOnboarding')}
        </span>
      ) : mode === 'palette' ? (
        <span className="oni-canvas-placement-hint">
          {inputMode === 'click' ? t('hint.paletteClick') : t('hint.paletteDrag')}
        </span>
      ) : mode === 'material-merge' ? (
        <span className="oni-canvas-merge-hint">{t('hint.mergeMaterials')}</span>
      ) : (
        <span className="oni-canvas-shortcut-hint inline-flex items-center gap-1.5">
          <span className="font-semibold text-ink/45">Shift</span>
          <span>{t('hint.boxSelect')}</span>
          <span className="px-1 text-ink/20">·</span>
          <span>{t('hint.zoom')}</span>
        </span>
      )}
    </div>
  );
}
