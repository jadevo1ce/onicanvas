import { physicalKgForCatalogAmount } from './itemUnitModel';

export const ELECTROBANK_MATERIAL_ID = 'Electrobank';
export const EMPTY_ELECTROBANK_MATERIAL_ID = 'EmptyElectrobank';
export const ELECTROBANK_CAPACITY_J = 120_000;
export const ELECTROBANK_CHARGER_ACTIVE_POWER_W = 480;
export const ELECTROBANK_CHARGE_RATE_W = 400;
export const ATOMIC_ELECTROBANK_SELF_CHARGE_W = 60;
export const ATOMIC_ELECTROBANK_LIFETIME_SECONDS = 90_000;
export const ATOMIC_ELECTROBANK_LIFETIME_CYCLES = 150;
export const ATOMIC_ELECTROBANK_RADIATION_RADS_PER_CYCLE = 120;
export const URANIUM_ELECTROBANK_RADIATION_RADS_PER_CYCLE = 60;

const SECONDS_PER_CYCLE = 600;

// Electrobank.Explode: ΔT = charge / (massKg × specificHeatCapacity).
// 比热以 kDTU/(kg·K) 计，charge 的 J 数值直接作为 kDTU 使用；满电是 120000 kDTU。
// 不能按现实的 J → kJ 换算再除以 1000。详见 docs/electrobank-explosion-research.md。
export const ELECTROBANK_EXPLOSION_HEAT_KDTU_PER_EVENT = 120_000;
// 原子能覆盖 Explode，生成 20kg、3000K 核废料，不使用 charge 加热公式。
// 保留既有 Heat + Fallout 简化模型；其热账不随普通电源的单位修正放大。
export const ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT = 120;
export const ELECTROBANK_EXPLOSION_EVENTS_PER_CYCLE = 1;
export const ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT = 20;

export const ELECTROBANK_EXPLOSION_MATERIAL_IDS = [
  'DisposableElectrobank_RawMetal',
  'DisposableElectrobank_UraniumOre',
  'Electrobank',
  'SelfChargingElectrobank',
] as const;

export type ElectrobankExplosionMaterialId = typeof ELECTROBANK_EXPLOSION_MATERIAL_IDS[number];

export type ElectrobankExplosionOutputSpec = Readonly<{
  materialId: 'Heat' | 'GarbageElectrobank' | 'Fallout';
  rate: number;
}>;

export type ElectrobankExplosionProcessSpec = Readonly<{
  processId: string;
  entityId: ElectrobankExplosionMaterialId;
  name: string;
  inputMaterialId: ElectrobankExplosionMaterialId;
  eventsPerCycle: number;
  heatKDTUPerEvent: number;
  inputRateGs: number;
  outputs: readonly ElectrobankExplosionOutputSpec[];
  note: string;
}>;

export type ReusableElectrobankProcessSpec = {
  processId: string;
  entityId: 'ElectrobankCharger' | 'SmallElectrobankDischarger' | 'LargeElectrobankDischarger';
  name: string;
  inputMaterialId: typeof ELECTROBANK_MATERIAL_ID | typeof EMPTY_ELECTROBANK_MATERIAL_ID;
  outputMaterialId: typeof ELECTROBANK_MATERIAL_ID | typeof EMPTY_ELECTROBANK_MATERIAL_ID;
  itemsPerCycle: number;
  inputRateGs: number;
  outputRateGs: number;
  powerConsumedW: number;
  powerGeneratedW: number;
  heatKDTUPerS: number;
  note: string;
};

export type ElectrobankDischargerBatteryKind = 'reusable' | 'metal' | 'uranium' | 'atomic';
export type ElectrobankDischargerEntityId = 'SmallElectrobankDischarger' | 'LargeElectrobankDischarger';
export type ElectrobankProcessOutputSpec = Readonly<{
  materialId: 'EmptyElectrobank' | 'Heat' | 'Fallout';
  rate: number;
}>;

export type ElectrobankDischargerProcessSpec = Readonly<{
  processId: string;
  entityId: ElectrobankDischargerEntityId;
  name: string;
  batteryKind: ElectrobankDischargerBatteryKind;
  inputMaterialId: ElectrobankExplosionMaterialId;
  itemsPerCycle: number;
  inputRateGs: number;
  outputs: readonly ElectrobankProcessOutputSpec[];
  powerConsumedW: 0;
  /** 稳态求解功率；原子能大型放电器固定用 60W，不把初始缓冲伪装成持续供电。 */
  powerGeneratedW: number;
  nameplatePowerGeneratedW: number;
  heatKDTUPerS: number;
  radiationRadsPerCycle?: number;
  atomic?: Readonly<{
    lifetimeSeconds: number;
    lifetimeCycles: number;
    selfChargeW: number;
    initialChargeJ: number;
    burstPowerW: number;
    burstNetDrawW: number;
    burstDurationSeconds: number;
    lifetimeEnergyJ: number;
    lifetimeAveragePowerW: number;
    destroysDischargerAtExpiry: true;
  }>;
  note: string;
}>;

export type ElectrobankProcessSpec = ReusableElectrobankProcessSpec | ElectrobankDischargerProcessSpec;

export const electrobankItemRateGs = (materialId: string, itemsPerCycle: number): number => (
  physicalKgForCatalogAmount(materialId, itemsPerCycle) * 1000 / SECONDS_PER_CYCLE
);

export const electrobankExplosionHeatKDTUPerS = (
  eventsPerCycle: number,
  heatKDTUPerEvent = ELECTROBANK_EXPLOSION_HEAT_KDTU_PER_EVENT,
): number => (
  heatKDTUPerEvent * eventsPerCycle / SECONDS_PER_CYCLE
);

const explosionSpec = (
  entityId: ElectrobankExplosionMaterialId,
  outputs: readonly ElectrobankExplosionOutputSpec[],
  note: string,
): ElectrobankExplosionProcessSpec => Object.freeze({
  processId: `explode:${entityId}`,
  entityId,
  name: `${entityId === 'Electrobank' ? '复用移动电源' : entityId === 'SelfChargingElectrobank' ? '原子能移动电源' : entityId === 'DisposableElectrobank_UraniumOre' ? '铀矿移动电源' : '金属移动电源'} · 爆炸`,
  inputMaterialId: entityId,
  eventsPerCycle: ELECTROBANK_EXPLOSION_EVENTS_PER_CYCLE,
  heatKDTUPerEvent: entityId === 'SelfChargingElectrobank'
    ? ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT
    : ELECTROBANK_EXPLOSION_HEAT_KDTU_PER_EVENT,
  inputRateGs: electrobankItemRateGs(entityId, ELECTROBANK_EXPLOSION_EVENTS_PER_CYCLE),
  outputs: Object.freeze(outputs.map((output) => Object.freeze({ ...output }))),
  note,
});

const explosionHeatOutput = (
  heatKDTUPerEvent = ELECTROBANK_EXPLOSION_HEAT_KDTU_PER_EVENT,
): ElectrobankExplosionOutputSpec => Object.freeze({
  materialId: 'Heat',
  rate: electrobankExplosionHeatKDTUPerS(ELECTROBANK_EXPLOSION_EVENTS_PER_CYCLE, heatKDTUPerEvent),
});

/**
 * 画布采用可核算的简化爆炸事件：每个过程固定为 1 次/周期。
 * Heat 是唯一热账；原子能移动电源直接产出 Fallout，不再另设 3000K 产物以免重复计热。
 */
export const ELECTROBANK_EXPLOSION_PROCESS_SPECS: readonly ElectrobankExplosionProcessSpec[] = Object.freeze([
  explosionSpec(
    'DisposableElectrobank_RawMetal',
    [explosionHeatOutput()],
    '每个满电金属移动电源爆炸释放 120000kDTU 热量；按满电且未触及格子温度上限建模。',
  ),
  explosionSpec(
    'DisposableElectrobank_UraniumOre',
    [explosionHeatOutput()],
    '每个满电铀矿移动电源爆炸释放 120000kDTU 热量；按满电且未触及格子温度上限建模。',
  ),
  explosionSpec(
    'Electrobank',
    [
      explosionHeatOutput(),
      Object.freeze({
        materialId: 'GarbageElectrobank',
        rate: electrobankItemRateGs('GarbageElectrobank', ELECTROBANK_EXPLOSION_EVENTS_PER_CYCLE),
      }),
    ],
    '每个满电复用移动电源爆炸释放 120000kDTU 热量并留下 1 个移动电源废料；按满电且未触及格子温度上限建模。',
  ),
  explosionSpec(
    'SelfChargingElectrobank',
    [
      explosionHeatOutput(ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT),
      Object.freeze({
        materialId: 'Fallout',
        rate: ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT * 1000 * ELECTROBANK_EXPLOSION_EVENTS_PER_CYCLE / SECONDS_PER_CYCLE,
      }),
    ],
    '每个原子能移动电源爆炸，沿用简化模型计入 120kDTU 热量与 20kg 核尘埃（Fallout）；游戏实际生成 20kg、3000K 核废料，不适用普通移动电源的电量转热公式。',
  ),
]);

export const electrobankExplosionProcessSpec = (
  processId: string,
): ElectrobankExplosionProcessSpec | undefined => (
  ELECTROBANK_EXPLOSION_PROCESS_SPECS.find((spec) => spec.processId === processId)
);

const processSpec = (
  spec: Omit<ReusableElectrobankProcessSpec, 'inputRateGs' | 'outputRateGs'>,
): ReusableElectrobankProcessSpec => ({
  ...spec,
  inputRateGs: electrobankItemRateGs(spec.inputMaterialId, spec.itemsPerCycle),
  outputRateGs: electrobankItemRateGs(spec.outputMaterialId, spec.itemsPerCycle),
});

export const REUSABLE_ELECTROBANK_PROCESS_SPECS: readonly ReusableElectrobankProcessSpec[] = [
  processSpec({
    processId: 'b:ElectrobankCharger#0',
    entityId: 'ElectrobankCharger',
    name: '移动电源充电机',
    inputMaterialId: EMPTY_ELECTROBANK_MATERIAL_ID,
    outputMaterialId: ELECTROBANK_MATERIAL_ID,
    itemsPerCycle: ELECTROBANK_CHARGE_RATE_W * SECONDS_PER_CYCLE / ELECTROBANK_CAPACITY_J,
    powerConsumedW: ELECTROBANK_CHARGER_ACTIVE_POWER_W,
    powerGeneratedW: 0,
    heatKDTUPerS: 1,
    note: '满载耗电 480W，实际以 400W 充入 120kJ 复用移动电源；300 秒/个，即 2 个/周期。',
  }),
  processSpec({
    processId: 'b:SmallElectrobankDischarger#0',
    entityId: 'SmallElectrobankDischarger',
    name: '袖珍放电器',
    inputMaterialId: ELECTROBANK_MATERIAL_ID,
    outputMaterialId: EMPTY_ELECTROBANK_MATERIAL_ID,
    itemsPerCycle: 60 * SECONDS_PER_CYCLE / ELECTROBANK_CAPACITY_J,
    powerConsumedW: 0,
    powerGeneratedW: 60,
    heatKDTUPerS: 0.625,
    note: '满载发电 60W，消耗 0.3 个复用移动电源/周期；仅在电路存在用电需求时放电。',
  }),
  processSpec({
    processId: 'b:LargeElectrobankDischarger#0',
    entityId: 'LargeElectrobankDischarger',
    name: '大型放电器',
    inputMaterialId: ELECTROBANK_MATERIAL_ID,
    outputMaterialId: EMPTY_ELECTROBANK_MATERIAL_ID,
    itemsPerCycle: 480 * SECONDS_PER_CYCLE / ELECTROBANK_CAPACITY_J,
    powerConsumedW: 0,
    powerGeneratedW: 480,
    heatKDTUPerS: 1.25,
    note: '满载发电 480W，消耗 2.4 个复用移动电源/周期；仅在电路存在用电需求时放电。',
  }),
] as const;

const dischargerProfiles: readonly Readonly<{
  entityId: ElectrobankDischargerEntityId;
  name: string;
  wattageW: number;
  heatKDTUPerS: number;
  existingReusableProcessId: string;
}>[] = Object.freeze([
  Object.freeze({
    entityId: 'SmallElectrobankDischarger',
    name: '袖珍放电器',
    wattageW: 60,
    heatKDTUPerS: 0.625,
    existingReusableProcessId: 'b:SmallElectrobankDischarger#0',
  }),
  Object.freeze({
    entityId: 'LargeElectrobankDischarger',
    name: '大型放电器',
    wattageW: 480,
    heatKDTUPerS: 1.25,
    existingReusableProcessId: 'b:LargeElectrobankDischarger#0',
  }),
]);

const batteryProfiles: readonly Readonly<{
  kind: Exclude<ElectrobankDischargerBatteryKind, 'atomic'>;
  label: string;
  materialId: Exclude<ElectrobankExplosionMaterialId, 'SelfChargingElectrobank'>;
  outputMaterialId?: 'EmptyElectrobank';
  radiationRadsPerCycle?: number;
}>[] = Object.freeze([
  Object.freeze({ kind: 'reusable', label: '复用移动电源', materialId: 'Electrobank', outputMaterialId: 'EmptyElectrobank' }),
  Object.freeze({ kind: 'metal', label: '金属移动电源', materialId: 'DisposableElectrobank_RawMetal' }),
  Object.freeze({
    kind: 'uranium',
    label: '铀矿移动电源',
    materialId: 'DisposableElectrobank_UraniumOre',
    radiationRadsPerCycle: URANIUM_ELECTROBANK_RADIATION_RADS_PER_CYCLE,
  }),
]);

const regularDischargerSpec = (
  discharger: typeof dischargerProfiles[number],
  battery: typeof batteryProfiles[number],
): ElectrobankDischargerProcessSpec => {
  const itemsPerCycle = discharger.wattageW * SECONDS_PER_CYCLE / ELECTROBANK_CAPACITY_J;
  return Object.freeze({
    processId: battery.kind === 'reusable'
      ? discharger.existingReusableProcessId
      : `b:${discharger.entityId}#${battery.kind}`,
    entityId: discharger.entityId,
    name: `${discharger.name}（${battery.label}）`,
    batteryKind: battery.kind,
    inputMaterialId: battery.materialId,
    itemsPerCycle,
    inputRateGs: electrobankItemRateGs(battery.materialId, itemsPerCycle),
    outputs: Object.freeze(battery.outputMaterialId ? [Object.freeze({
      materialId: battery.outputMaterialId,
      rate: electrobankItemRateGs(battery.outputMaterialId, itemsPerCycle),
    })] : []),
    powerConsumedW: 0,
    powerGeneratedW: discharger.wattageW,
    nameplatePowerGeneratedW: discharger.wattageW,
    heatKDTUPerS: discharger.heatKDTUPerS,
    ...(battery.radiationRadsPerCycle ? { radiationRadsPerCycle: battery.radiationRadsPerCycle } : {}),
    note: `满载发电 ${discharger.wattageW}W，消耗 ${itemsPerCycle} 个${battery.label}/周期；${battery.outputMaterialId ? '放空后变为空的复用移动电源' : '放空后电池消失'}。仅在电路存在用电需求时放电。`,
  });
};

const atomicDischargerSpec = (
  discharger: typeof dischargerProfiles[number],
): ElectrobankDischargerProcessSpec => {
  const itemsPerCycle = 1 / ATOMIC_ELECTROBANK_LIFETIME_CYCLES;
  const burstNetDrawW = Math.max(0, discharger.wattageW - ATOMIC_ELECTROBANK_SELF_CHARGE_W);
  const burstDurationSeconds = burstNetDrawW > 0 ? ELECTROBANK_CAPACITY_J / burstNetDrawW : 0;
  const lifetimeEnergyJ = ELECTROBANK_CAPACITY_J
    + ATOMIC_ELECTROBANK_SELF_CHARGE_W * ATOMIC_ELECTROBANK_LIFETIME_SECONDS;
  return Object.freeze({
    processId: `b:${discharger.entityId}#atomic`,
    entityId: discharger.entityId,
    name: `${discharger.name}（原子能移动电源）`,
    batteryKind: 'atomic',
    inputMaterialId: 'SelfChargingElectrobank',
    itemsPerCycle,
    inputRateGs: electrobankItemRateGs('SelfChargingElectrobank', itemsPerCycle),
    outputs: Object.freeze([
      Object.freeze({
        materialId: 'Heat',
        rate: electrobankExplosionHeatKDTUPerS(itemsPerCycle, ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT),
      }),
      Object.freeze({
        materialId: 'Fallout',
        rate: ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT * 1000 * itemsPerCycle / SECONDS_PER_CYCLE,
      }),
    ]),
    powerConsumedW: 0,
    powerGeneratedW: ATOMIC_ELECTROBANK_SELF_CHARGE_W,
    nameplatePowerGeneratedW: discharger.wattageW,
    heatKDTUPerS: discharger.heatKDTUPerS,
    radiationRadsPerCycle: ATOMIC_ELECTROBANK_RADIATION_RADS_PER_CYCLE,
    atomic: Object.freeze({
      lifetimeSeconds: ATOMIC_ELECTROBANK_LIFETIME_SECONDS,
      lifetimeCycles: ATOMIC_ELECTROBANK_LIFETIME_CYCLES,
      selfChargeW: ATOMIC_ELECTROBANK_SELF_CHARGE_W,
      initialChargeJ: ELECTROBANK_CAPACITY_J,
      burstPowerW: discharger.wattageW,
      burstNetDrawW,
      burstDurationSeconds,
      lifetimeEnergyJ,
      lifetimeAveragePowerW: lifetimeEnergyJ / ATOMIC_ELECTROBANK_LIFETIME_SECONDS,
      destroysDischargerAtExpiry: true,
    }),
    note: discharger.wattageW > ATOMIC_ELECTROBANK_SELF_CHARGE_W
      ? `按新电池连续使用建模：初始可按 ${discharger.wattageW}W 输出约 ${Math.round(burstDurationSeconds * 100) / 100} 秒，随后稳定 ${ATOMIC_ELECTROBANK_SELF_CHARGE_W}W；稳态求解只采用 ${ATOMIC_ELECTROBANK_SELF_CHARGE_W}W。150 周期到期爆炸并摧毁放电器。`
      : `按新电池连续使用建模：自充 ${ATOMIC_ELECTROBANK_SELF_CHARGE_W}W 与输出相抵，可稳定运行 150 周期；到期爆炸并摧毁放电器。`,
  });
};

export const ELECTROBANK_DISCHARGER_PROCESS_SPECS: readonly ElectrobankDischargerProcessSpec[] = Object.freeze(
  dischargerProfiles.flatMap((discharger) => [
    ...batteryProfiles.map((battery) => regularDischargerSpec(discharger, battery)),
    atomicDischargerSpec(discharger),
  ]),
);

const chargerSpec = REUSABLE_ELECTROBANK_PROCESS_SPECS.find((spec) => spec.entityId === 'ElectrobankCharger');
if (!chargerSpec) throw new Error('Missing electrobank charger process spec');

export const ELECTROBANK_PROCESS_SPECS: readonly ElectrobankProcessSpec[] = Object.freeze([
  chargerSpec,
  ...ELECTROBANK_DISCHARGER_PROCESS_SPECS,
]);

export const electrobankProcessOutputs = (
  spec: ElectrobankProcessSpec,
): readonly Readonly<{ materialId: string; rate: number }>[] => (
  'outputs' in spec
    ? spec.outputs
    : Object.freeze([Object.freeze({ materialId: spec.outputMaterialId, rate: spec.outputRateGs })])
);

export const electrobankProcessSpec = (processId: string): ElectrobankProcessSpec | undefined => (
  ELECTROBANK_PROCESS_SPECS.find((spec) => spec.processId === processId)
);

export const reusableElectrobankProcessSpec = (
  entityId: ReusableElectrobankProcessSpec['entityId'],
): ReusableElectrobankProcessSpec | undefined => (
  REUSABLE_ELECTROBANK_PROCESS_SPECS.find((spec) => spec.entityId === entityId)
);
