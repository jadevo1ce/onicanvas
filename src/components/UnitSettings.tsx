import { temperatureSymbol } from '../units/temperature';
import { useTranslation } from 'react-i18next';
import { setUnitPreferences } from '../units/preferences';
import { useUnitPreferences } from '../units/useUnitPreferences';
import { flowUnitLabel } from '../units/flowPresentation';

export function UnitSettings() {
  const { t } = useTranslation('settings');
  const preferences = useUnitPreferences();
  return (
    <section className="border-b border-divider py-4" aria-labelledby="settings-units-title">
      <h3 id="settings-units-title" className="text-[14px] font-semibold text-fg">{t('units.title')}</h3>
      <p className="mt-1 text-[12px] font-normal leading-5 text-fg-subtle">{t('units.description')}</p>
      {(['time', 'heat', 'temperature'] as const).map(kind => (
        <div key={kind} className="mt-3 flex items-center justify-between gap-4">
          <span id={`settings-unit-${kind}`} className="text-[13px] text-fg">{t(`units.${kind}`)}</span>
          <div className={`grid w-[220px] max-w-[65%] ${kind === 'temperature' ? 'grid-cols-3' : 'grid-cols-2'} gap-2`} role="radiogroup" aria-labelledby={`settings-unit-${kind}`}>
            {(kind === 'time' ? ['cycle', 's'] as const : kind === 'heat' ? ['MDTU', 'kDTU'] as const : ['C', 'F', 'K'] as const).map(value => (
              <label key={value} className={`relative flex min-h-9 cursor-pointer items-center justify-center rounded-lg border px-2 py-1.5 text-[12px] font-semibold transition-colors ${preferences[kind] === value
                ? 'border-accent/45 bg-accent-surface text-accent'
                : 'border-border bg-control text-fg-muted hover:bg-surface-hover hover:text-fg'}`}>
                <input className="peer sr-only" type="radio" name={`oni-unit-${kind}`} value={value}
                  checked={preferences[kind] === value}
                  onChange={() => kind === 'time'
                    ? setUnitPreferences({ time: value === 's' ? 's' : 'cycle' })
                    : kind === 'heat' ? setUnitPreferences({ heat: value === 'kDTU' ? 'kDTU' : 'MDTU' }) : setUnitPreferences({ temperature: value === 'F' ? 'F' : value === 'K' ? 'K' : 'C' })} />
                <span className="pointer-events-none absolute inset-0 rounded-lg peer-focus-visible:ring-2 peer-focus-visible:ring-focus-ring" aria-hidden />
                {value === 'cycle' ? t('units.cycle') : value === 'C' || value === 'F' ? `°${value}` : value}
              </label>
            ))}
          </div>
        </div>
      ))}
      <p className="mt-3 text-[12px] leading-5 text-fg-subtle" aria-live="polite">{t('units.preview', { unit: flowUnitLabel('Heat'), temperature: temperatureSymbol() })}</p>
    </section>
  );
}
