import type { AtmoSuitDurabilitySetting, DuplicantConfig } from '../types';

/** 当前游戏 AtmoSuitConfig：完整穿戴 1 周期损失 10% 耐久。 */
export const ATMO_SUIT_BASE_DURABILITY_LOSS_PER_WORN_CYCLE = 0.1;
/** “太空服持久性训练”让实际穿戴时长按 75% 结算，即磨损降低 25%。 */
export const ATMO_SUIT_SUSTAINABILITY_TRAINING_MULTIPLIER = 0.75;

export type AtmoSuitDurabilityOption = Readonly<{
  id: AtmoSuitDurabilitySetting;
  label: string;
  multiplier: number;
  note: string;
}>;

/** Durability.OnSpawn 中与游戏难度档逐一对应的损耗倍率。 */
export const ATMO_SUIT_DURABILITY_OPTIONS: readonly AtmoSuitDurabilityOption[] = Object.freeze([
  Object.freeze({ id: 'indestructible', label: '永不磨损', multiplier: 0, note: '不损失耐久；本体游戏默认值。' }),
  Object.freeze({ id: 'reinforced', label: '加固', multiplier: 0.5, note: '磨损速度为默认的 50%。' }),
  Object.freeze({ id: 'default', label: '默认', multiplier: 1, note: '每完整穿戴 1 周期损失 10% 耐久；DLC 默认值。' }),
  Object.freeze({ id: 'flimsy', label: '易损', multiplier: 1.5, note: '磨损速度为默认的 150%。' }),
  Object.freeze({ id: 'threadbare', label: '破败不堪', multiplier: 2, note: '磨损速度为默认的 200%。' }),
]);

export const DEFAULT_ATMO_SUIT_DURABILITY_SETTING: AtmoSuitDurabilitySetting = 'default';

export function normalizeAtmoSuitWearPercent(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.min(100, Math.max(0, numeric));
}

export function normalizeAtmoSuitDurabilitySetting(value: unknown): AtmoSuitDurabilitySetting {
  return ATMO_SUIT_DURABILITY_OPTIONS.some((option) => option.id === value)
    ? value as AtmoSuitDurabilitySetting
    : DEFAULT_ATMO_SUIT_DURABILITY_SETTING;
}

export function atmoSuitDurabilityMultiplier(setting: unknown): number {
  const normalized = normalizeAtmoSuitDurabilitySetting(setting);
  return ATMO_SUIT_DURABILITY_OPTIONS.find((option) => option.id === normalized)?.multiplier ?? 1;
}

export type AtmoSuitWearStats = Readonly<{
  wearPercent: number;
  wornCycleFraction: number;
  durabilitySetting: AtmoSuitDurabilitySetting;
  difficultyMultiplier: number;
  sustainabilityTraining: boolean;
  trainingMultiplier: number;
  durabilityLossPerCycle: number;
  repairsPerCycle: number;
  averageCyclesPerRepair?: number;
}>;

/**
 * 长期稳态中，一件气压服从 100% 耐久走到 0% 恰好对应一次修复。
 * 因而“每周期损失的耐久比例”与“每周期平均修复次数”数值相同。
 */
export function atmoSuitWearStats(
  config: Pick<
    DuplicantConfig,
    'atmoSuitWearPercent' | 'atmoSuitDurabilitySetting' | 'atmoSuitSustainabilityTraining'
  > = {},
): AtmoSuitWearStats {
  const wearPercent = normalizeAtmoSuitWearPercent(config.atmoSuitWearPercent);
  const wornCycleFraction = wearPercent / 100;
  const durabilitySetting = normalizeAtmoSuitDurabilitySetting(config.atmoSuitDurabilitySetting);
  const difficultyMultiplier = atmoSuitDurabilityMultiplier(durabilitySetting);
  const sustainabilityTraining = config.atmoSuitSustainabilityTraining === true;
  const trainingMultiplier = sustainabilityTraining
    ? ATMO_SUIT_SUSTAINABILITY_TRAINING_MULTIPLIER
    : 1;
  const durabilityLossPerCycle = wornCycleFraction
    * ATMO_SUIT_BASE_DURABILITY_LOSS_PER_WORN_CYCLE
    * difficultyMultiplier
    * trainingMultiplier;
  return Object.freeze({
    wearPercent,
    wornCycleFraction,
    durabilitySetting,
    difficultyMultiplier,
    sustainabilityTraining,
    trainingMultiplier,
    durabilityLossPerCycle,
    repairsPerCycle: durabilityLossPerCycle,
    ...(durabilityLossPerCycle > 0 ? { averageCyclesPerRepair: 1 / durabilityLossPerCycle } : {}),
  });
}
