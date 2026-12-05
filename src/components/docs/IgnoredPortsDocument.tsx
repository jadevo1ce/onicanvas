import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { projectProcessNodeProviderPorts } from '../../calculation/integration/providerProjection';
import { iconUrl, nameOf } from '../../data/database';
import { flowDisplayValue, flowUnitLabel } from '../../units/flowPresentation';
import { processPortKey } from '../../processPortState';
import type { ProcessNodeData } from '../../types';
import { RecipeFlow } from '../recipe/RecipeFlow';
import { IgnoredPortsGraph } from './IgnoredPortsGraph';

const EXAMPLE_PROCESS: ProcessNodeData = {
  kind: 'process', processId: 'c:Raptor:Meat', recipeIds: [], count: 8, pinned: true,
  critter: { tame: true, fed: true, happiness: 8, foodIds: ['Meat'], replenish: 'adult' },
};

export const IGNORED_PORTS_SECTIONS = [
  { id: 'ignored-ports-use', titleKey: 'ignoredPortsGuide.use.title' },
  { id: 'ignored-ports-example', titleKey: 'ignoredPortsGuide.example.title' },
  { id: 'ignored-ports-calculation', titleKey: 'ignoredPortsGuide.calculation.title' },
  { id: 'ignored-ports-restore', titleKey: 'ignoredPortsGuide.restore.title' },
] as const;

function Section({ index, children }: { index: number; children: ReactNode }) {
  const { t } = useTranslation('calculation');
  const section = IGNORED_PORTS_SECTIONS[index];
  return (
    <section id={section.id} className="scroll-mt-6 border-t border-divider py-10 md:py-12">
      <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-ink/92 md:text-[27px]">{t(section.titleKey)}</h2>
      <div className="mt-5 space-y-5 text-[15px] leading-7 text-ink/68 md:text-[16px]">{children}</div>
    </section>
  );
}

/** A local demonstration using real coefficients; it never edits the user's canvas. */
function IgnoredPortExample() {
  const { t } = useTranslation('calculation');
  const { t: tDetail } = useTranslation('detail');
  const [ignoredPorts, setIgnoredPorts] = useState<ReadonlySet<string>>(() => new Set());
  const count = EXAMPLE_PROCESS.count!;
  const ports = useMemo(() => projectProcessNodeProviderPorts(EXAMPLE_PROCESS)
    .map(({ port, rate }) => ({ materialId: port.materialId, direction: port.direction, rate })), []);
  const inputs = ports.filter((port) => port.direction === 'input');
  const outputs = ports.filter((port) => port.direction === 'output');
  const interactivePort = (port: typeof ports[number]) => {
    const key = processPortKey(port);
    const ignored = ignoredPorts.has(key);
    return {
      ...port,
      ignored,
      toggleLabel: tDetail(ignored ? 'driver.restorePort' : 'driver.ignorePort', { material: nameOf(port.materialId) }),
      onToggle: () => setIgnoredPorts((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    };
  };

  return (
    <div className="space-y-5" data-ignored-ports-demo>
      <div className="mx-auto max-w-[410px] border border-border bg-surface-subtle p-3 md:p-4" data-ignored-ports-demo-controls>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink/75">
          <h3 className="font-semibold">{t('ignoredPortsGuide.example.configuration')}</h3>
          <span>{t('ignoredPortsGuide.example.quantity', { count })}</span>
        </div>
        <RecipeFlow entityIcon={iconUrl('Raptor')} inputs={inputs.map(interactivePort)} outputs={outputs.map(interactivePort)}
          active maxPortsPerRow={3} minPortRows={2} />
      </div>
      <p className="text-center text-[13px] leading-6 text-ink/60">{t('ignoredPortsGuide.example.instruction')}</p>
      <p aria-live="polite" className="text-center text-[14px] font-medium text-accent">
        {t(ignoredPorts.size ? 'ignoredPortsGuide.example.ignored' : 'ignoredPortsGuide.example.included', { count: ignoredPorts.size })}
      </p>
      <div className="space-y-5">
        <div className="min-w-0 border border-divider p-3" data-ignored-ports-demo-summary>
          <h3 className="text-[14px] font-semibold text-ink/85">{t('ignoredPortsGuide.example.summary')}</h3>
          <div className="mt-4 grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-6">
            {[...inputs, ...outputs].map((port) => (
              <div key={`${port.direction}:${port.materialId}`} className="flex min-w-0 flex-col items-center text-center">
                <img src={iconUrl(port.materialId)} alt="" className="h-8 w-8 object-contain" />
                <span className="mt-1 text-[11px] leading-4 text-ink/65">{nameOf(port.materialId)}</span>
                <span className={`mt-0.5 text-[12px] font-semibold leading-4 ${port.direction === 'input' ? 'text-danger' : 'text-success'}`}>
                  {port.direction === 'input' ? '−' : '+'}{flowDisplayValue(port.materialId, port.rate * count)}
                </span>
                <span className="text-[10px] leading-4 text-ink/55">{flowUnitLabel(port.materialId)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="min-w-0 overflow-hidden border border-divider" data-ignored-ports-demo-canvas>
          <div className="p-3">
            <h3 className="text-[14px] font-semibold text-ink/85">{t('ignoredPortsGuide.example.canvas')}</h3>
            <p className="mt-1 text-[12px] leading-5 text-ink/55">{t('ignoredPortsGuide.example.graphHint')}</p>
          </div>
          <IgnoredPortsGraph process={EXAMPLE_PROCESS} ports={ports} ignored={ignoredPorts} />
        </div>
      </div>
    </div>
  );
}

export function IgnoredPortsDocument() {
  const { t } = useTranslation('calculation');
  return (
    <main className="mx-auto min-w-0 max-w-[940px] px-5 pb-14 pt-10 md:px-10 md:pb-20 md:pt-14 lg:px-12">
      <header className="max-w-[760px] pb-10 md:pb-12">
        <p className="mb-3 text-[13px] font-medium text-ink/50">{t('ignoredPortsGuide.header.eyebrow')}</p>
        <h1 className="text-[34px] font-semibold leading-tight tracking-[-0.035em] text-ink/94 md:text-[40px]">{t('ignoredPortsGuide.header.title')}</h1>
        <p className="mt-4 max-w-[720px] text-[17px] leading-8 text-ink/75 md:text-[19px]">{t('ignoredPortsGuide.header.description')}</p>
      </header>

      <Section index={0}>
        <ol className="list-decimal space-y-3 pl-5">
          {(['open', 'toggle', 'restore'] as const).map((step) => <li key={step}>{t(`ignoredPortsGuide.use.${step}`)}</li>)}
        </ol>
        <p className="border-l-2 border-accent/45 pl-4 text-ink/85">{t('ignoredPortsGuide.use.scope')}</p>
      </Section>

      <Section index={1}>
        <p>{t('ignoredPortsGuide.example.description', { critter: nameOf('Raptor') })}</p>
        <IgnoredPortExample />
        <p className="text-[13px] leading-6 text-ink/55">{t('ignoredPortsGuide.example.localOnly')}</p>
      </Section>

      <Section index={2}>
        <dl className="space-y-5">
          {(['solver', 'canvas', 'summary'] as const).map((rule) => (
            <div key={rule}>
              <dt className="font-semibold text-ink/85">{t(`ignoredPortsGuide.calculation.${rule}.title`)}</dt>
              <dd className="mt-1">{t(`ignoredPortsGuide.calculation.${rule}.description`)}</dd>
            </div>
          ))}
        </dl>
        <p>{t('ignoredPortsGuide.calculation.pending')}</p>
        <p className="border-l-2 border-accent/45 pl-4 text-ink/85">{t('ignoredPortsGuide.calculation.game')}</p>
      </Section>

      <Section index={3}>
        <p>{t('ignoredPortsGuide.restore.connections')}</p>
        <p>{t('ignoredPortsGuide.restore.persistence')}</p>
        <p>{t('ignoredPortsGuide.restore.when')}</p>
      </Section>
    </main>
  );
}
