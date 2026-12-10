import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { GITHUB_REPO_URL } from '../externalLinks';
import {
  CANVAS_SHORTCUTS,
  DOCUMENT_SHORTCUTS,
  SHORTCUT_GESTURE,
  TOOL_SHORTCUTS,
  type ShortcutEntry,
} from '../canvasShortcuts';

const SHORTCUT_TEXT_KEYS = {
  hand: { label: 'help.shortcuts.hand.label', detail: 'help.shortcuts.hand.detail' },
  box: { label: 'help.shortcuts.box.label', detail: 'help.shortcuts.box.detail' },
  priority: { label: 'help.shortcuts.priority.label', detail: 'help.shortcuts.priority.detail' },
  cut: { label: 'help.shortcuts.cut.label', detail: 'help.shortcuts.cut.detail' },
  'pan-view': { label: 'help.shortcuts.pan-view.label' },
  'add-panel': { label: 'help.shortcuts.add-panel.label' },
  'reset-zoom': { label: 'help.shortcuts.reset-zoom.label' },
  'zoom-wheel': { label: 'help.shortcuts.zoom-wheel.label' },
  'zoom-in': { label: 'help.shortcuts.zoom-in.label' },
  'zoom-out': { label: 'help.shortcuts.zoom-out.label' },
  'temporary-box': { label: 'help.shortcuts.temporary-box.label', detail: 'help.shortcuts.temporary-box.detail' },
  'priority-level': { label: 'help.shortcuts.priority-level.label', detail: 'help.shortcuts.priority-level.detail' },
  duplicate: { label: 'help.shortcuts.duplicate.label' },
  delete: { label: 'help.shortcuts.delete.label' },
  cancel: { label: 'help.shortcuts.cancel.label' },
  undo: { label: 'help.shortcuts.undo.label' },
  redo: { label: 'help.shortcuts.redo.label' },
  open: { label: 'help.shortcuts.open.label' },
  save: { label: 'help.shortcuts.save.label' },
  help: { label: 'help.shortcuts.help.label' },
} as const;

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
    </svg>
  );
}

function ShortcutKeys({ combos }: { combos: ShortcutEntry['combos'] }) {
  const { t } = useTranslation('shell');
  const presentKey = (key: string) => {
    if (key === SHORTCUT_GESTURE.wheel) return t('help.gestures.wheel');
    if (key === SHORTCUT_GESTURE.drag) return t('help.gestures.drag');
    return key;
  };
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
      {combos.map((combo, comboIndex) => (
        <span key={combo.join('-')} className="contents">
          {comboIndex > 0 && <span className="px-0.5 text-[10px] font-medium text-ink/42">{t('help.or')}</span>}
          <span className="inline-flex items-center gap-1">
            {combo.map((key) => (
              <kbd key={key} className="min-w-6 rounded-[3px] border border-border bg-control px-1.5 py-1 text-center font-mono text-[10px] font-medium leading-none text-fg-muted">
                {presentKey(key)}
              </kbd>
            ))}
          </span>
        </span>
      ))}
    </div>
  );
}

function ShortcutSection({ title, entries }: { title: string; entries: readonly ShortcutEntry[] }) {
  const { t } = useTranslation('shell');
  return (
    <section>
      <h3 className="border-b border-divider pb-2 text-[14px] font-semibold text-fg">{title}</h3>
      <div>
        {entries.map((entry) => {
          const textKeys = SHORTCUT_TEXT_KEYS[entry.id as keyof typeof SHORTCUT_TEXT_KEYS];
          return <div key={entry.id} className="flex min-h-11 items-center gap-5 border-b border-divider py-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-ink/80">{textKeys ? t(textKeys.label) : entry.label}</div>
              {textKeys && 'detail' in textKeys && (
                <div className="mt-0.5 text-[11px] font-normal leading-4 text-ink/48">{t(textKeys.detail)}</div>
              )}
            </div>
            <ShortcutKeys combos={entry.combos} />
          </div>;
        })}
      </div>
    </section>
  );
}

export function HelpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation('shell');
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => dialogRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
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

  return (
    <div
      className="fixed inset-0 z-[108] flex items-center justify-center bg-overlay p-4 backdrop-blur-[1px] max-md:p-0"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onOpenChange(false); }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-dialog-title"
        data-escape-layer="help-modal"
        className="oni-floating-window oni-mobile-fullscreen flex max-h-[calc(100vh-2rem)] w-full max-w-[920px] flex-col overflow-hidden border border-border bg-surface shadow-[var(--shadow-dialog)] outline-none max-md:h-full max-md:max-h-none max-md:border-0 max-md:shadow-none"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center px-7 pb-4 pt-6 max-md:px-5 max-md:pb-3 max-md:pt-5">
          <h2 id="help-dialog-title" className="text-[18px] font-semibold tracking-[-0.01em] text-ink/84">{t('help.title')}</h2>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={t('help.close')}
            className="oni-floating-close ml-auto grid h-9 w-9 place-items-center text-ink/45 transition-colors hover:text-ink focus-visible:text-ink focus-visible:outline-none"
          >
            <CloseIcon />
          </button>
        </header>
        <div className="mx-7 shrink-0 border-t border-divider max-md:mx-5" />

        <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7 pt-5 max-md:px-5 max-md:pb-6">
          <p className="mb-7 max-w-[720px] text-[13px] font-normal leading-6 text-ink/56">
            {t('help.intro')}{' '}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent underline underline-offset-4 hover:text-accent-hover"
            >
              {t('help.repository')}
            </a>
          </p>
          <div className="grid grid-cols-2 items-start gap-10 max-md:grid-cols-1 max-md:gap-7">
            <ShortcutSection title={t('help.sections.tools')} entries={TOOL_SHORTCUTS} />
            <div className="space-y-8">
              <ShortcutSection title={t('help.sections.canvas')} entries={CANVAS_SHORTCUTS} />
              <ShortcutSection title={t('help.sections.document')} entries={DOCUMENT_SHORTCUTS} />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
