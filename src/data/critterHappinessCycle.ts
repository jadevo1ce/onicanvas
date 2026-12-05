import type {
  CritterConfig,
  CritterHappinessCycleConfig,
  CritterHappinessCycleSegment,
  CritterHappinessCycleUse,
} from '../types';

export const CRITTER_HAPPINESS_CYCLE_SCHEMA_VERSION = 1 as const;
export const DEFAULT_HAPPINESS_SEGMENT_SECONDS = 600;
export const CRITTER_HAPPINESS_MIN = -10;
export const CRITTER_HAPPINESS_MAX = 10;

export type WeightedHappinessSegment = Readonly<{
  id: string;
  durationSeconds: number;
  happiness: number;
  allowedUses?: Partial<Record<CritterHappinessCycleUse, boolean>>;
  label?: string;
  weight: number;
}>;

const finite = (value: number, fallback: number): number => Number.isFinite(value) ? value : fallback;

export const clampCritterHappiness = (value: number): number => (
  Math.max(CRITTER_HAPPINESS_MIN, Math.min(CRITTER_HAPPINESS_MAX, finite(value, 0)))
);

export function createHappinessSegment(
  happiness: number,
  durationSeconds = DEFAULT_HAPPINESS_SEGMENT_SECONDS,
  label?: string,
): CritterHappinessCycleSegment {
  return {
    id: `happiness-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    durationSeconds: Math.max(1, finite(durationSeconds, DEFAULT_HAPPINESS_SEGMENT_SECONDS)),
    happiness: clampCritterHappiness(happiness),
    ...(label?.trim() ? { label: label.trim() } : {}),
  };
}

export function defaultHappinessCycle(happiness: number): CritterHappinessCycleConfig {
  return {
    schemaVersion: CRITTER_HAPPINESS_CYCLE_SCHEMA_VERSION,
    segments: [createHappinessSegment(happiness, DEFAULT_HAPPINESS_SEGMENT_SECONDS)],
  };
}

export function normalizedHappinessSegments(
  config: Pick<CritterConfig, 'happinessMode' | 'happinessCycle' | 'happiness'>,
): readonly WeightedHappinessSegment[] {
  const raw = config.happinessMode === 'cycle'
    ? config.happinessCycle?.segments ?? []
    : [];
  const segments = raw
    .map((segment, index) => ({
      id: segment.id || `segment-${index}`,
      durationSeconds: Math.max(0, finite(segment.durationSeconds, 0)),
      happiness: clampCritterHappiness(finite(segment.happiness, config.happiness)),
      ...(segment.allowedUses ? { allowedUses: { ...segment.allowedUses } } : {}),
      ...(segment.label?.trim() ? { label: segment.label.trim() } : {}),
    }))
    .filter((segment) => segment.durationSeconds > 0);
  const effective = segments.length > 0
    ? segments
    : [{ id: 'fixed', durationSeconds: 1, happiness: finite(config.happiness, 0) }];
  const total = effective.reduce((sum, segment) => sum + segment.durationSeconds, 0);
  return effective.map((segment) => ({ ...segment, weight: segment.durationSeconds / total }));
}

export function happinessCycleDurationSeconds(
  config: Pick<CritterConfig, 'happinessMode' | 'happinessCycle' | 'happiness'>,
): number {
  return normalizedHappinessSegments(config).reduce((sum, segment) => sum + segment.durationSeconds, 0);
}

/** 对每个真实幸福度区间分别应用机制，再按时间占比积分。 */
export function averageHappinessEffect(
  config: Pick<CritterConfig, 'happinessMode' | 'happinessCycle' | 'happiness'>,
  evaluate: (happiness: number) => number,
): number {
  return normalizedHappinessSegments(config)
    .reduce((sum, segment) => sum + evaluate(segment.happiness) * segment.weight, 0);
}

export function averageHappiness(
  config: Pick<CritterConfig, 'happinessMode' | 'happinessCycle' | 'happiness'>,
): number {
  return averageHappinessEffect(config, (happiness) => happiness);
}

export function happinessTimeFraction(
  config: Pick<CritterConfig, 'happinessMode' | 'happinessCycle' | 'happiness'>,
  predicate: (happiness: number) => boolean,
): number {
  return averageHappinessEffect(config, (happiness) => predicate(happiness) ? 1 : 0);
}

/** 全局是否启用了某项设施/资源；区间勾选只负责收窄它的可使用时间。 */
export function happinessCycleUseEnabled(
  config: Pick<CritterConfig, 'tame' | 'happyMods' | 'feeder'>,
  use: CritterHappinessCycleUse,
): boolean {
  if (use === 'milk' || use === 'ink') return config.feeder === use;
  if (use === 'groomed') return config.tame && config.happyMods?.groomed === true;
  return config.happyMods?.[use] === true;
}

/**
 * 某项设施在循环中可开始交互的时间占比。
 *
 * 旧存档和只设置全局开关的配置没有区间记录，此时保持“全时段可用”；只要任一区间
 * 明确配置过该项，就严格按勾选区间的时长占比计算。
 */
export function happinessCycleUseAllowedFraction(
  config: Pick<CritterConfig, 'happinessMode' | 'happinessCycle' | 'happiness' | 'tame' | 'happyMods' | 'feeder'>,
  use: CritterHappinessCycleUse,
): number {
  return happinessCycleUseAllowedWindowFractions(config, use)
    .reduce((sum, fraction) => sum + fraction, 0);
}

/**
 * 某项设施每个允许使用区间在标准周期中所占的独立时间比例。
 *
 * 与总占比不同，这里保留区间边界，供必须在单一区间内完整完成的工作逐段取整。
 */
export function happinessCycleUseAllowedWindowFractions(
  config: Pick<CritterConfig, 'happinessMode' | 'happinessCycle' | 'happiness' | 'tame' | 'happyMods' | 'feeder'>,
  use: CritterHappinessCycleUse,
): readonly number[] {
  if (!happinessCycleUseEnabled(config, use)) return [];
  if (config.happinessMode !== 'cycle') return [1];
  const segments = normalizedHappinessSegments(config);
  const scheduled = segments.some((segment) => (
    segment.allowedUses != null
    && Object.prototype.hasOwnProperty.call(segment.allowedUses, use)
  ));
  if (!scheduled) return [1];
  return segments
    .filter((segment) => segment.allowedUses?.[use] === true)
    .map((segment) => segment.weight);
}
