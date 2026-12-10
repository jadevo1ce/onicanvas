import { useTranslation } from 'react-i18next';
import { PROJECT_REPOSITORY_URL } from '../externalLinks';

export function GitHubStarLink({ className, onClick }: { className: string; onClick?: () => void }) {
  const { t } = useTranslation('feedback');
  const label = t('entry.star');
  return (
    <a href={PROJECT_REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
        <path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.3-5.6-3-5.6 3 1-6.3L3 9.6l6.2-.9Z" />
      </svg>
      <span>{label}</span>
    </a>
  );
}
