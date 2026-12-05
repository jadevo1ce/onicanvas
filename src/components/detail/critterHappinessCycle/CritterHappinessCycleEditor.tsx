import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  CritterConfig,
  CritterHappinessCycleConfig,
  CritterHappinessCycleSegment,
  CritterHappinessCycleUse,
} from '../../../types';
import {
  clampCritterHappiness,
  CRITTER_HAPPINESS_MAX,
  CRITTER_HAPPINESS_MIN,
  createHappinessSegment,
  defaultHappinessCycle,
  happinessCycleDurationSeconds,
  normalizedHappinessSegments,
} from '../../../data/critterHappinessCycle';
import { DraftNumberInput, OneCardSettingRow } from '../primitives';
import { SquareCardGrid } from '../SquareOptionCard';

export type HappinessCycleUseOption = Readonly<{
  key: CritterHappinessCycleUse;
  label: string;
}>;

type Props = {
  config: CritterConfig;
  onChange: (patch: Partial<CritterConfig>) => void;
  allowedUseOptions?: readonly HappinessCycleUseOption[];
  onToggleAllowedUse?: (segmentId: string, use: CritterHappinessCycleUse, active: boolean) => void;
};

const positiveHappinessVisual = (happiness: number): { backgroundColor: string; color: string } => {
  const level = Math.max(0, Math.min(1, happiness / 10));
  const successShare = Math.round(10 + level * 18);
  return {
    backgroundColor: `color-mix(in srgb, var(--color-success-surface) ${100 - successShare}%, var(--color-success) ${successShare}%)`,
    color: 'var(--color-success)',
  };
};

const nonPositiveTone = (happiness: number): string => {
  if (happiness === 0) return 'bg-info-surface text-info';
  if (happiness > CRITTER_HAPPINESS_MIN) return 'bg-warning-surface text-warning';
  return 'bg-danger-surface text-danger';
};

const safeCycle = (config: CritterConfig): CritterHappinessCycleConfig => {
  const segments = (config.happinessCycle?.segments ?? [])
    .filter((segment) => segment.durationSeconds > 0)
    .map((segment) => ({
      ...segment,
      happiness: clampCritterHappiness(segment.happiness),
    }));
  return segments.length > 0
    ? { schemaVersion: 1, segments }
    : defaultHappinessCycle(config.happiness);
};

const trackSegmentTitleKey = (segment: Pick<CritterHappinessCycleSegment, 'happiness'>) => {
  if (segment.happiness <= CRITTER_HAPPINESS_MIN) return 'happinessCycle.miserable' as const;
  if (segment.happiness < 0) return 'happinessCycle.glum' as const;
  if (segment.happiness === 0) return 'happinessCycle.content' as const;
  return 'happinessCycle.happy' as const;
};

const trackSegmentDetail = (
  segment: Pick<CritterHappinessCycleSegment, 'happiness' | 'durationSeconds'>,
  duration: string,
): string => (
  segment.happiness < 0
    ? duration
    : `${segment.happiness > 0 ? '+' : ''}${segment.happiness} · ${duration}`
);

export function CritterHappinessCycleEditor({ config, onChange, allowedUseOptions = [], onToggleAllowedUse }: Props) {
  const { t } = useTranslation('detail');
  const displaySeconds = (seconds: number) => t('happinessCycle.seconds', { value: Math.round(seconds * 10) / 10 });
  const cycle = safeCycle(config);
  const reactId = useId();
  const idPrefix = `happiness-cycle-${reactId.replace(/:/g, '')}`;
  const editorPanelId = `${idPrefix}-editor`;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [selectedId, setSelectedId] = useState(cycle.segments[0]?.id ?? '');
  const [allowedUsesOpen, setAllowedUsesOpen] = useState(false);
  useEffect(() => {
    if (!cycle.segments.some((segment) => segment.id === selectedId)) {
      setSelectedId(cycle.segments[0]?.id ?? '');
    }
  }, [cycle.segments, selectedId]);
  const selected = cycle.segments.find((segment) => segment.id === selectedId) ?? cycle.segments[0];
  const weighted = normalizedHappinessSegments({ ...config, happinessMode: 'cycle', happinessCycle: cycle });
  const totalSeconds = happinessCycleDurationSeconds({ ...config, happinessMode: 'cycle', happinessCycle: cycle });

  const commit = (segments: CritterHappinessCycleSegment[]) => {
    onChange({ happinessMode: 'cycle', happinessCycle: { schemaVersion: 1, segments } });
  };
  const replace = (next: CritterHappinessCycleSegment) => {
    commit(cycle.segments.map((segment) => segment.id === next.id ? next : segment));
  };
  const add = () => {
    const next = createHappinessSegment(
      selected?.happiness ?? config.happiness,
      selected?.durationSeconds ?? 600,
    );
    if (selected?.allowedUses) next.allowedUses = { ...selected.allowedUses };
    commit([...cycle.segments, next]);
    setSelectedId(next.id);
  };
  const remove = () => {
    if (!selected || cycle.segments.length <= 1) return;
    const index = cycle.segments.findIndex((segment) => segment.id === selected.id);
    const next = cycle.segments.filter((segment) => segment.id !== selected.id);
    commit(next);
    setSelectedId(next[Math.min(index, next.length - 1)]?.id ?? '');
  };
  const selectTab = (index: number, focus = false) => {
    const next = weighted[index];
    if (!next) return;
    setSelectedId(next.id);
    if (focus) requestAnimationFrame(() => tabRefs.current[index]?.focus());
  };
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | undefined;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % weighted.length;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + weighted.length) % weighted.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = weighted.length - 1;
    if (nextIndex === undefined) return;
    event.preventDefault();
    selectTab(nextIndex, true);
  };

  return (
    <div>
      <div className="mb-2 flex min-h-7 items-center gap-3">
        <span className="text-[11px] font-semibold text-ink-soft">{t('happinessCycle.duration', { duration: displaySeconds(totalSeconds) })}</span>
        <div className="ml-auto flex items-center gap-3">
          <button type="button" onClick={add}
            className="text-[11px] font-bold text-codex-maroon hover:underline focus-visible:outline-none focus-visible:underline"
            aria-label={t('happinessCycle.addSegment')}>
            {t('happinessCycle.addSegment')}
          </button>
          {cycle.segments.length > 1 && (
            <button type="button" onClick={remove}
              className="text-[11px] font-bold text-danger hover:underline focus-visible:outline-none focus-visible:underline"
              aria-label={t('happinessCycle.removeSegment')}>
              {t('happinessCycle.removeSegment')}
            </button>
          )}
        </div>
      </div>

      <div
        className="grid h-16 overflow-hidden border border-border bg-control"
        style={{ gridTemplateColumns: weighted.map((segment) => `${segment.durationSeconds}fr`).join(' ') }}
        role="tablist"
        aria-label={t('happinessCycle.segmentsAria')}
        aria-orientation="horizontal"
      >
        {weighted.map((segment, index) => {
          const active = segment.id === selected?.id;
          return (
            <button
              key={segment.id}
              ref={(element) => { tabRefs.current[index] = element; }}
              type="button"
              role="tab"
              id={`${idPrefix}-tab-${index}`}
              aria-controls={editorPanelId}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => setSelectedId(segment.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              style={segment.happiness > 0 ? positiveHappinessVisual(segment.happiness) : undefined}
              className={`min-w-0 overflow-hidden border-r border-divider px-2 py-2 text-left transition-[filter] last:border-r-0 hover:brightness-[0.97] ${segment.happiness > 0 ? '' : nonPositiveTone(segment.happiness)} ${active ? 'relative z-[1] ring-1 ring-inset ring-accent' : ''}`}
              title={t('happinessCycle.segmentTitle', {
                index: index + 1,
                state: t(trackSegmentTitleKey(segment)),
                duration: displaySeconds(segment.durationSeconds),
                percent: Math.round(segment.weight * 1000) / 10,
              })}
            >
              <span className="block truncate text-[11px] font-bold">{t(trackSegmentTitleKey(segment))}</span>
              <span className="mt-1 block truncate text-[10px] tabular-nums opacity-80">
                {trackSegmentDetail(segment, displaySeconds(segment.durationSeconds))}
              </span>
            </button>
          );
        })}
      </div>

      {selected && (
        <div id={editorPanelId} role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-${weighted.findIndex((segment) => segment.id === selected.id)}`}
          className="mt-2 flex flex-col gap-1">
          <OneCardSettingRow label={t('happinessCycle.happiness')}>
            <DraftNumberInput value={selected.happiness}
              min={CRITTER_HAPPINESS_MIN} max={CRITTER_HAPPINESS_MAX} step={1}
              onCommit={(raw) => {
                if (raw.trim() === '') return;
                const parsed = Number(raw);
                if (!Number.isFinite(parsed)) return;
                replace({ ...selected, happiness: clampCritterHappiness(parsed) });
              }}
              className="w-full text-[12px] font-semibold text-ink" />
          </OneCardSettingRow>
          <OneCardSettingRow label={t('happinessCycle.segmentDuration')}>
            <div className="relative w-full">
              <DraftNumberInput value={selected.durationSeconds} min={1} step={1}
                onCommit={(raw) => {
                  if (raw.trim() === '') return;
                  const parsed = Number(raw);
                  if (!Number.isFinite(parsed)) return;
                  replace({ ...selected, durationSeconds: Math.max(1, parsed) });
                }}
                className="w-full px-7 text-[12px] font-semibold text-ink" />
              <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[11px] text-ink-soft">{t('happinessCycle.secondUnit')}</span>
            </div>
          </OneCardSettingRow>
          {allowedUseOptions.length > 0 && onToggleAllowedUse && (
            <section className="py-0.5">
              <button
                type="button"
                onClick={() => setAllowedUsesOpen((open) => !open)}
                aria-expanded={allowedUsesOpen}
                className="flex min-h-9 w-full items-center gap-1.5 text-xs font-bold text-ink-soft transition hover:text-ink focus-visible:outline-none focus-visible:text-ink"
              >
                <span aria-hidden="true" className={`grid h-5 w-5 place-items-center text-ink-soft transition-transform ${allowedUsesOpen ? 'rotate-90' : ''}`}>
                  <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none">
                    <path d="m6 3.5 4.5 4.5L6 12.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                {t('happinessCycle.allowedUsesSummary', {
                  count: allowedUseOptions.filter((option) => selected.allowedUses?.[option.key] === true).length,
                })}
              </button>
              {allowedUsesOpen && (
                <div className="mt-2">
                  <p className="mb-2 text-[11px] leading-relaxed text-ink-soft">{t('happinessCycle.allowedUsesHint')}</p>
                  <SquareCardGrid role="group" aria-label={t('happinessCycle.allowedUses')}>
                    {allowedUseOptions.map((option) => {
                      const active = selected.allowedUses?.[option.key] === true;
                      return (
                        <button
                          key={option.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onToggleAllowedUse(selected.id, option.key, !active)}
                          className={`min-h-8 border px-2 py-1 text-left text-[11px] font-semibold transition ${active ? 'border-accent/45 bg-accent-surface text-accent' : 'border-border bg-control text-fg-muted hover:border-border-strong hover:text-fg'}`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </SquareCardGrid>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
