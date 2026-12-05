import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StaticUiFigure } from './QuickStartDocument';
import { ReadMore } from './BalanceBreakpointDocument';
import { ExampleDownload, SettlementGuide } from './SettlementGuide';

export const PROCESS_ALL_SECTIONS = [
  { id: 'process-all-eggs', titleKey: 'processAll.eggs.title' },
  { id: 'process-all-scope', titleKey: 'processAll.scope.title' },
  { id: 'process-all-rules', titleKey: 'processAll.rules.title' },
] as const;

export function ProcessAllDocument() {
  const { t } = useTranslation('calculation');
  const [eggMode, setEggMode] = useState<'held' | 'used'>('held');
  const [both, setBoth] = useState(false);
  return (
    <main className="mx-auto min-w-0 max-w-[940px] px-5 pb-14 pt-10 md:px-10 md:pb-20 md:pt-14 lg:px-12">
      <header className="pb-8">
        <p className="mb-3 text-[13px] font-medium text-ink/50">{t('processAll.eyebrow')}</p>
        <h1 className="text-[34px] font-semibold tracking-[-0.035em] text-ink/94 md:text-[40px]">{t('processAll.title')}</h1>
        <p className="mt-4 text-[17px] leading-8 text-ink/75">{t('processAll.description')}</p>
        <SettlementGuide />
      </header>
      <section id="process-all-eggs" className="scroll-mt-6 space-y-5 border-t border-divider py-8 text-[15px] leading-7 text-ink/68">
        <h2 className="text-[24px] font-semibold text-ink/92">{t('processAll.eggs.title')}</h2>
        <p>{t('processAll.eggs.setup')}</p>
        <div role="group" aria-label={t('processAll.eggs.controls')} className="grid grid-cols-2 gap-2">
          {(['held', 'used'] as const).map(mode => <button key={mode} type="button" aria-pressed={eggMode === mode}
            onClick={() => setEggMode(mode)} className={`min-h-12 rounded-md border px-2 py-2 text-[13px] leading-5 ${eggMode === mode
              ? 'border-accent/50 bg-accent/10 font-semibold text-accent' : 'border-divider text-ink/60 hover:bg-ink/[0.04]'}`}>
            {t(`processAll.eggs.${mode}.button`)}
          </button>)}
        </div>
        <p className="font-medium text-ink/85" aria-live="polite">{t(`processAll.eggs.${eggMode}.action`)}</p>
        <StaticUiFigure resource={`process-all-eggs-${eggMode}`} device="desktop" height="clamp(380px, 58vw, 510px)"
          title={t(`processAll.eggs.${eggMode}.frameTitle`)} caption={t('processAll.eggs.caption')} />
        <dl className="grid grid-cols-3 gap-3 border-y border-divider py-4">
          {(['count', 'processed', 'surplus'] as const).map(metric => <div key={metric}>
            <dt className="text-[12px] text-ink/55">{t(`processAll.eggs.metrics.${metric}`)}</dt>
            <dd className="mt-1 text-[17px] font-semibold text-ink/88">{t(`processAll.eggs.${eggMode}.${metric}`)}</dd>
          </div>)}
        </dl>
        <p>{t(`processAll.eggs.${eggMode}.reason`)}</p>
        <ExampleDownload resource={`process-all-eggs-${eggMode}`} />
      </section>
      <section id="process-all-scope" className="scroll-mt-6 space-y-5 border-t border-divider py-8 text-[15px] leading-7 text-ink/68">
        <h2 className="text-[24px] font-semibold text-ink/92">{t('processAll.scope.title')}</h2>
        <p>{t('processAll.scope.description')}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[14px]">
            <thead><tr className="border-b border-divider">{(['material', 'production', 'consumption', 'surplus'] as const)
              .map(key => <th key={key} className="p-2 font-medium">{t(`processAll.scope.columns.${key}`)}</th>)}</tr></thead>
            <tbody>{(['meat', 'barbecue'] as const).map(key => <tr key={key} className="border-b border-divider">
              {(['material', 'production', 'consumption', 'surplus'] as const).map(column =>
                <td key={column} className="p-2">{t(`processAll.scope.${key}.${column}`)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <p>{t('processAll.scope.reason')}</p>
        <ReadMore title={t('processAll.scope.more')}>
          <div role="group" aria-label={t('processAll.scope.controls')} className="grid grid-cols-2 gap-2">
            {([false, true] as const).map(value => <button key={String(value)} type="button" aria-pressed={both === value}
              onClick={() => setBoth(value)} className={`min-h-12 rounded-md border px-2 py-2 ${both === value
                ? 'border-accent/50 bg-accent/10 text-accent' : 'border-divider'}`}>
              {t(value ? 'processAll.scope.bothButton' : 'processAll.scope.oneButton')}
            </button>)}
          </div>
          <StaticUiFigure resource={`process-all-barbecue-${both ? 'blocked' : 'used'}`} device="desktop" height="460px"
            title={t(both ? 'processAll.scope.bothButton' : 'processAll.scope.oneButton')} caption={t('processAll.scope.caption')} />
          <p aria-live="polite">{t(both ? 'processAll.scope.bothResult' : 'processAll.scope.oneResult')}</p>
          <ExampleDownload resource={`process-all-barbecue-${both ? 'blocked' : 'used'}`} />
        </ReadMore>
      </section>
      <section id="process-all-rules" className="scroll-mt-6 space-y-5 border-t border-divider py-8 text-[15px] leading-7 text-ink/68">
        <h2 className="text-[24px] font-semibold text-ink/92">{t('processAll.rules.title')}</h2>
        <dl className="space-y-5">{(['actual', 'scope', 'destination', 'conflict', 'defaults'] as const).map(key => <div key={key}>
          <dt className="font-semibold text-ink/85">{t(`processAll.rules.${key}.title`)}</dt>
          <dd className="mt-1">{t(`processAll.rules.${key}.description`)}</dd>
        </div>)}</dl>
      </section>
    </main>
  );
}
