import { useTranslation } from 'react-i18next';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MessageMark, MessageText, MessageToggle } from './CanvasMessage';
import { useStore } from '../store';
import { presentIssue } from '../diagnostics/presentDiagnostic';
import { issueKind, type reviewKind } from '../diagnostics/solveOverview';
import { useUnitPreferences } from '../units/useUnitPreferences';
import { SupplyTrial } from './SupplyTrial';

const compactLimit = 3;

// Only the selected issue owns a live preview. Selecting an action always
// refers to the original issue and node IDs, even when labels coincide.
export function ConflictBanner({ review }: { review?: ReturnType<typeof reviewKind> } = {}) {
  const { t } = useTranslation('diagnostics');
  const conflict = useStore(s => s.conflict);
  const diagnostics = useStore(s => s.diagnostics);
  const nodes = useStore(s => s.nodes);
  const edges = useStore(s => s.edges);
  const dirty = useStore(s => s.solveDirty);
  const status = useStore(s => s.solveStatus);
  const interruption = useStore(s => s.solveIncomplete);
  const applyDiagnosticRemedy = useStore(s => s.applyDiagnosticRemedy);
  const inspectDiagnosticNode = useStore(s => s.inspectDiagnosticNode);
  const [opened, setOpened] = useState<string>();
  const [showAll, setShowAll] = useState(false);
  const banner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The "more" button moves below the new rows when a list grows.
    if (showAll) banner.current?.querySelectorAll<HTMLButtonElement>('[data-message-toggle]')[compactLimit]?.focus();
  }, [showAll]);
  useUnitPreferences();
  const visible = diagnostics.filter(d => d.blocking || d.severity === 'warning')
    .sort((a,b) => Number(b.blocking) - Number(a.blocking));
  const primary = visible.find(d => d.id === opened) ?? visible[0];
  const regions = useStore(s => s.solveTrace.conflictRegions);
  const region = regions?.find(r => r.diagnosticIds.includes(primary?.id));
  const stale = status !== 'idle' || (dirty && primary?.source !== 'topology' && review !== 'budget');
  const key = primary?.id ?? review ?? 'conflict';
  const compact = opened !== key;
  useEffect(() => {
    if (stale || opened !== key) setOpened(undefined);
  }, [stale, key, opened]);
  useEffect(() => setShowAll(false), [diagnostics]);
  if (!primary && !conflict?.messages.length && !review) return null;
  if (stale) return (
    <div className="oni-message-notice" role="status">
      <MessageMark tone="notice" />
      {t(status !== 'idle' ? 'overview.checking' : 'overview.waiting')}
    </div>
  );
  const toggleLabel = t(compact ? 'overview.restore' : 'overview.compact');
  if (review && !primary) {
    return (
      <div className="oni-message" data-result-review={review} data-collapsed={compact}>
        <MessageToggle title={t(`results.headings.${review}`)} open={!compact}
          tone={review === 'multiple-solutions' ? 'notice' : 'warning'} label={toggleLabel}
          onToggle={() => setOpened(compact ? key : undefined)} />
        {!compact && (
          <p className="oni-message-body oni-scroll" data-copyable>
            {t(`results.details.${review}`, {
              explored: interruption?.exploredNodes, budget: interruption?.nodeBudget,
            })}
          </p>
        )}
      </div>
    );
  }

  const kind = primary ? issueKind(primary,region) : 'unlocated';
  const presentation = primary ? presentIssue(primary,nodes,region,edges) : null;
  const title = presentation?.title ?? t('banner.fallbackTitle');
  const summaries = compact && primary ? (showAll ? visible : visible.slice(0,compactLimit)) : [primary];
  const edits = presentation?.remedies.slice(0,3) ?? [];
  // Settings are manual actions, never a promise that changing that one
  // value will fix everything. A joint supply edit requires a trial.
  const settings = presentation?.checks?.slice(0, 3 - edits.length) ?? [];
  return (
    <div ref={banner} className="oni-canvas-error-hint oni-message" data-diagnostic-kind={kind} data-collapsed={compact}>
      {summaries.map(issue => {
        const area = issue && regions?.find(r => r.diagnosticIds.includes(issue.id));
        return <MessageToggle key={issue?.id ?? key} tone="warning" open={!compact}
          title={!issue || issue === primary ? title : presentIssue(issue,nodes,area,edges).title}
          label={toggleLabel} onToggle={() => setOpened(compact ? issue?.id ?? key : undefined)} />;
      })}
      {compact && visible.length > compactLimit && (
        <button type="button" className="oni-message-more" aria-expanded={showAll}
          onClick={() => setShowAll(value => !value)}>
          {showAll ? t('overview.showFewerIssues') : t('overview.moreIssues', { count:visible.length - compactLimit })}
        </button>
      )}
      {!compact && (
        <div key={key} className="oni-message-body oni-scroll" data-copyable>
          <p><MessageText text={presentation?.detail ?? t('banner.fallbackDetail', {
            messages: conflict?.messages.join(t('banner.messageSeparator')),
          })} /></p>
          {primary && (
            <SupplyTrial issue={primary} region={!dirty && !interruption ? region : undefined}>
              {edits.map((remedy,i) => (
                <button key={remedy.id} type="button" className="oni-message-action"
                  title={t('banner.applyFixTitle')} aria-label={t('banner.applyFixAria',{index:i+1,label:remedy.label})}
                  onClick={() => applyDiagnosticRemedy(primary.id,remedy.id)}>
                  <MessageText text={remedy.label} />
                </button>
              ))}
              {settings.map(check => (
                <button key={check.nodeId} type="button" className="oni-message-action"
                  data-diagnostic-check={check.nodeId} aria-label={t('banner.settingsAria',{label:check.label})}
                  onClick={() => { if (inspectDiagnosticNode(check.nodeId,true)) setOpened(undefined); }}>
                  <MessageText text={t('banner.adjustSetting',{label:check.label})} />
                </button>
              ))}
            </SupplyTrial>
          )}
        </div>
      )}
    </div>
  );
}
