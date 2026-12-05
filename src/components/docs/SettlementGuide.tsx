import { useTranslation } from 'react-i18next';
import { MaterialSettlementIcon } from '../detail/MaterialSettlementIcon';
import { documentationHash } from './documentRoutes';
import { documentationAssetUrl } from './documentationAssets';

export function SettlementGuide() {
  const { t } = useTranslation('calculation');
  return (
    <aside className="my-6 space-y-4 text-[14px] leading-7 text-ink/70">
      <div className="grid gap-4 sm:grid-cols-2">
        {(['breakpoint', 'all'] as const).map(mode => (
          <a key={mode} href={documentationHash(mode === 'all' ? 'process-all' : 'balance-breakpoint')}
            className="flex items-start gap-3 border border-divider bg-surface-subtle/30 p-4 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-accent">
            <MaterialSettlementIcon mode={mode} className="mt-1 h-12 w-12 shrink-0" />
            <div>
              <div className={`font-semibold ${mode === 'all' ? 'text-info' : 'text-warning'}`}>{t(`settlementGuide.${mode}.title`)}</div>
              <p>{t(`settlementGuide.${mode}.description`)}</p>
            </div>
          </a>
        ))}
      </div>
      <p>{t('settlementGuide.setup')}</p>
      <p className="text-[13px] text-ink/55">{t('settlementGuide.cancel')}</p>
    </aside>
  );
}

export function ExampleDownload({ resource }: { resource: string }) {
  const { t } = useTranslation('calculation');
  return <a href={documentationAssetUrl(`examples/${resource}.canvas.json`)} download
    className="inline-block text-[13px] text-accent underline underline-offset-4 hover:text-ink">
    {t('settlementGuide.download')}
  </a>;
}
