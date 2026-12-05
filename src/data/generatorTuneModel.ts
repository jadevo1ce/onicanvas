import type { GeneratorTuneConfig, PowerControlStationNodeConfig } from '../types';
import { DEFAULT_WORKER_ATTRIBUTE_LEVEL } from './attributeDefaults';
import rawMaterials from './oni/materials.json';

/**
 * 当前 U59 中实际调用 MakePowerTinkerable 的八种发电建筑。
 * SteamTurbineConfig2 是代码类名；计算图/Prefab 的 entityId 是 SteamTurbine2。
 */
export const TUNABLE_GENERATOR_ENTITY_IDS = [
  'Generator',
  'HydrogenGenerator',
  'MethaneGenerator',
  'PeatGenerator',
  'PetroleumGenerator',
  'ReefGenerator',
  'SteamTurbine2',
  'WoodGasGenerator',
] as const;

export type TunableGeneratorEntityId = (typeof TUNABLE_GENERATOR_ENTITY_IDS)[number];

export const TUNABLE_GENERATOR_ENTITY_ID_SET: ReadonlySet<string> = new Set(TUNABLE_GENERATOR_ENTITY_IDS);

export const POWER_CONTROL_STATION_ENTITY_ID = 'PowerControlStation';
export const POWER_CONTROL_STATION_PROCESS_ID_PREFIX = 'b:PowerControlStation:';
export const POWER_STATION_TOOLS_MATERIAL_ID = 'PowerStationTools';
export const POWER_TINKER_EFFECT_ID = 'PowerTinker';

/** 潮汐涡轮机喷发 90/120 秒：铭牌 300 W，长期平均 225 W。 */
export const REEF_GENERATOR_PEAK_POWER_W = 300;
export const REEF_GENERATOR_ACTIVE_FRACTION = 90 / 120;
export const REEF_GENERATOR_AVERAGE_POWER_W = REEF_GENERATOR_PEAK_POWER_W * REEF_GENERATOR_ACTIVE_FRACTION;

export const GENERATOR_TUNE_POWER_MULTIPLIER = 1.5;
export const GENERATOR_TUNE_BASE_DURATION_CYCLES = 3;
export const GENERATOR_TUNE_DURATION_PER_MACHINERY = 0.025;
export const POWER_STATION_TOOL_MASS_KG = 5;
export const POWER_CONTROL_STATION_BASE_CRAFT_SECONDS = 160;
export const GENERATOR_TUNE_BASE_INSTALL_SECONDS = 30;
export const MACHINERY_WORK_SPEED_PER_POINT = 0.1;
export const LIT_WORK_SPEED_BONUS = 0.15;
export const SECONDS_PER_CYCLE = 600;

type RawMaterial = {
  id: string;
  name?: string;
  nameEn?: string;
  category?: string;
  materialCategory?: string | null;
  tags?: string[] | null;
};

export type PowerControlStationRefinedMetal = {
  id: string;
  name: string;
  nameEn: string;
};

const isSolidRefinedMetal = (material: RawMaterial): boolean => (
  material.category === 'solid'
  && (
    material.materialCategory === 'RefinedMetal'
    || (material.tags ?? []).includes('RefinedMetal')
  )
);

/**
 * 不采用旧 Wiki 的手写白名单：电控站在 U59 接受 GameTags.RefinedMetal，
 * 因此直接从当前元素表筛选固态成员（包括钢、铌、导热质和锌）。
 */
export const POWER_CONTROL_STATION_REFINED_METALS: readonly PowerControlStationRefinedMetal[] = (
  (rawMaterials as RawMaterial[])
    .filter(isSolidRefinedMetal)
    .map((material) => ({
      id: material.id,
      name: material.name ?? material.id,
      nameEn: material.nameEn ?? material.id,
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
);

export const POWER_CONTROL_STATION_REFINED_METAL_IDS: readonly string[] = (
  POWER_CONTROL_STATION_REFINED_METALS.map((material) => material.id)
);

export const POWER_CONTROL_STATION_REFINED_METAL_ID_SET: ReadonlySet<string> = new Set(
  POWER_CONTROL_STATION_REFINED_METAL_IDS,
);

export const DEFAULT_POWER_CONTROL_STATION_MATERIAL_ID = (
  POWER_CONTROL_STATION_REFINED_METAL_ID_SET.has('Copper')
    ? 'Copper'
    : POWER_CONTROL_STATION_REFINED_METAL_IDS[0]
) ?? 'Copper';

export type NormalizedGeneratorTuneConfig = {
  enabled: boolean;
  tunerMachinery: number;
  installerLit: boolean;
};

export type NormalizedPowerControlStationNodeConfig = {
  makerMachinery: number;
  makerLit: boolean;
  materialId: string;
};

export const DEFAULT_GENERATOR_TUNE_CONFIG: Readonly<NormalizedGeneratorTuneConfig> = {
  enabled: false,
  tunerMachinery: DEFAULT_WORKER_ATTRIBUTE_LEVEL,
  installerLit: false,
};

export const DEFAULT_POWER_CONTROL_STATION_CONFIG: Readonly<NormalizedPowerControlStationNodeConfig> = {
  makerMachinery: DEFAULT_WORKER_ATTRIBUTE_LEVEL,
  makerLit: false,
  materialId: DEFAULT_POWER_CONTROL_STATION_MATERIAL_ID,
};

const nonNegativeFinite = (value: unknown, fallback = 0): number => (
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback
);

export function isTunableGeneratorEntityId(entityId: string | undefined): entityId is TunableGeneratorEntityId {
  return !!entityId && TUNABLE_GENERATOR_ENTITY_ID_SET.has(entityId);
}

/** 与游戏 Tinkerable 命名对齐的语义别名。 */
export const isPowerTinkerableGenerator = isTunableGeneratorEntityId;

export function isPowerControlStationRefinedMetal(materialId: string | undefined): boolean {
  return !!materialId && POWER_CONTROL_STATION_REFINED_METAL_ID_SET.has(materialId);
}

export function powerControlStationProcessId(materialId: string): string {
  return `${POWER_CONTROL_STATION_PROCESS_ID_PREFIX}${materialId}`;
}

export function normalizeGeneratorTuneConfig(
  config: Partial<GeneratorTuneConfig> = {},
): NormalizedGeneratorTuneConfig {
  return {
    enabled: config.enabled === true,
    tunerMachinery: config.tunerMachinery == null
      ? DEFAULT_WORKER_ATTRIBUTE_LEVEL
      : nonNegativeFinite(config.tunerMachinery),
    installerLit: config.installerLit === true,
  };
}

export function normalizePowerControlStationConfig(
  config: Partial<PowerControlStationNodeConfig> = {},
): NormalizedPowerControlStationNodeConfig {
  return {
    makerMachinery: config.makerMachinery == null
      ? DEFAULT_WORKER_ATTRIBUTE_LEVEL
      : nonNegativeFinite(config.makerMachinery),
    makerLit: config.makerLit === true,
    materialId: isPowerControlStationRefinedMetal(config.materialId)
      ? config.materialId!
      : DEFAULT_POWER_CONTROL_STATION_MATERIAL_ID,
  };
}

/** 复制人执行 MachinerySpeed 工作时的实际速度倍率。 */
export function machineryWorkSpeed(machinery: number, lit = false): number {
  return 1 + MACHINERY_WORK_SPEED_PER_POINT * nonNegativeFinite(machinery)
    + (lit ? LIT_WORK_SPEED_BONUS : 0);
}

/** 工程师的调整持续周期；效果即使发电机闲置也会按时间到期。 */
export function generatorTuneDurationCycles(tunerMachinery: number): number {
  return GENERATOR_TUNE_BASE_DURATION_CYCLES
    * (1 + GENERATOR_TUNE_DURATION_PER_MACHINERY * nonNegativeFinite(tunerMachinery));
}

export function generatorTuneChipsPerCyclePerGenerator(tunerMachinery: number, installerLit = false): number {
  const durationSeconds = generatorTuneDurationCycles(tunerMachinery) * SECONDS_PER_CYCLE;
  const installSeconds = generatorTuneInstallSeconds(tunerMachinery, installerLit);
  return SECONDS_PER_CYCLE / (durationSeconds + installSeconds);
}

export function generatorTuneRefinedMetalKgPerCyclePerGenerator(tunerMachinery: number, installerLit = false): number {
  return POWER_STATION_TOOL_MASS_KG
    * generatorTuneChipsPerCyclePerGenerator(tunerMachinery, installerLit);
}

/**
 * 一台发电机持续维持调校时所需 PowerStationTools 的内部质量流率。
 * 芯片 UnitMass=5 kg，计算图内部仍以 g/s 守恒，界面可换算为枚/周期。
 */
export function generatorTuneChipRateGsPerGenerator(tunerMachinery: number, installerLit = false): number {
  return generatorTuneRefinedMetalKgPerCyclePerGenerator(tunerMachinery, installerLit)
    * 1000
    / SECONDS_PER_CYCLE;
}

export function generatorTuneInstallSeconds(tunerMachinery: number, lit = false): number {
  return GENERATOR_TUNE_BASE_INSTALL_SECONDS / machineryWorkSpeed(tunerMachinery, lit);
}

export function powerControlStationCraftSeconds(makerMachinery: number, lit = false): number {
  return POWER_CONTROL_STATION_BASE_CRAFT_SECONDS / machineryWorkSpeed(makerMachinery, lit);
}

export function tunedGeneratorPowerW(basePowerW: number, config: Partial<GeneratorTuneConfig> = {}): number {
  const powerW = Number.isFinite(basePowerW) ? Math.max(0, basePowerW) : 0;
  const normalized = normalizeGeneratorTuneConfig(config);
  if (!normalized.enabled) return powerW;
  const durationSeconds = generatorTuneDurationCycles(normalized.tunerMachinery) * SECONDS_PER_CYCLE;
  const installSeconds = generatorTuneInstallSeconds(normalized.tunerMachinery, normalized.installerLit);
  const uptime = durationSeconds / (durationSeconds + installSeconds);
  return powerW * (1 + (GENERATOR_TUNE_POWER_MULTIPLIER - 1) * uptime);
}

export type GeneratorTuneStats = NormalizedGeneratorTuneConfig & {
  /** Buff 激活期间的游戏原始倍率。 */
  activePowerMultiplier: number;
  /** 将到期后的安装空窗计入后，长期平均发电倍率。 */
  powerMultiplier: number;
  durationCycles: number;
  durationSeconds: number;
  /** 每次 Buff 周期 = 生效持续时间 + 下一次安装净工时。 */
  maintenanceIntervalSeconds: number;
  /** Buff 在长期时间轴上的覆盖率。 */
  buffUptime: number;
  chipsPerCycle: number;
  refinedMetalKgPerCycle: number;
  chipRateGs: number;
  installWorkSeconds: number;
  workSpeed: number;
};

export function generatorTuneStats(config: Partial<GeneratorTuneConfig> = {}): GeneratorTuneStats {
  const normalized = normalizeGeneratorTuneConfig(config);
  const durationCycles = generatorTuneDurationCycles(normalized.tunerMachinery);
  const durationSeconds = durationCycles * SECONDS_PER_CYCLE;
  const workSpeed = machineryWorkSpeed(normalized.tunerMachinery, normalized.installerLit);
  const installWorkSeconds = GENERATOR_TUNE_BASE_INSTALL_SECONDS / workSpeed;
  const maintenanceIntervalSeconds = durationSeconds + installWorkSeconds;
  const activeFactor = normalized.enabled ? 1 : 0;
  const buffUptime = activeFactor * durationSeconds / maintenanceIntervalSeconds;
  const powerMultiplier = 1 + (GENERATOR_TUNE_POWER_MULTIPLIER - 1) * buffUptime;
  const chipsPerCycle = (SECONDS_PER_CYCLE / maintenanceIntervalSeconds) * activeFactor;
  const refinedMetalKgPerCycle = POWER_STATION_TOOL_MASS_KG * chipsPerCycle;
  const chipRateGs = refinedMetalKgPerCycle * 1000 / SECONDS_PER_CYCLE;
  return {
    ...normalized,
    activePowerMultiplier: GENERATOR_TUNE_POWER_MULTIPLIER,
    powerMultiplier,
    durationCycles,
    durationSeconds,
    maintenanceIntervalSeconds,
    buffUptime,
    chipsPerCycle,
    refinedMetalKgPerCycle,
    chipRateGs,
    installWorkSeconds,
    workSpeed,
  };
}

export type PowerControlStationStats = NormalizedPowerControlStationNodeConfig & {
  workSpeed: number;
  craftSeconds: number;
  chipsPerCycle: number;
  inputRateGs: number;
  outputRateGs: number;
};

export function powerControlStationStats(
  config: Partial<PowerControlStationNodeConfig> = {},
): PowerControlStationStats {
  const normalized = normalizePowerControlStationConfig(config);
  const workSpeed = machineryWorkSpeed(normalized.makerMachinery, normalized.makerLit);
  const craftSeconds = POWER_CONTROL_STATION_BASE_CRAFT_SECONDS / workSpeed;
  const outputRateGs = POWER_STATION_TOOL_MASS_KG * 1000 / craftSeconds;
  return {
    ...normalized,
    workSpeed,
    craftSeconds,
    chipsPerCycle: SECONDS_PER_CYCLE / craftSeconds,
    inputRateGs: outputRateGs,
    outputRateGs,
  };
}
