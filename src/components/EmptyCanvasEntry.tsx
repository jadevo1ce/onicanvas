import { useId } from 'react';
import { useTranslation } from 'react-i18next';

type BrandWordmark = Readonly<{
  accent: string;
  body: string;
  domain: string;
}>;

function GuideArrow({ viewBox, path, className }: {
  viewBox: string;
  path: string;
  className?: string;
}) {
  const markerId = `oni-empty-arrow-${useId().replace(/:/g, '')}`;
  return (
    <svg className={className} viewBox={viewBox} fill="none" aria-hidden>
      <defs>
        <marker id={markerId} viewBox="0 0 13 12" refX="11" refY="6" markerWidth="14" markerHeight="13"
          orient="auto-start-reverse" markerUnits="userSpaceOnUse">
          <path className="oni-empty-guide-arrow-head"
            d="M1 3.6 Q 6.5 4.7 11 6 Q 6.5 7.3 1 8.4" />
        </marker>
      </defs>
      <path className="oni-empty-guide-arrow-line" d={path} markerEnd={`url(#${markerId})`} />
    </svg>
  );
}

function OpenIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M3.5 7.5h6l2-2h9v13h-17z" strokeLinejoin="round" />
      <path d="M3.5 9.5h17" />
    </svg>
  );
}

function HelpIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.8 9.4a2.45 2.45 0 0 1 4.75.85c0 1.85-2.55 2-2.55 3.75" strokeLinecap="round" />
      <circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none" />
    </svg>
  );
}

function DocumentationIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 6.25v13" />
      <path d="M12 6.25C10.83 5.48 9.25 5 7.5 5S4.17 5.48 3 6.25v13C4.17 18.48 5.75 18 7.5 18s3.33.48 4.5 1.25" />
      <path d="M12 6.25C13.17 5.48 14.75 5 16.5 5s3.33.48 4.5 1.25v13C19.83 18.48 18.25 18 16.5 18s-3.33.48-4.5 1.25" />
    </svg>
  );
}

function MenuGuide() {
  const { t } = useTranslation('shell');
  return (
    <div className="oni-empty-guide oni-empty-guide-menu" aria-hidden>
      <GuideArrow viewBox="0 0 60 32" path="M58 18C42 20 25 18 10 13" />
      <span>{t('empty.guides.menu')}</span>
    </div>
  );
}

function AddGuide() {
  const { t } = useTranslation('shell');
  return (
    <div className="oni-empty-guide oni-empty-guide-add" aria-hidden>
      <span>{t('empty.guides.add')}</span>
      <GuideArrow className="oni-empty-guide-arrow-desktop" viewBox="0 0 70 70"
        path="M66 5C40 8 22 26 17 64" />
    </div>
  );
}

function ToolsGuide() {
  const { t } = useTranslation('shell');
  return (
    <div className="oni-empty-guide oni-empty-guide-tools" aria-hidden>
      <span>{t('empty.guides.tools')}</span>
      <GuideArrow className="oni-empty-guide-arrow-desktop" viewBox="0 0 54 70"
        path="M4 5C23 8 37 28 40 64" />
    </div>
  );
}

function BalanceGuide() {
  const { t } = useTranslation('shell');
  return (
    <div className="oni-empty-guide oni-empty-guide-balance" aria-hidden>
      <span>{t('empty.guides.balance')}</span>
      <GuideArrow viewBox="0 0 72 58" path="M4 54C18 34 37 20 66 16" />
    </div>
  );
}

const BALANCE_PREVIEW_ITEMS = [
  ['input', 'empty.preview.input'],
  ['water', 'empty.preview.water'],
  ['output', 'empty.preview.output'],
  ['oxygen', 'empty.preview.oxygen'],
  ['hydrogen', 'empty.preview.hydrogen'],
  ['power', 'empty.preview.power'],
] as const;

function EmptyBalancePreview() {
  const { t } = useTranslation('shell');
  return (
    <div className="oni-empty-balance-preview" aria-hidden>
      {BALANCE_PREVIEW_ITEMS.map(([icon, labelKey]) => (
        <span key={icon} className="oni-empty-balance-preview-item">
          <img src={`/empty-state/balance-preview/${icon}.png`} alt="" />
          <span>{t(labelKey)}</span>
        </span>
      ))}
    </div>
  );
}

export function EmptyCanvasEntry({
  brand,
  inputMode,
  onOpenCanvas,
  onOpenHelp,
  onOpenDocumentation,
  showBalanceGuide,
}: {
  brand: BrandWordmark;
  inputMode: 'click' | 'drag';
  onOpenCanvas: () => void;
  onOpenHelp: () => void;
  onOpenDocumentation: () => void;
  showBalanceGuide: boolean;
}) {
  const { t } = useTranslation('shell');
  return (
    <div className="oni-empty-canvas pointer-events-none absolute inset-0 z-[35] select-none">
      <MenuGuide />
      <AddGuide />
      <ToolsGuide />
      {showBalanceGuide && <BalanceGuide />}
      <EmptyBalancePreview />

      <section className="oni-empty-entry pointer-events-auto absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center"
        aria-label={t('empty.ariaLabel')}>
        <div className="oni-empty-entry-wordmark whitespace-nowrap leading-none" aria-label={`${brand.accent}${brand.body}`}>
          <span className="text-codex-maroon/90">{brand.accent}</span>
          <span className="text-ink/72">{brand.body}</span>
        </div>
        <p className="mt-3 max-w-[470px] text-balance text-[13px] leading-relaxed text-fg-muted">
          {t('empty.unofficialDescription')}
        </p>
        <p className="oni-empty-entry-copy mt-7 max-w-[470px]">
          <span className="block">
            {inputMode === 'drag' ? t('empty.introDrag') : t('empty.introClick')}
          </span>
          <span className="block">{t('empty.configure')}</span>
          <span className="block">{t('empty.automaticConnections')}</span>
        </p>

        <div className="oni-empty-entry-actions mt-7 flex items-center justify-center gap-7">
          <button type="button" onClick={onOpenCanvas}
            className="oni-empty-entry-action inline-flex min-h-9 items-center gap-2 px-1">
            <OpenIcon />
            <span>{t('empty.open')}</span>
          </button>
          <button type="button" onClick={onOpenHelp}
            className="oni-empty-entry-action inline-flex min-h-9 items-center gap-2 px-1">
            <HelpIcon />
            <span>{t('empty.help')}</span>
          </button>
          <button type="button" onClick={onOpenDocumentation}
            className="oni-empty-entry-action inline-flex min-h-9 items-center gap-2 px-1">
            <DocumentationIcon />
            <span>{t('empty.documentation')}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
