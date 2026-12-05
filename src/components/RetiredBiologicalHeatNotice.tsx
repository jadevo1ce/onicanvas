import { useTranslation } from 'react-i18next';

export function RetiredBiologicalHeatNotice() {
  const { t } = useTranslation('thermal');
  return <p role="note" className="mt-2.5 border-t border-divider pt-2 text-xs text-ink-soft">
    {t('retiredTitle')}
  </p>;
}
