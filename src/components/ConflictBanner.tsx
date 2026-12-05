import { useTranslation } from 'react-i18next';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { presentDiagnostic } from '../diagnostics/presentDiagnostic';

function WarningOutlineIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-[52px] w-[42px] self-center text-warning"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3.25 21 20.25H3L12 3.25Z" strokeWidth="1.8" />
      <path d="M12 8.4v5.8" strokeWidth="2" />
      <path d="M12 17.45h.01" strokeWidth="2.6" />
    </svg>
  );
}

// 结构化诊断占用画布原快捷提示的位置：图标固定占前两行，解决方案从第三行横跨整行。
export function ConflictBanner() {
  const { t } = useTranslation('diagnostics');
  const conflict = useStore((s) => s.conflict);
  const diagnostics = useStore((s) => s.diagnostics);
  const nodes = useStore((s) => s.nodes);
  const applyDiagnosticRemedy = useStore((s) => s.applyDiagnosticRemedy);
  const inspectDiagnosticNode = useStore((s) => s.inspectDiagnosticNode);
  const [expanded, setExpanded] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);
  const visibleDiagnostics = diagnostics.filter((diagnostic) => (
    diagnostic.blocking || diagnostic.severity === 'warning'
  ));
  const primary = visibleDiagnostics.find((diagnostic) => diagnostic.blocking) ?? visibleDiagnostics[0];
  useEffect(() => setExpanded(false), [primary?.id]);
  const presentation = primary ? presentDiagnostic(primary, nodes) : null;
  useLayoutEffect(() => {
    const banner = bannerRef.current;
    const shell = banner?.closest<HTMLElement>('.oni-app-shell');
    if (!banner || !shell || !presentation?.checks?.length) return;
    const update = () => shell.style.setProperty('--oni-diagnostic-bottom',
      `${Math.ceil(banner.getBoundingClientRect().bottom - shell.getBoundingClientRect().top + 12)}px`);
    update();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : undefined;
    observer?.observe(banner);
    window.addEventListener('resize', update);
    return () => { observer?.disconnect(); window.removeEventListener('resize', update);
      shell.style.removeProperty('--oni-diagnostic-bottom'); };
  }, [primary?.id, presentation?.checks?.length, expanded]);
  if (!primary && (!conflict || !conflict.messages.length)) return null;
  const extraCount = visibleDiagnostics.length - 1;
  return (
    <div ref={bannerRef} className="oni-canvas-error-hint pointer-events-none grid max-w-[min(1120px,calc(100vw-32px))] grid-cols-[42px_minmax(0,1fr)] gap-x-4 whitespace-normal text-left">
      <WarningOutlineIcon />
      {presentation ? (
        <>
          <div className="min-w-0 self-center text-[16px] font-medium leading-[1.4] text-ink/55">
            <span className="font-semibold text-warning">{presentation.title}</span>
            <span>{t('banner.detailSeparator')}{presentation.detail}</span>
            {extraCount > 0 && <span className="ml-1 font-semibold text-ink/55">{t('banner.additionalIssues', { count: extraCount })}</span>}
          </div>
          {!!presentation.checks?.length && (
            <div className="pointer-events-auto col-span-2 mt-2 grid max-h-[min(38vh,320px)] gap-2 overflow-y-auto text-[13px] leading-[1.45]">
              {(expanded ? presentation.checks : presentation.checks.slice(0, 3)).map(check => (
                <div key={check.nodeId} data-diagnostic-check={check.nodeId} className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-semibold text-ink/80">{check.label}</span>
                    <span className="text-[11px] text-ink/50">{t(check.confirmed ? 'banner.confirmedBlocker' : 'banner.reviewSetting')}</span>
                    <button type="button" className="font-medium text-warning hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring/30"
                      aria-label={t('banner.locateAria', { label: check.label })}
                      onClick={() => inspectDiagnosticNode(check.nodeId, false)}>{t('banner.locate')}</button>
                    <button type="button" className="font-medium text-warning hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring/30"
                      aria-label={t('banner.settingsAria', { label: check.label })}
                      onClick={() => inspectDiagnosticNode(check.nodeId, true)}>{t('banner.settings')}</button>
                  </div>
                  <p className="mt-0.5 text-ink/55">{check.detail}</p>
                </div>
              ))}
              {presentation.checks.length > 3 && <button type="button" className="justify-self-start font-medium text-warning hover:underline"
                onClick={() => setExpanded(value => !value)}>{expanded ? t('banner.collapse')
                  : t('banner.expandChecks', { count: presentation.checks.length - 3 })}</button>}
            </div>
          )}
          {presentation.remedies.length > 0 && (
            <div className="col-span-2 mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[16px] font-medium leading-[1.4]">
              <span className="font-semibold text-warning">{t('banner.suggestedFix')}</span>
              {presentation.remedies.slice(0, 2).map((remedy, index) => (
                <button
                  key={remedy.id}
                  type="button"
                  className="pointer-events-auto border-0 bg-transparent p-0.5 font-medium text-warning transition hover:text-accent hover:underline hover:decoration-warning hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30"
                  title={t('banner.applyFixTitle')}
                  aria-label={t('banner.applyFixAria', { index: index + 1, label: remedy.label })}
                  onClick={() => applyDiagnosticRemedy(primary!.id, remedy.id)}
                >
                  {index + 1}. {remedy.label}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="min-w-0 self-center">
          <div className="text-[16px] font-semibold leading-[1.4] text-warning">{t('banner.fallbackTitle')}</div>
          <div className="mt-1.5 text-[16px] font-medium leading-[1.4] text-ink/55">
            {t('banner.fallbackDetail', { messages: conflict!.messages.join(t('banner.messageSeparator')) })}
          </div>
        </div>
      )}
    </div>
  );
}
