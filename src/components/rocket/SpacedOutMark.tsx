import { useTranslation } from 'react-i18next';

/** Localized official Expansion 1 mark with its original transparent silhouette. */
export function SpacedOutMark({ className = '' }: { className?: string }) {
  const { t, i18n } = useTranslation('rocket');
  const english = i18n.resolvedLanguage === 'en';

  return (
    <img src={`/oni-icons/ui/dlc/spaced-out-${english ? 'en' : 'zh'}.png`}
      alt={t('dlc.spacedOutContent')} title={t('dlc.spacedOutContent')} draggable={false}
      className={`h-auto select-none object-contain ${className}`} data-spaced-out-mark />
  );
}
