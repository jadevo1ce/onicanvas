import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StaticUiFigure } from './QuickStartDocument';
import { BreakpointCutDemo } from './BreakpointCutDemo';
import { ExampleDownload, SettlementGuide } from './SettlementGuide';

export const BALANCE_BREAKPOINT_SECTIONS = [
  { id: 'breakpoint-hatch', titleKey: 'balanceBreakpoint.hatch.title' },
  { id: 'breakpoint-loop', titleKey: 'balanceBreakpoint.loop.title' },
  { id: 'breakpoint-advanced', titleKey: 'balanceBreakpoint.advanced.title' },
] as const;

function Section({ index, children }: { index: number; children: ReactNode }) {
  const { t } = useTranslation('calculation');
  const section = BALANCE_BREAKPOINT_SECTIONS[index];
  return (
    <section id={section.id} className="scroll-mt-6 border-t border-divider py-8 md:py-10">
      <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-ink/92 md:text-[27px]">
        {t(section.titleKey)}
      </h2>
      <div className="mt-5 space-y-5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
        {children}
      </div>
    </section>
  );
}

export function ReadMore({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  const keepDisclosureKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.stopPropagation();
    // Canvas shortcuts can cancel Space before it reaches the native disclosure.
    if (event.key === ' ') {
      event.preventDefault();
      const details = event.currentTarget.parentElement;
      if (event.type === 'keydown' && !event.repeat && details instanceof HTMLDetailsElement) {
        details.open = !details.open;
      }
    }
  };
  return (
    <details id={id} className="group/reading scroll-mt-6 rounded-lg border border-divider bg-surface-subtle/30" data-breakpoint-reading>
      <summary onKeyDown={keepDisclosureKey} onKeyUp={keepDisclosureKey}
        className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-[14px] font-medium leading-6 text-ink/75 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        {title}
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"
          className="h-4 w-4 shrink-0 transition-transform group-open/reading:rotate-180 motion-reduce:transition-none">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </summary>
      <div className="space-y-4 px-4 pb-5 text-[14px] leading-6 text-ink/65">{children}</div>
    </details>
  );
}

function CalculationRules() {
  const { t } = useTranslation('calculation');
  return (
    <>
      <p>{t('balanceBreakpoint.rules.cut')}</p>
      <p className="font-medium text-ink/85">{t('balanceBreakpoint.rules.own')}</p>
      <h3 className="font-semibold text-ink/85">{t('balanceBreakpoint.rules.implicitTitle')}</h3>
      <dl className="divide-y divide-divider border-y border-divider">
        {(['fromSupply', 'fromDemand', 'neither'] as const).map((item) => (
          <div key={item} className="grid gap-1 py-3 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-5">
            <dt className="font-medium text-ink/85">{t(`balanceBreakpoint.rules.${item}.title`)}</dt>
            <dd>{t(`balanceBreakpoint.rules.${item}.description`)}</dd>
          </div>
        ))}
      </dl>
      <p>{t('balanceBreakpoint.rules.limits.description')} {t('balanceBreakpoint.rules.closed')}</p>
      <p>{t('balanceBreakpoint.note')}</p>
    </>
  );
}

function HatchDetails() {
  const { t } = useTranslation('calculation');
  const [mode, setMode] = useState<'demand' | 'supply'>('demand');
  return (
    <>
      <p>{t('balanceBreakpoint.cutDemo.caption')}</p>
      <p>{t('balanceBreakpoint.hatch.changeDescription')}</p>
      <div role="group" aria-label={t('balanceBreakpoint.hatch.controls')} className="grid grid-cols-2 gap-2">
        {(['demand', 'supply'] as const).map((option) => (
          <button key={option} type="button" aria-pressed={mode === option} onClick={() => setMode(option)}
            className={`rounded-md border px-3 py-2.5 text-[13px] leading-5 transition-colors sm:text-[14px] ${mode === option
              ? 'border-accent/50 bg-accent/10 font-semibold text-accent'
              : 'border-divider text-ink/60 hover:bg-ink/[0.04]'}`}>
            {t(`balanceBreakpoint.hatch.${option}.button`)}
          </button>
        ))}
      </div>
      <StaticUiFigure resource={`breakpoint-hatch-${mode}`} device="desktop"
        title={t(`balanceBreakpoint.hatch.${mode}.frameTitle`)}
        caption={t('balanceBreakpoint.hatch.caption')} height="clamp(280px, 38vw, 340px)" />
      <dl className="grid grid-cols-3 gap-3 border-y border-divider py-4">
        {(['count', 'rock', 'food'] as const).map((item) => (
          <div key={item}>
            <dt className="text-[12px] leading-5 text-ink/55">{t(`balanceBreakpoint.hatch.metrics.${item}`)}</dt>
            <dd className="mt-1 text-[17px] font-semibold tabular-nums text-ink/88 sm:text-[19px]">
              {t(`balanceBreakpoint.hatch.${mode}.${item}`)}
            </dd>
          </div>
        ))}
      </dl>
      <p aria-live="polite" className="font-medium text-ink/85">{t(`balanceBreakpoint.hatch.${mode}.reason`)}</p>
      <ExampleDownload resource={`breakpoint-hatch-${mode}`} />
    </>
  );
}

function HatchExample() {
  const { t } = useTranslation('calculation');
  return (
    <>
      <p>{t('balanceBreakpoint.learning.hatchBrief')}</p>
      <BreakpointCutDemo />
      <ReadMore title={t('balanceBreakpoint.learning.rulesMore')} id="breakpoint-rules">
        <CalculationRules />
      </ReadMore>
      <ReadMore title={t('balanceBreakpoint.learning.hatchMore')}>
        <HatchDetails />
      </ReadMore>
    </>
  );
}

function AdvancedExample() {
  const { t } = useTranslation('calculation');
  const [variant, setVariant] = useState<'baseline' | 'single' | 'double'>('baseline');
  return (
    <>
      <p>{t('balanceBreakpoint.learning.advancedBrief')}</p>
      <div role="group" aria-label={t('balanceBreakpoint.learning.advancedControls')} className="grid grid-cols-3 gap-2">
        {(['baseline', 'single', 'double'] as const).map((option) => (
          <button key={option} type="button" aria-pressed={variant === option} onClick={() => setVariant(option)}
            className={`min-h-12 rounded-md border px-2 py-2 text-[12px] leading-5 transition-colors sm:px-3 sm:text-[14px] ${variant === option
              ? 'border-accent/50 bg-accent/10 font-semibold text-accent'
              : 'border-divider text-ink/60 hover:bg-ink/[0.04]'}`}>
            {t(`balanceBreakpoint.learning.stages.${option}`)}
          </button>
        ))}
      </div>
      <StaticUiFigure
        resource={`breakpoint-${variant}`}
        device="desktop"
        title={t(`balanceBreakpoint.${variant}.frameTitle`)}
        caption={t(`balanceBreakpoint.${variant}.caption`)}
        height="clamp(420px, 62vw, 560px)"
      />
      <dl className="grid grid-cols-2 gap-4 border-y border-divider py-4">
        {(['plants', 'eggs'] as const).map((item) => (
          <div key={item}>
            <dt className="text-[13px] text-ink/55">{t(`balanceBreakpoint.metrics.${item}`)}</dt>
            <dd className="mt-1 text-[18px] font-semibold tabular-nums text-ink/88">
              {t(`balanceBreakpoint.${variant}.${item}`)}
            </dd>
          </div>
        ))}
      </dl>
      <p aria-live="polite" className="font-medium text-ink/85">{t(`balanceBreakpoint.learning.results.${variant}`)}</p>
      <ExampleDownload resource={`breakpoint-${variant}`} />
      <ReadMore key={variant} title={t(`balanceBreakpoint.learning.explanations.${variant}`)}>
        <p>{t('balanceBreakpoint.advanced.description')}</p>
        <p>{t('balanceBreakpoint.rules.context')}</p>
        {variant === 'baseline' && (
          <h3 className="font-semibold text-ink/85">{t('balanceBreakpoint.baseline.reasonTitle')}</h3>
        )}
        <p>{t(`balanceBreakpoint.${variant}.reason`)}</p>
        {variant === 'single' && <p>{t('balanceBreakpoint.single.calculation')}</p>}
        <dl className="grid grid-cols-2 gap-4 border-t border-divider pt-4">
          {(['ice', 'dew'] as const).map((item) => (
            <div key={item}>
              <dt>{t(`balanceBreakpoint.metrics.${item}`)}</dt>
              <dd className="font-semibold text-ink/85">{t(`balanceBreakpoint.${variant}.${item}`)}</dd>
            </div>
          ))}
        </dl>
      </ReadMore>
    </>
  );
}

function LoopExample() {
  const { t } = useTranslation('calculation');
  const [mode, setMode] = useState<'closed' | 'import'>('closed');
  return (
    <>
      <p>{t('balanceBreakpoint.learning.loopBrief')}</p>
      <div role="group" aria-label={t('balanceBreakpoint.loop.controls')} className="grid grid-cols-2 gap-2">
        {(['closed', 'import'] as const).map((option) => (
          <button key={option} type="button" aria-pressed={mode === option} onClick={() => setMode(option)}
            className={`rounded-md border px-3 py-2.5 text-[13px] leading-5 transition-colors sm:text-[14px] ${mode === option
              ? 'border-accent/50 bg-accent/10 font-semibold text-accent'
              : 'border-divider text-ink/60 hover:bg-ink/[0.04]'}`}>
            {t(`balanceBreakpoint.loop.${option}.button`)}
          </button>
        ))}
      </div>
      <StaticUiFigure resource={`breakpoint-loop-${mode}`} device="desktop"
        title={t(`balanceBreakpoint.loop.${mode}.frameTitle`)}
        caption={t('balanceBreakpoint.loop.caption')} height="clamp(390px, 57vw, 500px)" />
      <p aria-live="polite" className="font-medium text-ink/85">{t(`balanceBreakpoint.learning.loopResults.${mode}`)}</p>
      <ExampleDownload resource={`breakpoint-loop-${mode}`} />
      {mode === 'import' && (
        <dl className="grid grid-cols-3 gap-3 border-y border-divider py-4">
          {(['demand', 'recovered', 'external'] as const).map((item) => (
            <div key={item}>
              <dt className="text-[12px] leading-5 text-ink/55">{t(`balanceBreakpoint.loop.metrics.${item}`)}</dt>
              <dd className="mt-1 text-[17px] font-semibold tabular-nums text-ink/88 sm:text-[19px]">
                {t(`balanceBreakpoint.loop.values.${item}`)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <ReadMore title={t('balanceBreakpoint.learning.loopMore')}>
        <p>{t('balanceBreakpoint.loop.amounts')}</p>
        <p>{t(`balanceBreakpoint.loop.${mode}.reason`)}</p>
        <p className="border-l-2 border-accent/45 pl-4 font-medium text-ink/85">{t('balanceBreakpoint.loop.equation')}</p>
        <h3 className="font-semibold text-ink/85">{t('balanceBreakpoint.loop.cutTitle')}</h3>
        <p>{t('balanceBreakpoint.loop.cutRule')}</p>
      </ReadMore>
    </>
  );
}

export function BalanceBreakpointDocument() {
  const { t } = useTranslation('calculation');
  return (
    <main className="mx-auto min-w-0 max-w-[940px] px-5 pb-14 pt-10 md:px-10 md:pb-20 md:pt-14 lg:px-12">
      <header className="max-w-[760px] pb-8 md:pb-10">
        <p className="mb-3 text-[13px] font-medium text-ink/50">{t('balanceBreakpoint.header.eyebrow')}</p>
        <h1 className="text-[34px] font-semibold leading-tight tracking-[-0.035em] text-ink/94 md:text-[40px]">
          {t('balanceBreakpoint.header.title')}
        </h1>
        <p className="mt-4 max-w-[720px] text-[17px] leading-8 text-ink/75 md:text-[19px]">
          {t('balanceBreakpoint.header.description')}
        </p>
        <SettlementGuide />
      </header>

      <Section index={0}>
        <HatchExample />
      </Section>

      <Section index={1}>
        <LoopExample />
      </Section>

      <Section index={2}>
        <ReadMore title={t('balanceBreakpoint.learning.advancedMore')}>
          <AdvancedExample />
        </ReadMore>
      </Section>
    </main>
  );
}
