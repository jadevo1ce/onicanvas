import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store';
import { useUnitPreferences } from '../units/useUnitPreferences';
import type { Region } from '../diagnostics/solveOverview';
import type { AppDiagnostic } from '../diagnostics/types';
import { supplyTrialCount, testSupplyTrial, type TrialResult } from '../diagnostics/supplyTrial';
import { createSolveGraphChannel } from '../calculation/worker/solveGraphWorkerClient';

const button = 'oni-message-action';
type Preview = { context:object; choice:number; result?:TrialResult; running?:boolean };

export function SupplyTrial({issue,region,children}: {issue:AppDiagnostic; region?:Region; children:ReactNode}) {
  const { t, i18n } = useTranslation('diagnostics');
  const nodes = useStore(s => s.nodes);
  const edges = useStore(s => s.edges);
  const units = useUnitPreferences();
  const [preview,setPreview] = useState<Preview>();
  const request = useRef<AbortController | null>(null);
  const context = useMemo(() => ({
    total:region ? supplyTrialCount(nodes,issue,region) : 0,
  }),[issue,region,nodes,edges,units,i18n.language]);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  },[context]);
  if (!context.total) return <>{children}</>;
  const current = preview?.context === context ? preview : undefined;
  const result = current?.result;
  const status = current?.running ? 'running' : !current ? 'idle' : result?.status ?? 'incomplete';

  function close() {
    request.current?.abort();
    request.current = null;
    setPreview(undefined);
  }

  async function run(choice:number) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const channel = createSolveGraphChannel();
    controller.signal.addEventListener('abort',channel.cancel,{once:true});
    setPreview({context,choice,running:true});
    let answer: TrialResult | undefined;
    try {
      answer = await testSupplyTrial(useStore.getState(),issue,choice,channel.solve,controller.signal);
    } catch {
      // A timeout, cancellation or worker failure never authorizes any edit.
    } finally {
      channel.cancel();
      controller.signal.removeEventListener('abort',channel.cancel);
      if (request.current === controller) {
        // Keep ownership until close, replacement or unmount. Aborting a
        // completed preview invalidates its permission to apply the edit.
        setPreview({context,choice,result:answer});
      }
    }
  }

  function apply() {
    if (!result || !current) return;
    if (useStore.getState().applySupplyTrial(result)) close();
    else setPreview({context,choice:current.choice});
  }

  return (
    <>
      <section data-supply-trial={status} className="oni-message-trial">
        {!current ? (
          <button type="button" data-trial-start className={button} onClick={() => void run(0)}>
            {t('overview.trialRun')}
          </button>
        ) : (
          <>
            <div role="status" aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-2">
              <strong className="text-ink">{status === 'running' ? t('overview.trialPending')
                : status === 'ok' ? t('overview.trialOk')
                : status === 'other' ? t('overview.trialOther',{count:result?.remaining})
                : status === 'blocked' ? t('overview.trialBlocked') : t('overview.trialIncomplete')}</strong>
              {context.total > 1 && <span className="text-xs tabular-nums text-ink/70">
                {t('overview.trialIndex',{index:current.choice+1,total:context.total})}
              </span>}
            </div>
            {!!result?.changes.length && (
              <>
                <div className="mt-1 text-xs text-ink/70">{t('overview.trialCaps')}</div>
                <ul className="my-1 space-y-0.5">
                  {result.changes.map(line => (
                    <li key={line.id} className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                      <span className="mr-auto font-semibold">{line.name}</span>
                      <span className="oni-message-quantity text-ink/70">{line.before}</span>
                      <span><span aria-hidden="true">→ </span><span className="sr-only">{t('overview.trialArrow')} </span>
                        <strong className="oni-message-quantity">{line.after}</strong></span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {(status === 'ok' || status === 'other') && (
                <button type="button" data-trial-apply className={button} onClick={apply}>
                  {t('overview.trialApply')}
                </button>
              )}
              {context.total > 1 && !current.running && (
                <button type="button" data-trial-next className={button} onClick={() => void run((current.choice+1)%context.total)}>
                  {t('overview.trialAnother')}
                </button>
              )}
              <button type="button" data-trial-close className={button} onClick={close}>
                {current.running ? t('overview.trialStop') : t('overview.trialClose')}
              </button>
              {result?.changes.length ? <span className="ml-auto text-xs text-ink/60">{t('overview.trialNone')}</span> : null}
            </div>
          </>
        )}
      </section>
      {!current && children}
    </>
  );
}
