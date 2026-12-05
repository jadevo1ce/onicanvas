import { SPACE_RACER_KINDS, U60_RECREATION_KINDS } from './u60Recreation';
import type {
  DuplicantConfig,
  DuplicantFacilityUseConfig,
  MinionMedicineId,
  MinionMedicineUseConfig,
  MinionModel,
  MinionServicesConfig,
  MinionSharedFacilityKind,
} from '../types';
import { physicalKgForCatalogAmount } from './itemUnitModel';

const KG_CYCLE_TO_GS = 1000 / 600;

export const MINION_SCHEDULE_CYCLES: Readonly<Record<MinionModel, number>> = Object.freeze({
  standard: 1,
  bionic: 3,
});

export const MINION_SHARED_FACILITY_KINDS: readonly MinionSharedFacilityKind[] = Object.freeze([
  'wash',
  'waterCooler',
  'drink',
  'sauna',
  'hotTub',
  ...U60_RECREATION_KINDS,
  'spaceRacerTurbo',
]);

export type MinionMedicineDef = Readonly<{
  id: MinionMedicineId;
  label: string;
  policy: 'preventive' | 'event';
  effectCycles?: number;
  note: string;
}>;

export const MINION_MEDICINES: readonly MinionMedicineDef[] = Object.freeze([
  Object.freeze({
    id: 'BasicBooster',
    label: '维生素咀嚼胶囊',
    policy: 'preventive',
    effectCycles: 1,
    note: '预防型：病菌抗性 +0.5，持续 1 周期。',
  }),
  Object.freeze({
    id: 'IntermediateBooster',
    label: '免疫增补剂',
    policy: 'preventive',
    effectCycles: 2,
    note: '预防型：病菌抗性 +1，持续 2 周期。',
  }),
  Object.freeze({
    id: 'BasicRadPill',
    label: '基础辐射药丸',
    policy: 'preventive',
    effectCycles: 1,
    note: '预防型：每周期减少 100 rad，持续 1 周期。',
  }),
  Object.freeze({
    id: 'BasicCure',
    label: '治疗药片',
    policy: 'event',
    note: '事件型：患食物中毒时自行服用；发病率由玩家填写。',
  }),
  Object.freeze({
    id: 'Antihistamine',
    label: '抗敏药',
    policy: 'event',
    note: '事件型：出现过敏反应或蚊虫叮咬效果时自行服用；发生率由玩家填写。',
  }),
]);

export const minionMedicineById = new Map(MINION_MEDICINES.map((medicine) => [medicine.id, medicine]));

export const DEFAULT_MINION_SERVICES_CONFIG: Readonly<MinionServicesConfig> = Object.freeze({
  washMode: 'none',
  waterCoolerMode: 'none',
  drinkMode: 'none',
  drinkLit: false,
  saunaMode: 'none',
  saunaLit: false,
  hotTubMode: 'none',
  hotTubLit: false,
  hotTubOccupancy: 1,
  receiveBites: false,
  facilityUses: Object.freeze({}),
  medicines: Object.freeze({}),
});

const finiteNonNegative = (value: unknown, fallback: number): number => (
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback
);

const normalizeUse = (
  stored: DuplicantFacilityUseConfig | undefined,
  fallback: number,
): DuplicantFacilityUseConfig => ({
  mode: stored?.mode === 'manual' ? 'manual' : 'calculated',
  usesPerCycle: finiteNonNegative(stored?.usesPerCycle, fallback),
  inRecreationRoom: stored?.inRecreationRoom !== false,
});

export function minionScheduleCycles(model: MinionModel): number {
  return MINION_SCHEDULE_CYCLES[model];
}

export type MinionRecreationUseStats = Readonly<{
  scheduleCycles: number;
  effectCycles: number;
  inRecreationRoom: boolean;
  intervalCycles: number;
  usesPerCycle: number;
}>;

/**
 * 娱乐室内默认等 Buff 到期后的下一次休息再补用：
 * P = S * max(1, ceil(D / S))，f = 1 / P。
 * 娱乐室外允许覆盖已有 Buff，默认每次休息使用：P = S。
 */
export function minionRecreationUseStats(
  model: MinionModel,
  effectCycles: number,
  inRecreationRoom = true,
): MinionRecreationUseStats {
  const scheduleCycles = minionScheduleCycles(model);
  const normalizedEffectCycles = Math.max(0, Number.isFinite(effectCycles) ? effectCycles : 0);
  const intervalCycles = inRecreationRoom
    ? scheduleCycles * Math.max(1, Math.ceil(normalizedEffectCycles / scheduleCycles))
    : scheduleCycles;
  return Object.freeze({
    scheduleCycles,
    effectCycles: normalizedEffectCycles,
    inRecreationRoom,
    intervalCycles,
    usesPerCycle: 1 / intervalCycles,
  });
}

export function minionRecreationUsesPerCycle(
  model: MinionModel,
  effectCycles: number,
  inRecreationRoom = true,
): number {
  return minionRecreationUseStats(model, effectCycles, inRecreationRoom).usesPerCycle;
}

/** 洗手默认人次：标准复制人每周期一次，仿生人每三周期一次。 */
export function minionWashUsesPerCycle(model: MinionModel): number {
  return 1 / minionScheduleCycles(model);
}

export function minionMedicineCalculatedUsesPerCycle(medicineId: MinionMedicineId): number {
  const medicine = minionMedicineById.get(medicineId);
  return medicine?.policy === 'preventive' && (medicine.effectCycles ?? 0) > 0
    ? 1 / medicine.effectCycles!
    : 0;
}

export function minionMedicineUseSetting(
  medicineId: MinionMedicineId,
  config: MinionServicesConfig,
): Readonly<{ enabled: boolean; mode: 'calculated' | 'manual'; calculatedUsesPerCycle: number; usesPerCycle: number }> {
  const medicine = minionMedicineById.get(medicineId);
  const stored = config.medicines?.[medicineId];
  const calculatedUsesPerCycle = minionMedicineCalculatedUsesPerCycle(medicineId);
  const defaultMode = medicine?.policy === 'preventive' ? 'calculated' : 'manual';
  const mode = stored?.mode === 'manual' || stored?.mode === 'calculated'
    ? stored.mode
    : defaultMode;
  return Object.freeze({
    enabled: stored?.enabled === true,
    mode,
    calculatedUsesPerCycle,
    usesPerCycle: mode === 'manual'
      ? finiteNonNegative(stored?.usesPerCycle, calculatedUsesPerCycle)
      : calculatedUsesPerCycle,
  });
}

export function minionMedicinePorts(config: MinionServicesConfig): ReadonlyArray<Readonly<{ materialId: MinionMedicineId; rate: number }>> {
  return Object.freeze(MINION_MEDICINES.flatMap((medicine) => {
    const use = minionMedicineUseSetting(medicine.id, config);
    if (!use.enabled || use.usesPerCycle <= 0) return [];
    return [Object.freeze({
      materialId: medicine.id,
      rate: physicalKgForCatalogAmount(medicine.id, use.usesPerCycle) * KG_CYCLE_TO_GS,
    })];
  }));
}

function legacyServices(config?: DuplicantConfig): MinionServicesConfig {
  if (!config) return {};
  const legacyUses = config.facilityUses ?? {};
  return {
    washMode: config.washMode,
    waterCoolerMode: config.waterCoolerMode,
    drinkMode: config.drinkMode,
    drinkLit: config.drinkLit,
    saunaMode: config.saunaMode,
    saunaLit: config.saunaLit,
    hotTubMode: config.hotTubMode,
    hotTubLit: config.hotTubLit,
    hotTubOccupancy: config.hotTubOccupancy,
    facilityUses: {
      wash: legacyUses.wash,
      waterCooler: legacyUses.waterCooler,
      drink: legacyUses.drink,
      sauna: legacyUses.sauna,
      hotTub: legacyUses.hotTub,
    },
  };
}

export function normalizeMinionServicesConfig(
  raw: MinionServicesConfig | undefined,
  model: MinionModel,
): MinionServicesConfig {
  const input = raw ?? {};
  const facilities = Object.fromEntries(MINION_SHARED_FACILITY_KINDS.filter((kind) =>
    !(U60_RECREATION_KINDS as readonly string[]).includes(kind) || input.facilityUses?.[kind] != null
  ).map((kind) => [
    kind,
    normalizeUse(input.facilityUses?.[kind], kind === 'wash' ? minionWashUsesPerCycle(model) : 0),
  ])) as NonNullable<MinionServicesConfig['facilityUses']>;
  const medicines = Object.fromEntries(MINION_MEDICINES.map((medicine) => {
    const stored = input.medicines?.[medicine.id];
    const use = minionMedicineUseSetting(medicine.id, input);
    const normalized: MinionMedicineUseConfig = {
      enabled: stored?.enabled === true,
      mode: use.mode,
      usesPerCycle: finiteNonNegative(stored?.usesPerCycle, use.calculatedUsesPerCycle),
    };
    return [medicine.id, normalized];
  })) as NonNullable<MinionServicesConfig['medicines']>;
  const occupancy = typeof input.hotTubOccupancy === 'number' && Number.isFinite(input.hotTubOccupancy)
    ? Math.max(1, Math.min(4, Math.round(input.hotTubOccupancy)))
    : 1;
  return {
    washMode: input.washMode === 'basin' || input.washMode === 'sink' || input.washMode === 'sanitizer'
      ? input.washMode
      : 'none',
    waterCoolerMode: input.waterCoolerMode === 'water' || input.waterCoolerMode === 'milk' || input.waterCoolerMode === 'ink'
      ? input.waterCoolerMode
      : 'none',
    drinkMode: input.drinkMode === 'espresso' || input.drinkMode === 'soda' || input.drinkMode === 'juicer'
      ? input.drinkMode
      : 'none',
    drinkLit: input.drinkLit === true,
    saunaMode: input.saunaMode === 'sauna' ? 'sauna' : 'none',
    saunaLit: input.saunaLit === true,
    // 当前游戏明确禁止仿生人使用热水浴缸；在数据归一层阻断，不能只依赖 UI 隐藏。
    hotTubMode: model === 'standard' && input.hotTubMode === 'hotTub' ? 'hotTub' : 'none',
    hotTubLit: model === 'standard' && input.hotTubLit === true,
    hotTubOccupancy: occupancy,
    receiveBites: input.receiveBites === true,
    ...(input.u60Recreation ? {
      u60Recreation: Object.fromEntries((model === 'standard' ? [...U60_RECREATION_KINDS, 'spaceRacerTurbo'] as const : SPACE_RACER_KINDS)
        .filter((kind) => input.u60Recreation?.[kind] === true)
        .map((kind) => [kind, true])),
    } : {}),
    facilityUses: facilities,
    medicines,
  };
}

/** 标准复制人旧顶层字段与新 services 字段合并；新字段优先。 */
export function minionServicesFromDuplicant(config?: DuplicantConfig): MinionServicesConfig {
  const legacy = legacyServices(config);
  const nested = config?.services ?? {};
  return normalizeMinionServicesConfig({
    ...legacy,
    ...nested,
    facilityUses: { ...legacy.facilityUses, ...nested.facilityUses },
    medicines: { ...legacy.medicines, ...nested.medicines },
  }, 'standard');
}

export function minionServicesFromBionic(config?: { services?: MinionServicesConfig }): MinionServicesConfig {
  return normalizeMinionServicesConfig(config?.services, 'bionic');
}

/**
 * 兼容仍读取 DuplicantConfig 顶层字段的老代码。services 是权威值，顶层只作镜像，
 * 新代码应直接使用 services。
 */
export function mirrorMinionServicesIntoDuplicant(
  config: DuplicantConfig,
  services = minionServicesFromDuplicant(config),
): DuplicantConfig {
  return {
    ...config,
    services,
    washMode: services.washMode,
    waterCoolerMode: services.waterCoolerMode,
    drinkMode: services.drinkMode,
    drinkLit: services.drinkLit,
    saunaMode: services.saunaMode,
    saunaLit: services.saunaLit,
    hotTubMode: services.hotTubMode,
    hotTubLit: services.hotTubLit,
    hotTubOccupancy: services.hotTubOccupancy,
    facilityUses: {
      ...(config.facilityUses ?? {}),
      ...(services.facilityUses ?? {}),
    },
  };
}
