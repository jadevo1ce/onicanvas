import type {
  MinionGarnishConfig,
  MinionGarnishKind,
  MinionModel,
} from '../types';

export const CYCLE_SECONDS = 600;
/** 仿生人按默认三周期日程集中补充移动电源，只触发一次有效餐桌佐料事件。 */
export const BIONIC_GARNISH_INTERVAL_CYCLES = 3;

export type MinionGarnishDefinition = Readonly<{
  kind: Exclude<MinionGarnishKind, 'none'>;
  materialId: 'TableSalt' | 'Caviar';
  label: string;
  nameEn: string;
  massPerUseG: number;
  priority: number;
  effectId: 'MessTableSalt' | 'MessCaviar';
  morale: number;
  stressDeltaPerCycle?: number;
  standardDurationCycles: number;
  bionicDurationCycles: number;
  messTableStorageG: number;
  communalTableStorageG: number;
  primaryElementId: 'Salt' | 'Creature';
  dlc?: 'DLC5';
}>;

/**
 * Decompiled U59 Garnish.All/TableSaltTuning/CaviarTuning truth.
 * Caviar has the higher priority, so a dining event consumes exactly one of
 * these definitions rather than summing both materials.
 */
export const MINION_GARNISH_DEFINITIONS: readonly MinionGarnishDefinition[] = Object.freeze([
  Object.freeze({
    kind: 'tableSalt',
    materialId: 'TableSalt',
    label: '食盐',
    nameEn: 'Table Salt',
    massPerUseG: 1,
    priority: 0,
    effectId: 'MessTableSalt',
    morale: 1,
    standardDurationCycles: 1.1,
    bionicDurationCycles: 3,
    messTableStorageG: 5,
    communalTableStorageG: 15,
    primaryElementId: 'Salt',
  }),
  Object.freeze({
    kind: 'caviar',
    materialId: 'Caviar',
    label: '鱼子酱',
    nameEn: 'Caviar',
    massPerUseG: 200,
    priority: 10,
    effectId: 'MessCaviar',
    morale: 3,
    stressDeltaPerCycle: -10,
    standardDurationCycles: 1,
    bionicDurationCycles: 3,
    messTableStorageG: 1000,
    communalTableStorageG: 3000,
    primaryElementId: 'Creature',
    dlc: 'DLC5',
  }),
]);

export const MINION_GARNISH_BY_KIND = new Map(
  MINION_GARNISH_DEFINITIONS.map((definition) => [definition.kind, definition] as const),
);

export const MINION_GARNISH_BY_MATERIAL_ID = new Map(
  MINION_GARNISH_DEFINITIONS.map((definition) => [definition.materialId, definition] as const),
);

export const GARNISH_MATERIALS = Object.freeze(MINION_GARNISH_DEFINITIONS.map((definition) => Object.freeze({
  id: definition.materialId,
  name: definition.label,
  nameEn: definition.nameEn,
  category: 'other' as const,
  unit: 'g/s' as const,
})));

export const DEFAULT_MINION_GARNISH_CONFIG: Readonly<Required<MinionGarnishConfig>> = Object.freeze({
  kind: 'none',
  frequencyMode: 'calculated',
  usesPerCycle: 1,
});

export function normalizeMinionGarnishUsesPerCycle(value: unknown, fallback = 1): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : Math.max(0, fallback);
}

export function normalizeMinionGarnishConfig(value?: MinionGarnishConfig | null): Required<MinionGarnishConfig> {
  const kind = value?.kind === 'tableSalt' || value?.kind === 'caviar' || value?.kind === 'none'
    ? value.kind
    : DEFAULT_MINION_GARNISH_CONFIG.kind;
  const frequencyMode = value?.frequencyMode === 'manual' ? 'manual' : 'calculated';
  return {
    kind,
    frequencyMode,
    usesPerCycle: normalizeMinionGarnishUsesPerCycle(
      value?.usesPerCycle,
      DEFAULT_MINION_GARNISH_CONFIG.usesPerCycle,
    ),
  };
}

export function calculatedStandardGarnishUsesPerCycle(calorieMultiplier: number): number {
  if (!(calorieMultiplier > 0) || !Number.isFinite(calorieMultiplier)) return 0;
  // Under the normal one-downtime-block schedule, harder hunger settings make
  // one EatChore larger; they do not create 1.5 or 2 table entries per cycle.
  return Math.min(1, calorieMultiplier);
}

export function calculatedBionicGarnishUsesPerCycle(): number {
  return 1 / BIONIC_GARNISH_INTERVAL_CYCLES;
}

export function minionGarnishUsesPerCycle(args: Readonly<{
  config?: MinionGarnishConfig | null;
  model: MinionModel;
  calorieMultiplier?: number;
}>): number {
  const config = normalizeMinionGarnishConfig(args.config);
  if (config.kind === 'none') return 0;
  if (args.model === 'standard') {
    const calculated = calculatedStandardGarnishUsesPerCycle(args.calorieMultiplier ?? 1);
    if (calculated <= 0) return 0;
    return config.frequencyMode === 'manual' ? config.usesPerCycle : calculated;
  }
  // Power Banks are consumed continuously, but a Bionic Duplicant normally
  // replenishes them in one dining-table event on its three-cycle schedule.
  // Do not mistake the Power Bank consumption multiplier for table visits.
  const calculated = calculatedBionicGarnishUsesPerCycle();
  return config.frequencyMode === 'manual' ? config.usesPerCycle : calculated;
}

export function minionGarnishStats(args: Readonly<{
  config?: MinionGarnishConfig | null;
  model: MinionModel;
  calorieMultiplier?: number;
}>): Readonly<{
  config: Required<MinionGarnishConfig>;
  definition?: MinionGarnishDefinition;
  usesPerCycle: number;
  massPerCycleG: number;
  rateGs: number;
  effectDurationCycles: number;
  effectCoverage: number;
}> {
  const config = normalizeMinionGarnishConfig(args.config);
  const definition = config.kind === 'none' ? undefined : MINION_GARNISH_BY_KIND.get(config.kind);
  const usesPerCycle = definition ? minionGarnishUsesPerCycle({ ...args, config }) : 0;
  const massPerCycleG = (definition?.massPerUseG ?? 0) * usesPerCycle;
  const effectDurationCycles = definition
    ? args.model === 'bionic' ? definition.bionicDurationCycles : definition.standardDurationCycles
    : 0;
  return Object.freeze({
    config,
    definition,
    usesPerCycle,
    massPerCycleG,
    rateGs: massPerCycleG / CYCLE_SECONDS,
    effectDurationCycles,
    effectCoverage: Math.min(1, usesPerCycle * effectDurationCycles),
  });
}

export function isGramDisplayMaterial(materialId?: string): boolean {
  return materialId != null && MINION_GARNISH_BY_MATERIAL_ID.has(materialId as 'TableSalt' | 'Caviar');
}
