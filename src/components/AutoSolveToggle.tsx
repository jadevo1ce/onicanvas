import { useTranslation } from 'react-i18next';
import { useStore } from '../store';

export function AutoSolveToggle({ className = '' }: { className?: string }) {
  const { t } = useTranslation('canvas');
  const autoSolve = useStore((state) => state.autoSolve);
  const showAutoSolveControl = useStore((state) => state.showAutoSolveControl);
  const solveStatus = useStore((state) => state.solveStatus);
  const setAutoSolve = useStore((state) => state.setAutoSolve);

  if (!showAutoSolveControl) return null;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={autoSolve}
      aria-busy={solveStatus === 'running'}
      aria-label={autoSolve ? t('controls.disableAutoCalculate') : t('controls.enableAutoCalculate')}
      title={solveStatus === 'running' && autoSolve
        ? t('controls.cancelRunningCalculation')
        : autoSolve ? t('controls.disabledAutoCalculateHint') : t('controls.enabledAutoCalculateHint')}
      onClick={() => setAutoSolve(!autoSolve)}
      className={`oni-auto-solve-text ${autoSolve ? 'is-on' : ''} ${className}`.trim()}
    >
      <span>{t('controls.autoCalculate')}</span>
      <svg className="oni-auto-solve-switch" viewBox="0 0 40 24" aria-hidden="true">
        <rect className="oni-auto-solve-track" x="1" y="1" width="38" height="22" rx="11" />
        <circle className="oni-auto-solve-thumb" cx="12" cy="12" r="8.5" />
      </svg>
    </button>
  );
}
