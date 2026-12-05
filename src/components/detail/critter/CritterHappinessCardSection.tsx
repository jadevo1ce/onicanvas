import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  CritterConfig,
  CritterHappinessCycleSegment,
  CritterHappinessCycleUse,
} from '../../../types';
import {
  canOvercrowd,
  critterFoodHappinessBonus,
  critterFoodHappinessBonusActive,
  crowdedForHappiness,
  happinessBracket,
  happySourcesFor,
  isAquatic,
  isFlying,
  isRanchable,
  MILK_FEEDER_KG_PER_CYCLE,
  MOSQUITO_BITE_VISITS_REQUIRED_PER_CYCLE,
  MOSQUITO_ID,
  PARROT_FISH_FRESH_AIR_OXYGEN_KG_PER_CYCLE,
} from '../../../data/critterModel';
import { iconUrl } from '../../../data/database';
import { defaultHappinessCycle } from '../../../data/critterHappinessCycle';
import { critterCondoSecondsPerEvent, MILK_FEEDER_SECONDS_PER_EVENT } from '../../../data/ranchLaborModel';
import type { DriverCtx } from '../driverRegistry';
import { DraftNumberInput, OneCardSettingRow, Seg, TwoCardSettingRow } from '../primitives';
import {
  CritterHappinessCycleEditor,
  type HappinessCycleUseOption,
} from '../critterHappinessCycle/CritterHappinessCycleEditor';
import { SquareCardGrid, SquareOptionCard } from '../SquareOptionCard';

const happinessSourceIcon = (critterId: string, source: 'groomed' | 'condo' | 'freshAir'): string => {
  if (source === 'groomed') return isAquatic(critterId) ? 'UnderwaterRanchStation' : 'RanchStation';
  if (source === 'condo') {
    if (isAquatic(critterId)) return 'UnderwaterCritterCondo';
    if (isFlying(critterId)) return 'AirBorneCritterCondo';
    return 'CritterCondo';
  }
  return critterId;
};

const FIXED_HAPPINESS_BRACKET_KEYS = {
  快乐: 'happinessCycle.happy',
  满足: 'happinessCycle.content',
  郁闷: 'happinessCycle.glum',
  痛苦: 'happinessCycle.miserable',
} as const satisfies Record<ReturnType<typeof happinessBracket>, string>;

type CycleGlobalUse = CritterHappinessCycleUse | 'bitten';
type CycleGlobalUseOption = Readonly<{ key: CycleGlobalUse; label: string }>;

export function fixedHappinessBracketKey(happiness: number) {
  return FIXED_HAPPINESS_BRACKET_KEYS[happinessBracket(happiness)];
}

const withoutAllowedUse = (
  segment: CritterHappinessCycleSegment,
  use: CritterHappinessCycleUse,
): CritterHappinessCycleSegment => {
  if (!segment.allowedUses || !Object.prototype.hasOwnProperty.call(segment.allowedUses, use)) return segment;
  const allowedUses = { ...segment.allowedUses };
  delete allowedUses[use];
  if (Object.keys(allowedUses).length > 0) return { ...segment, allowedUses };
  const { allowedUses: ignored, ...rest } = segment;
  void ignored;
  return rest;
};

// 动物新版幸福度区域：固定/变化模式、设施方卡、负面状态与拥挤二级编辑。
// 物种差异只从 critterModel 的能力函数读取，不在组件内维护物种白名单。
export function CritterHappinessCardSection({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { t } = useTranslation('detail');
  const { cfg, ports } = ctx;
  const [crowdingOpen, setCrowdingOpen] = useState(false);
  const cycleMode = cfg.happinessMode === 'cycle';
  const m = ports.meta;
  const setMod = (key: keyof NonNullable<CritterConfig['happyMods']>, value: boolean | number) => {
    ctx.update({ happyMods: { ...(cfg.happyMods ?? {}), [key]: value } });
  };
  const setMode = (mode: 'fixed' | 'cycle') => ctx.update({
    happinessMode: mode,
    ...(mode === 'cycle' && !cfg.happinessCycle ? { happinessCycle: defaultHappinessCycle(cfg.happiness) } : {}),
  });
  const happinessText = `${cfg.happiness >= 0 ? '+' : ''}${Math.round(cfg.happiness * 100) / 100}`;
  const crowdedOver = Math.max(0, Number(cfg.happyMods?.crowdedOver ?? 0));
  const foodBonus = critterFoodHappinessBonus(ctx.entityId);
  const foodBonusActive = critterFoodHappinessBonusActive(cfg, ctx.entityId);
  const cycleUseOptions: HappinessCycleUseOption[] = [
    ...(cfg.tame && isRanchable(ctx.entityId)
      ? [{ key: 'groomed' as const, label: t('happiness.groomingStation') }]
      : []),
    ...(isRanchable(ctx.entityId)
      ? [{ key: 'condo' as const, label: t('happiness.critterCondo') }]
      : []),
    { key: 'milk', label: t('happiness.brackene') },
    { key: 'ink', label: t('happiness.ink') },
    ...(happySourcesFor(ctx.entityId).some((source) => source.key === 'freshAir')
      ? [{ key: 'freshAir' as const, label: t('happiness.breatheOxygen') }]
      : []),
  ];
  const globalCycleUseOptions: CycleGlobalUseOption[] = [
    ...cycleUseOptions.filter((option) => option.key !== 'condo'),
    ...(ctx.entityId !== MOSQUITO_ID
      ? [{ key: 'bitten' as const, label: t('happiness.bitten') }]
      : []),
  ];
  const cycleUseActive = (use: CycleGlobalUse): boolean => {
    if (use === 'bitten') return cfg.receiveBites === true;
    if (use === 'milk' || use === 'ink') return cfg.feeder === use;
    return cfg.happyMods?.[use] === true;
  };
  const withHiddenCycleUsesSynced = (patch: Partial<CritterConfig>): Partial<CritterConfig> => {
    const segments = patch.happinessCycle?.segments;
    if (!segments?.some((segment) => Object.prototype.hasOwnProperty.call(segment.allowedUses ?? {}, 'condo'))) {
      return patch;
    }
    return {
      ...patch,
      happyMods: {
        ...(cfg.happyMods ?? {}),
        ...(patch.happyMods ?? {}),
        condo: segments.some((segment) => segment.allowedUses?.condo === true),
      },
    };
  };
  const applyCyclePatch = (patch: Partial<CritterConfig>) => ctx.update(withHiddenCycleUsesSynced(patch));
  const updateCycleUses = (
    segments: CritterHappinessCycleSegment[],
    patch: Partial<CritterConfig>,
  ) => applyCyclePatch({
    ...patch,
    happinessCycle: { schemaVersion: 1, segments },
  });
  const setGlobalCycleUse = (use: CycleGlobalUse, active: boolean) => {
    if (use === 'bitten') {
      ctx.update({ receiveBites: active });
      return;
    }
    let segments = cfg.happinessCycle?.segments ?? [];
    const patch: Partial<CritterConfig> = {};
    if (use === 'milk' || use === 'ink') {
      const opposite = use === 'milk' ? 'ink' : 'milk';
      if (active) {
        patch.feeder = use;
        segments = segments.map((segment) => withoutAllowedUse(segment, opposite));
      } else if (cfg.feeder === use) {
        patch.feeder = undefined;
      }
    } else {
      patch.happyMods = { ...(cfg.happyMods ?? {}), [use]: active };
    }
    if (!active) segments = segments.map((segment) => withoutAllowedUse(segment, use));
    updateCycleUses(segments, patch);
  };
  const toggleSegmentUse = (segmentId: string, use: CritterHappinessCycleUse, active: boolean) => {
    let segments = cfg.happinessCycle?.segments ?? [];
    const patch: Partial<CritterConfig> = {};
    if (active && (use === 'milk' || use === 'ink')) {
      const opposite = use === 'milk' ? 'ink' : 'milk';
      patch.feeder = use;
      segments = segments.map((segment) => withoutAllowedUse(segment, opposite));
    } else if (active) {
      patch.happyMods = { ...(cfg.happyMods ?? {}), [use]: true };
    }
    segments = segments.map((segment) => (
      segment.id === segmentId
        ? { ...segment, allowedUses: { ...(segment.allowedUses ?? {}), [use]: active } }
        : segment
    ));
    updateCycleUses(segments, patch);
  };

  return (
    <section className="flex flex-col gap-2.5" data-critter-card-happiness>
      <TwoCardSettingRow label={t('happiness.title')}>
        <Seg
          value={cycleMode ? 'cycle' : 'fixed'}
          onChange={setMode}
          options={[{ v: 'fixed', label: t('happiness.fixed') }, { v: 'cycle', label: t('happiness.cycle') }]}
        />
      </TwoCardSettingRow>

      <div className="flex min-h-6 items-baseline justify-between gap-3">
        {!cycleMode && (
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-bold tabular-nums text-codex-maroon">{happinessText}</span>
            <span className="text-xs text-ink-soft">{t(fixedHappinessBracketKey(cfg.happiness))}</span>
          </div>
        )}
        <span className="ml-auto text-[11px] tabular-nums text-ink-soft">
          {t('happiness.breedingMetabolism', { breeding: Math.round(m.breedMul * 100) / 100, metabolism: Math.round(m.metabolismMul * 100) / 100 })}
        </span>
      </div>

      {cycleMode ? (
        <div className="flex flex-col gap-3">
          <CritterHappinessCycleEditor
            config={cfg}
            onChange={applyCyclePatch}
            allowedUseOptions={cycleUseOptions}
            onToggleAllowedUse={toggleSegmentUse}
          />
          <HappinessCardRail label={t('happinessCycle.globalUses')} mutedLabel>
            {globalCycleUseOptions.map((option) => (
              <CycleUseToggleCard
                key={option.key}
                use={option.key}
                critterId={ctx.entityId}
                label={option.label}
                active={cycleUseActive(option.key)}
                onToggle={(active) => setGlobalCycleUse(option.key, active)}
              />
            ))}
          </HappinessCardRail>
          <p className="text-[10px] leading-relaxed text-ink-soft">{t('happinessCycle.globalUsesHint')}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {isRanchable(ctx.entityId) && (
            <HappinessCardRail label={t('happiness.positive')}>
              {happySourcesFor(ctx.entityId).filter((source) => source.key !== 'groomed' || cfg.tame).map((source) => (
                <HappinessToggleCard
                  key={source.key}
                  label={t(source.key === 'condo' ? 'happiness.critterCondo' : source.key === 'groomed' ? 'happiness.groomed' : 'happiness.freshAir')}
                  value={source.val}
                  iconId={happinessSourceIcon(ctx.entityId, source.key)}
                  active={!!cfg.happyMods?.[source.key]}
                  onToggle={(active) => setMod(source.key, active)}
                />
              ))}
              {foodBonus && (
                <HappinessToggleCard
                  label={foodBonus.label}
                  value={foodBonus.value}
                  detail={t('happiness.foodEffect')}
                  iconId={foodBonus.foodId}
                  active={foodBonusActive}
                  readOnly
                />
              )}
              <HappinessToggleCard
                label={t('happiness.brackene')}
                value={5}
                detail={t('happiness.feeder')}
                iconId={isAquatic(ctx.entityId) ? 'UnderwaterMilkFeeder' : 'MilkFeeder'}
                badgeIconId="Milk"
                active={cfg.feeder === 'milk'}
                onToggle={(active) => ctx.update({ feeder: active ? 'milk' : undefined })}
              />
              <HappinessToggleCard
                label={t('happiness.ink')}
                value={3}
                detail={t('happiness.feeder')}
                iconId={isAquatic(ctx.entityId) ? 'UnderwaterMilkFeeder' : 'MilkFeeder'}
                badgeIconId="Ink"
                active={cfg.feeder === 'ink'}
                onToggle={(active) => ctx.update({ feeder: active ? 'ink' : undefined })}
              />
            </HappinessCardRail>
          )}

          <HappinessCardRail label={t('happiness.negative')}>
            {cfg.tame && (
              <HappinessToggleCard label={t('happiness.tame')} value={-1} iconId={ctx.entityId} active readOnly />
            )}
            {ctx.entityId !== 'Mosquito' && (
              <HappinessToggleCard
                label={t('happiness.bitten')}
                value={-1}
                iconId="Mosquito"
                active={cfg.receiveBites === true}
                onToggle={(receiveBites) => ctx.update({ receiveBites })}
              />
            )}
            <HappinessToggleCard
              label={t('happiness.temperatureDiscomfort')}
              value={-1}
              iconId="ui/temperature/heat_sink_blue"
              active={!!cfg.happyMods?.tempBad}
              onToggle={(active) => setMod('tempBad', active)}
            />
            {canOvercrowd(ctx.entityId) && (
              <HappinessCrowdingCard value={crowdedOver} expanded={crowdingOpen} onClick={() => setCrowdingOpen((open) => !open)} />
            )}
          </HappinessCardRail>

          {crowdingOpen && canOvercrowd(ctx.entityId) && (
            <HappinessCrowdingEditor
              value={crowdedOver}
              onChange={(value) => setMod('crowdedOver', value)}
              onTarget={(target) => setMod('crowdedOver', crowdedForHappiness({ ...cfg }, ctx.entityId, target))}
              onClose={() => setCrowdingOpen(false)}
            />
          )}
        </div>
      )}
    </section>
  );
}

function HappinessCardRail({ label, mutedLabel = false, children }: {
  label: string;
  mutedLabel?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className={`text-xs font-bold ${mutedLabel ? 'text-ink-soft' : 'text-ink'}`}>{label}</h4>
      <SquareCardGrid role="group" aria-label={label}>
        {children}
      </SquareCardGrid>
    </section>
  );
}

function CycleUseToggleCard({ use, critterId, label, active, onToggle }: {
  use: CycleGlobalUse;
  critterId: string;
  label: string;
  active: boolean;
  onToggle: (active: boolean) => void;
}) {
  const { t } = useTranslation('detail');
  const isFeeder = use === 'milk' || use === 'ink';
  const iconId = use === 'bitten'
    ? MOSQUITO_ID
    : isFeeder
    ? (isAquatic(critterId) ? 'UnderwaterMilkFeeder' : 'MilkFeeder')
    : use === 'freshAir' ? 'Oxygen' : happinessSourceIcon(critterId, use);
  const detail = use === 'bitten'
    ? t('happinessCycle.biteUseDetail', { amount: MOSQUITO_BITE_VISITS_REQUIRED_PER_CYCLE })
    : use === 'groomed'
    ? t('happinessCycle.groomingUseDetail')
    : use === 'condo'
      ? t('happinessCycle.facilityUseDetail', { seconds: critterCondoSecondsPerEvent(critterId) })
      : use === 'freshAir'
        ? t('happinessCycle.oxygenUseDetail', { amount: PARROT_FISH_FRESH_AIR_OXYGEN_KG_PER_CYCLE })
        : t('happinessCycle.feederUseDetail', {
            amount: MILK_FEEDER_KG_PER_CYCLE,
            seconds: MILK_FEEDER_SECONDS_PER_EVENT,
          });
  return (
    <SquareOptionCard
      icon={<span className="relative flex h-12 w-14 items-center justify-center" aria-hidden="true">
        <img src={iconUrl(iconId)} alt="" draggable={false}
          className={`oni-icon h-11 w-11 object-contain ${active ? 'lit' : ''}`}
          onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }} />
        {isFeeder && (
          <span className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center">
            <img src={iconUrl(use === 'milk' ? 'Milk' : 'Ink')} alt="" draggable={false} className="oni-icon h-5 w-5 object-contain" />
          </span>
        )}
      </span>}
      title={label}
      detail={detail}
      selected={active}
      onActivate={() => onToggle(!active)}
      actionLabel={t('happiness.toggle', { action: t(active ? 'happiness.disable' : 'happiness.enable'), label })}
      titleClassName={active ? 'text-codex-maroon' : 'text-ink'}
      detailClassName={active ? 'text-codex-maroon/75' : 'text-ink-soft'}
    />
  );
}

function HappinessToggleCard({ label, value, iconId, badgeIconId, detail, active, onToggle, readOnly = false }: {
  label: string;
  value: number;
  iconId: string;
  badgeIconId?: string;
  detail?: string;
  active: boolean;
  onToggle?: (active: boolean) => void;
  readOnly?: boolean;
}) {
  const { t } = useTranslation('detail');
  const shownValue = `${value > 0 ? '+' : ''}${value}`;
  const icon = (
      <span className="relative flex h-12 w-14 items-center justify-center" aria-hidden="true">
        <img src={iconUrl(iconId)} alt="" draggable={false}
          className={`oni-icon h-11 w-11 object-contain ${active && value > 0 ? 'lit' : ''}`}
          onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }} />
        {badgeIconId && (
          <span className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center">
            <img src={iconUrl(badgeIconId)} alt="" draggable={false} className="oni-icon h-5 w-5 object-contain"
              onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }} />
          </span>
        )}
      </span>
  );
  return (
    <SquareOptionCard
      icon={icon}
      title={label}
      detail={`${detail ? `${detail} · ` : ''}${t('happiness.value', { value: shownValue })}`}
      selected={active}
      muted={readOnly && !active}
      actionLabel={readOnly ? undefined : t('happiness.toggle', { action: t(active ? 'happiness.disable' : 'happiness.enable'), label })}
      onActivate={readOnly ? undefined : () => onToggle?.(!active)}
      titleClassName={active && value > 0 ? 'text-codex-maroon' : 'text-ink'}
      detailClassName={value < 0 && active ? 'text-danger' : active ? 'text-accent' : 'text-ink-soft'}
      className={readOnly ? 'cursor-default' : ''}
      rootProps={readOnly ? { 'aria-label': t('happiness.readOnlyAria', { label, status: t(active ? 'happiness.active' : 'happiness.inactive'), value: shownValue }) } : undefined}
    />
  );
}

function HappinessCrowdingCard({ value, expanded, onClick }: { value: number; expanded: boolean; onClick: () => void }) {
  const { t } = useTranslation('detail');
  const effective = value > 0;
  return (
    <SquareOptionCard
      icon={<span className="flex h-12 w-14 items-center justify-center" aria-hidden="true">
        <span className={`flex items-baseline gap-0.5 tabular-nums ${effective ? 'text-codex-maroon' : 'text-ink'}`}>
          <span className="text-2xl font-bold leading-none">{value}</span>
          <span className="text-[10px] text-ink-soft">{t('happiness.critterUnit')}</span>
        </span>
      </span>}
      title={t('happiness.crowded')}
      detail={t('happiness.value', { value: effective ? `−${value}` : '0' })}
      selected={effective}
      expanded={expanded}
      onActivate={onClick}
      actionLabel={t('happiness.crowdingAction', { count: value, expanded: expanded ? t('happiness.expanded') : '' })}
      titleClassName="text-ink"
      detailClassName={effective ? 'text-danger' : 'text-ink-soft'}
    />
  );
}

function HappinessCrowdingEditor({ value, onChange, onTarget, onClose }: {
  value: number;
  onChange: (value: number) => void;
  onTarget: (target: number) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('detail');
  return (
    <section className="flex flex-col gap-2.5 bg-black/[0.025] px-3 py-2.5" aria-label={t('happiness.crowdingConfig')} data-crowding-editor>
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-xs font-bold text-ink">{t('happiness.crowded')}</h4>
        <button type="button" onClick={onClose}
          className="text-[11px] font-bold text-ink-soft hover:text-codex-maroon focus-visible:outline-none focus-visible:underline">{t('happiness.collapse')}</button>
      </div>
      <OneCardSettingRow label={t('happiness.overCapacity')}>
        <div className="relative w-full">
          <DraftNumberInput value={value} min={0} step={1}
            onCommit={(raw) => {
              const parsed = Number(raw);
              onChange(Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
            }}
            className="w-full pl-7 pr-7 text-[12px] font-semibold text-ink" />
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[11px] text-ink-soft">{t('happiness.critterUnit')}</span>
        </div>
      </OneCardSettingRow>
      <OneCardSettingRow label={t('happiness.deriveCrowding')}>
        <DraftNumberInput value="" placeholder={t('happiness.placeholder')} min={-10} max={10} step={1}
          onCommit={(raw) => {
            if (raw.trim() === '') return;
            const target = Number(raw);
            if (Number.isFinite(target)) onTarget(target);
          }}
          className="w-full text-[12px] font-semibold text-ink" />
      </OneCardSettingRow>
    </section>
  );
}
