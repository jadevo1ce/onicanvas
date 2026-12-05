import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useResolvedTheme } from '../../theme/themePreference';
import { ExpandableDocumentCanvas } from './DocumentCanvasViewer';
import { documentationAssetUrl } from './documentationAssets';

type QuickStartDevice = 'desktop' | 'mobile';

type Props = {
  device: QuickStartDevice;
};

type StaticUiResource =
  | 'categories'
  | 'buildings'
  | 'driver-node'
  | 'driver-panel'
  | 'material-node'
  | 'material-panel'
  | 'solve-driver-panel'
  | 'solve-canvas'
  | 'solve-summary'
  | 'breakpoint-baseline'
  | 'breakpoint-single'
  | 'breakpoint-double'
  | 'breakpoint-hatch-demand'
  | 'breakpoint-hatch-normal'
  | 'breakpoint-hatch-supply'
  | 'breakpoint-loop-closed'
  | 'breakpoint-loop-import'
  | 'process-all-eggs-held'
  | 'process-all-eggs-blocked'
  | 'process-all-eggs-used'
  | 'process-all-barbecue-used'
  | 'process-all-barbecue-blocked';

export function StaticUiFigure({ resource, device, title, caption, height, maxWidth, className = '' }: {
  resource: StaticUiResource;
  device: QuickStartDevice;
  title: string;
  caption: ReactNode;
  height: string;
  maxWidth?: number;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const theme = useResolvedTheme();
  const locale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const staticDevice = device === 'desktop' ? 'wide' : 'narrow';
  const src = `${documentationAssetUrl(`static-ui/${resource}/${staticDevice}/${locale}/${theme}/index.html`)}?embed=same-origin`;
  const inlineNode = resource.endsWith('-node');
  const framed = resource === 'solve-canvas' || resource.startsWith('breakpoint-') || resource.startsWith('process-all-');
  const frame = (expanded: boolean) => (
    <iframe
      key={src}
      src={expanded ? `${src}&view=expanded` : src}
      title={title}
      loading={expanded ? 'eager' : 'lazy'}
      sandbox="allow-scripts"
      className="block w-full border-0 bg-transparent"
      style={{ height: expanded ? '100%' : height }}
    />
  );
  return (
    <figure className={className}>
      <div
        className={framed
          ? 'mx-auto w-full overflow-hidden border border-border/80 bg-surface-raised'
          : 'mx-auto w-full overflow-visible bg-transparent'}
        style={maxWidth ? { maxWidth } : undefined}
      >
        {framed ? <ExpandableDocumentCanvas title={title}>{frame}</ExpandableDocumentCanvas> : frame(false)}
      </div>
      <figcaption className={`mt-2.5 text-[13px] leading-6 text-ink/55 ${inlineNode ? 'text-center' : ''}`}>
        {caption}
      </figcaption>
    </figure>
  );
}

function PlacementKnowledge() {
  const { t } = useTranslation('calculation');
  return (
    <aside className="border-y border-divider py-5">
      <h4 className="text-[15px] font-semibold leading-6 text-ink/84">{t('quickStart.steps.place.knowledgeTitle')}</h4>
      <dl className="mt-4 grid gap-4 text-[14px] leading-6 text-ink/68 md:grid-cols-2 md:gap-7">
        <div>
          <dt className="font-semibold text-ink/82">{t('quickStart.steps.place.driverTerm')}</dt>
          <dd className="mt-1">{t('quickStart.steps.place.driverKnowledge')}</dd>
        </div>
        <div>
          <dt className="font-semibold text-ink/82">{t('quickStart.steps.place.materialTerm')}</dt>
          <dd className="mt-1">{t('quickStart.steps.place.materialKnowledge')}</dd>
        </div>
      </dl>
    </aside>
  );
}

function PlacementGuide({ device }: { device: QuickStartDevice }) {
  const { t } = useTranslation('calculation');
  const mobile = device === 'mobile';
  return (
    <div className="space-y-10 md:space-y-12">
      <section>
        <div className="max-w-[720px]">
          <h3 className="text-[19px] font-semibold tracking-[-0.01em] text-ink/88">{t('quickStart.steps.place.categoryTitle')}</h3>
          <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
            {t(mobile ? 'quickStart.steps.place.mobileCategoryDescription' : 'quickStart.steps.place.desktopCategoryDescription')}
          </p>
        </div>
        <div className="mt-4">
          <StaticUiFigure
            resource="categories"
            device={device}
            title={t('quickStart.steps.place.categoryResourceTitle')}
            caption={t('quickStart.steps.place.categoryCaption')}
            height={mobile ? 'min(620px, 72vh)' : '112px'}
            maxWidth={mobile ? 390 : undefined}
          />
        </div>
      </section>

      <section className={mobile ? 'space-y-5' : 'grid items-start gap-8 md:grid-cols-[minmax(0,1fr)_396px]'}>
        <div>
          <h3 className="text-[19px] font-semibold tracking-[-0.01em] text-ink/88">{t('quickStart.steps.place.objectTitle')}</h3>
          <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
            {t(mobile ? 'quickStart.steps.place.mobileObjectDescription' : 'quickStart.steps.place.desktopObjectDescription')}
          </p>
          <div className="mt-6"><PlacementKnowledge /></div>
        </div>
        <StaticUiFigure
          resource="buildings"
          device={device}
          title={t('quickStart.steps.place.objectResourceTitle')}
          caption={t('quickStart.steps.place.objectCaption')}
          height={mobile ? 'min(640px, 72vh)' : 'min(680px, 72vh)'}
          maxWidth={mobile ? 390 : 396}
        />
      </section>
    </div>
  );
}

function MaterialCalculationKnowledge() {
  const { t } = useTranslation('calculation');
  const items = [
    ['followTerm', 'followDescription'],
    ['fixedInputTerm', 'fixedInputDescription'],
    ['fixedOutputTerm', 'fixedOutputDescription'],
    ['balanceTerm', 'balanceDescription'],
    ['processAllTerm', 'processAllDescription'],
    ['transportTerm', 'transportDescription'],
  ] as const;
  return (
    <aside className="border-y border-divider py-5">
      <h4 className="text-[15px] font-semibold leading-6 text-ink/84">
        {t('quickStart.steps.configure.knowledgeTitle')}
      </h4>
      <dl className="mt-4 grid gap-x-7 gap-y-4 text-[14px] leading-6 text-ink/68 lg:grid-cols-2">
        {items.map(([term, description]) => (
          <div key={term}>
            <dt className="font-semibold text-ink/82">{t(`quickStart.steps.configure.${term}`)}</dt>
            <dd className="mt-1">{t(`quickStart.steps.configure.${description}`)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-5 border-t border-divider/70 pt-4 text-[13px] leading-6 text-ink/55">
        {t('quickStart.steps.configure.knowledgeFollowUp')}
      </p>
    </aside>
  );
}

function DriverConfigurationNotes() {
  const { t } = useTranslation('calculation');
  return (
    <aside className="mt-6 border-y border-divider py-5">
      <h5 className="text-[15px] font-semibold leading-6 text-ink/82">
        {t('quickStart.steps.configure.driverNotesTitle')}
      </h5>
      <dl className="mt-4 grid gap-4 text-[14px] leading-6 text-ink/68 lg:grid-cols-2 lg:gap-7">
        <div>
          <dt className="font-semibold text-ink/82">
            {t('quickStart.steps.configure.driverStateTerm')}
          </dt>
          <dd className="mt-1">{t('quickStart.steps.configure.driverStateDescription')}</dd>
        </div>
        <div>
          <dt className="font-semibold text-ink/82">
            {t('quickStart.steps.configure.driverTaskTerm')}
          </dt>
          <dd className="mt-1">{t('quickStart.steps.configure.driverTaskDescription')}</dd>
        </div>
      </dl>
      <p className="mt-5 text-[13px] leading-6 text-ink/58">
        {t('quickStart.steps.configure.driverChangeNote')}
      </p>
    </aside>
  );
}

function ConfigurationGuide({ device }: { device: QuickStartDevice }) {
  const { t } = useTranslation('calculation');
  const mobile = device === 'mobile';
  const stackedLayout = 'space-y-5';
  const nodeVisualLeft = mobile ? stackedLayout : 'grid items-center gap-12 md:grid-cols-[320px_minmax(0,1fr)]';
  const nodeVisualRight = mobile ? stackedLayout : 'grid items-center gap-12 md:grid-cols-[minmax(0,1fr)_320px]';
  const panelVisualLeft = mobile ? stackedLayout : 'grid items-start gap-12 md:grid-cols-[396px_minmax(0,1fr)]';
  const panelVisualRight = mobile ? stackedLayout : 'grid items-start gap-12 md:grid-cols-[minmax(0,1fr)_396px]';

  return (
    <div className="space-y-12 md:space-y-14">
      <section className="space-y-8 md:space-y-10">
        <header className="max-w-[720px]">
          <h3 className="text-[21px] font-semibold tracking-[-0.015em] text-ink/90">
            {t('quickStart.steps.configure.driverSectionTitle')}
          </h3>
          <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
            {t('quickStart.steps.configure.driverSectionDescription')}
          </p>
        </header>

        <div className={nodeVisualLeft}>
          <div>
            <h4 className="text-[17px] font-semibold text-ink/86">
              {t('quickStart.steps.configure.driverSelectTitle')}
            </h4>
            <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
              {t(mobile
                ? 'quickStart.steps.configure.mobileDriverSelectDescription'
                : 'quickStart.steps.configure.desktopDriverSelectDescription')}
            </p>
          </div>
          <StaticUiFigure
            resource="driver-node"
            device={device}
            title={t('quickStart.steps.configure.driverNodeResourceTitle')}
            caption={t('quickStart.steps.configure.driverNodeCaption')}
            height={mobile ? '200px' : '210px'}
            maxWidth={mobile ? 390 : 320}
            className={mobile ? '' : 'md:order-first'}
          />
        </div>

        <div className={panelVisualRight}>
          <div>
            <h4 className="text-[17px] font-semibold text-ink/86">
              {t('quickStart.steps.configure.driverPanelTitle')}
            </h4>
            <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
              {t('quickStart.steps.configure.driverPanelDescription')}
            </p>
            <DriverConfigurationNotes />
          </div>
          <StaticUiFigure
            resource="driver-panel"
            device={device}
            title={t('quickStart.steps.configure.driverPanelResourceTitle')}
            caption={t('quickStart.steps.configure.driverPanelCaption')}
            height={mobile ? 'min(680px, 76vh)' : 'min(680px, 72vh)'}
            maxWidth={mobile ? 390 : 396}
          />
        </div>
      </section>

      <section className="space-y-8 border-t border-divider pt-12 md:space-y-10">
        <header className="max-w-[720px]">
          <h3 className="text-[21px] font-semibold tracking-[-0.015em] text-ink/90">
            {t('quickStart.steps.configure.materialSectionTitle')}
          </h3>
          <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
            {t('quickStart.steps.configure.materialSectionDescription')}
          </p>
        </header>

        <div className={nodeVisualRight}>
          <div>
            <h4 className="text-[17px] font-semibold text-ink/86">
              {t('quickStart.steps.configure.materialSelectTitle')}
            </h4>
            <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
              {t(mobile
                ? 'quickStart.steps.configure.mobileMaterialSelectDescription'
                : 'quickStart.steps.configure.desktopMaterialSelectDescription')}
            </p>
          </div>
          <StaticUiFigure
            resource="material-node"
            device={device}
            title={t('quickStart.steps.configure.materialNodeResourceTitle')}
            caption={t('quickStart.steps.configure.materialNodeCaption')}
            height={mobile ? '170px' : '180px'}
            maxWidth={mobile ? 390 : 320}
          />
        </div>

        <div className={panelVisualLeft}>
          <div>
            <h4 className="text-[17px] font-semibold text-ink/86">
              {t('quickStart.steps.configure.materialPanelTitle')}
            </h4>
            <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
              {t('quickStart.steps.configure.materialPanelDescription')}
            </p>
            <div className="mt-5"><MaterialCalculationKnowledge /></div>
          </div>
          <StaticUiFigure
            resource="material-panel"
            device={device}
            title={t('quickStart.steps.configure.materialPanelResourceTitle')}
            caption={t('quickStart.steps.configure.materialPanelCaption')}
            height={mobile ? 'min(680px, 76vh)' : 'min(680px, 72vh)'}
            maxWidth={mobile ? 390 : 396}
            className={mobile ? '' : 'md:order-first'}
          />
        </div>
      </section>
    </div>
  );
}

function SolveKnowledge() {
  const { t } = useTranslation('calculation');
  return (
    <aside className="border-y border-divider py-5">
      <h4 className="text-[15px] font-semibold leading-6 text-ink/82">
        {t('quickStart.steps.solve.knowledgeTitle')}
      </h4>
      <p className="mt-2 text-[14px] leading-6 text-ink/68">
        {t('quickStart.steps.solve.knowledgeDescription')}
      </p>
      <p className="mt-3 text-[13px] leading-6 text-ink/55">
        {t('quickStart.steps.solve.knowledgeCaution')}
      </p>
    </aside>
  );
}

function SolveGuide({ device }: { device: QuickStartDevice }) {
  const { t } = useTranslation('calculation');
  const mobile = device === 'mobile';
  return (
    <div className="space-y-10 md:space-y-12">
      <section className={mobile ? 'space-y-5' : 'grid items-start gap-10 md:grid-cols-[minmax(0,1fr)_396px]'}>
        <div>
          <h3 className="text-[19px] font-semibold tracking-[-0.01em] text-ink/88">
            {t('quickStart.steps.solve.fixedTitle')}
          </h3>
          <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
            {t(mobile
              ? 'quickStart.steps.solve.mobileFixedDescription'
              : 'quickStart.steps.solve.desktopFixedDescription', { count: 8 })}
          </p>
          <div className="mt-5"><SolveKnowledge /></div>
        </div>
        <StaticUiFigure
          resource="solve-driver-panel"
          device={device}
          title={t('quickStart.steps.solve.fixedResourceTitle')}
          caption={t('quickStart.steps.solve.fixedCaption')}
          height={mobile ? 'min(500px, 68vh)' : '500px'}
          maxWidth={mobile ? 390 : 396}
        />
      </section>

      <section className="border-t border-divider pt-10">
        <div className="max-w-[720px]">
          <h3 className="text-[19px] font-semibold tracking-[-0.01em] text-ink/88">
            {t('quickStart.steps.solve.canvasTitle')}
          </h3>
          <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
            {t('quickStart.steps.solve.canvasDescription', { count: 8 })}
          </p>
        </div>
        <div className="mt-5">
          <StaticUiFigure
            resource="solve-canvas"
            device={device}
            title={t('quickStart.steps.solve.canvasResourceTitle')}
            caption={t('quickStart.steps.solve.canvasCaption')}
            height={mobile ? '360px' : '300px'}
            maxWidth={mobile ? 390 : undefined}
          />
        </div>
      </section>

      <section className="border-t border-divider pt-10">
        <div className="max-w-[720px]">
          <h3 className="text-[19px] font-semibold tracking-[-0.01em] text-ink/88">
            {t('quickStart.steps.solve.summaryTitle')}
          </h3>
          <p className="mt-2.5 text-[15px] leading-7 text-ink/68 md:text-[16px]">
            {t('quickStart.steps.solve.summaryDescription')}
          </p>
        </div>
        <div className="mt-5">
          <StaticUiFigure
            resource="solve-summary"
            device={device}
            title={t('quickStart.steps.solve.summaryResourceTitle')}
            caption={t('quickStart.steps.solve.summaryCaption')}
            height={mobile ? '70px' : '78px'}
            maxWidth={mobile ? 390 : undefined}
          />
        </div>
        <p className="mt-5 border-t border-divider pt-4 text-[13px] leading-6 text-ink/58">
          {t('quickStart.steps.solve.summaryNote')}
        </p>
      </section>
    </div>
  );
}

function Step({ id, title, summary, children }: {
  id: string;
  title: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-divider py-12 first:border-t-0 first:pt-0 md:py-14">
      <header className="max-w-[720px]">
        <h2 className="text-[25px] font-semibold tracking-[-0.02em] text-ink/92 md:text-[28px]">{title}</h2>
        <p className="mt-3 text-[15px] leading-7 text-ink/68 md:text-[16px]">{summary}</p>
      </header>
      <div className="mt-9">{children}</div>
    </section>
  );
}

export function QuickStartDocument({ device }: Props) {
  const { t } = useTranslation('calculation');
  const mobile = device === 'mobile';

  return (
    <main className="mx-auto min-w-0 max-w-[940px] px-5 pb-14 pt-10 md:px-10 md:pb-20 md:pt-14 lg:px-12">
      <header className="max-w-[760px] pb-12 md:pb-14">
        <h1 className="text-[34px] font-semibold leading-tight tracking-[-0.035em] text-ink/94 md:text-[40px]">{t('quickStart.header.title')}</h1>
        <p className="mt-4 max-w-[720px] text-[16px] leading-8 text-ink/70 md:text-[17px]">
          {t('quickStart.header.description')}
        </p>
      </header>

      <Step
        id="place-node"
        title={t('quickStart.steps.place.title')}
        summary={mobile
          ? t('quickStart.steps.place.mobileSummary')
          : t('quickStart.steps.place.desktopSummary')}
      >
        <PlacementGuide device={device} />
      </Step>

      <Step
        id="configure-node"
        title={t('quickStart.steps.configure.title')}
        summary={t('quickStart.steps.configure.summary')}
      >
        <ConfigurationGuide device={device} />
      </Step>

      <Step
        id="solve-graph"
        title={t('quickStart.steps.solve.title')}
        summary={t('quickStart.steps.solve.summary', { count: 8 })}
      >
        <SolveGuide device={device} />
        <div className="mt-8 border-t border-divider pt-5 text-[14px] leading-7 text-ink/62">
          <strong className="font-semibold">{t('quickStart.steps.solve.completeLabel')}</strong>{t('quickStart.steps.solve.completeSequence')}
        </div>
      </Step>
    </main>
  );
}

export type { QuickStartDevice };
