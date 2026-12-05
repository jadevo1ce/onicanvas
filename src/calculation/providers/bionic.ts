import { nameOf } from '../../data/database';
import { SPACE_RACER_TURBO, u60RecreationByProcessId } from '../../data/u60Recreation';
import { POWER_STATION_TOOLS_MATERIAL_ID } from '../../data/generatorTuneModel';
import { physicalKgForCatalogAmount } from '../../data/itemUnitModel';
import {
  MINION_GARNISH_DEFINITIONS,
  minionGarnishStats,
  normalizeMinionGarnishConfig,
} from '../../data/minionGarnishModel';
import {
  MINION_MEDICINES,
  minionMedicineUseSetting,
  minionServicesFromBionic,
} from '../../data/minionServicesModel';
import {
  BIONIC_BATTERIES,
  BIONIC_LUBRICANTS,
  BIONIC_MICROCHIP_PRODUCTION_SECONDS,
  BIONIC_POWER_SETTINGS,
  BIONIC_STICK_PER_CYCLE,
  DEFAULT_BIONIC_CONFIG,
  DUPLICANT_FACILITIES,
  MINION_FACILITY_KINDS,
  bionicPorts,
  bionicPowerMult,
  duplicantFacilityUseMaterialIdForKind,
  duplicantFacilityUseSettingForKind,
  normalizeBionicMicrochipBedtimeSeconds,
  SPACE_RACER_TURBO_FACILITY,
  spaceRacerTurboCompletedUses,
  type ProcPort,
} from '../../data/processes';
import { MOSQUITO_BITE_ID, facilityUseMaterialId } from '../../data/virtualResources';
import {
  add,
  derived,
  divide,
  fact,
  input,
  multiply,
  nearest,
  quantity,
  quantitiesNear,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import type { BionicConfig, DuplicantAdjustableFacilityKind } from '../../types';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationProvider,
  type ExplainedPort,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderCapability,
  type ProviderScenario,
} from '../runtime';
import {
  playerFlowUnitId,
  projectPlayerFlowValue,
  solverFlowUnitId,
} from './playerFlow';

export const BIONIC_CALCULATION_PROVIDER_ID = 'bionic';
export const BIONIC_CALCULATION_PROVIDER_VERSION = 8;
export const BIONIC_PROVIDER_PROCESS_ID = 'd:bionic';
export const BIONIC_PROVIDER_ENTITY_ID = 'MinionBionic';

export type BionicCalculationProviderConfig = Readonly<{
  processId: typeof BIONIC_PROVIDER_PROCESS_ID;
  bionic: Readonly<BionicConfig>;
}>;

const SOURCE_GAME = 'bionic.source.game-data';
const SOURCE_SETTING = 'bionic.source.current-setting';
const SOURCE_POWER_RULE = 'bionic.source.power-rule';
const SOURCE_LUBRICATION_RULE = 'bionic.source.lubrication-rule';
const SOURCE_MICROCHIP_RULE = 'bionic.source.microchip-rule';
const SOURCE_MEDICINE_RULE = 'bionic.source.medicine-frequency-rule';
const SOURCE_FACILITY_RULE = 'bionic.source.facility-frequency-rule';
const SOURCE_TURBO_RULE = 'bionic.source.space-racer-turbo';
const SOURCE_BITE_RULE = 'bionic.source.mosquito-bite-rule';
const SOURCE_GARNISH_RULE = 'bionic.source.garnish-rule';
const SECONDS_PER_CYCLE = 600;
const KG_TO_G = 1000;

type BionicBattery = BionicConfig['battery'];
type BionicLubricant = BionicConfig['lubricant'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function processIdFromConfig(raw: Record<string, unknown>): string {
  if (typeof raw.processId === 'string') return raw.processId;
  const process = isRecord(raw.process) ? raw.process : undefined;
  const identity = process && isRecord(process.identity) ? process.identity : undefined;
  return identity && typeof identity.processId === 'string'
    ? identity.processId
    : BIONIC_PROVIDER_PROCESS_ID;
}

function rawBionicConfig(raw: Record<string, unknown>): Record<string, unknown> {
  if (isRecord(raw.bionic)) return raw.bionic;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.bionic)) return raw.nodeData.bionic;
  return raw;
}

function isBattery(value: unknown): value is BionicBattery {
  return typeof value === 'string' && BIONIC_BATTERIES.some((battery) => battery.id === value);
}

function isLubricant(value: unknown): value is BionicLubricant {
  return typeof value === 'string' && BIONIC_LUBRICANTS.some((lubricant) => lubricant.id === value);
}

function isPowerSetting(value: unknown): value is string {
  return typeof value === 'string' && BIONIC_POWER_SETTINGS.some((setting) => setting.id === value);
}

function normalizeBionicConfig(raw: unknown): Readonly<BionicConfig> {
  const requested = isRecord(raw) ? raw : {};
  return Object.freeze({
    battery: isBattery(requested.battery) ? requested.battery : DEFAULT_BIONIC_CONFIG.battery,
    lubricated: typeof requested.lubricated === 'boolean'
      ? requested.lubricated
      : DEFAULT_BIONIC_CONFIG.lubricated,
    lubricant: isLubricant(requested.lubricant) ? requested.lubricant : DEFAULT_BIONIC_CONFIG.lubricant,
    power: isPowerSetting(requested.power) ? requested.power : DEFAULT_BIONIC_CONFIG.power,
    microchipBedtimeSeconds: normalizeBionicMicrochipBedtimeSeconds(
      typeof requested.microchipBedtimeSeconds === 'number'
        ? requested.microchipBedtimeSeconds
        : DEFAULT_BIONIC_CONFIG.microchipBedtimeSeconds,
    ),
    garnish: normalizeMinionGarnishConfig(
      isRecord(requested.garnish) ? requested.garnish : DEFAULT_BIONIC_CONFIG.garnish,
    ),
    services: minionServicesFromBionic({
      services: isRecord(requested.services) ? requested.services : undefined,
    }),
  });
}

export function normalizeBionicProviderConfig(raw: unknown): BionicCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Bionic Provider requires an object config');
  const processId = processIdFromConfig(raw);
  if (processId !== BIONIC_PROVIDER_PROCESS_ID) {
    throw new Error(`Bionic Provider cannot resolve catalog process: ${processId}`);
  }
  return Object.freeze({
    processId: BIONIC_PROVIDER_PROCESS_ID,
    bionic: normalizeBionicConfig(rawBionicConfig(raw)),
  });
}

function registerSemantics(session: CalculationSession): void {
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前仿生人设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_POWER_RULE, label: '仿生人耗电难度规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_LUBRICATION_RULE, label: '仿生人润滑与粘渣油规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_MICROCHIP_RULE, label: '仿生人碎片整理产出规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_MEDICINE_RULE, label: '人物服药频率规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_FACILITY_RULE, label: '人物设施使用频率规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_TURBO_RULE, label: '完成涡轮太空过山车后呕吐', kind: 'game-data' });
  session.registerSource({ id: SOURCE_BITE_RULE, label: '蚋虱叮咬行为事件规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_GARNISH_RULE, label: '仿生人餐桌换电佐料规则', kind: 'model-rule' });
}

type FormulaWorkspace = Readonly<{
  bind: (id: string, label: string, unitId: string, value: number, sourceId: string) => string;
  formula: (
    id: string,
    label: string,
    unitId: string,
    expression: Expression,
    ruleSourceId: string,
    digits?: number,
  ) => CalculatedQuantity;
  bindCalculated: (calculated: CalculatedQuantity, sourceId: string) => void;
}>;

function formulaWorkspace(session: CalculationSession): FormulaWorkspace {
  const values: Record<string, CalculationBinding> = {};
  const bind = (id: string, label: string, unitId: string, value: number, sourceId: string): string => {
    session.registerMetric({
      id,
      label,
      unitId,
      kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact',
    });
    values[id] = fact(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    return id;
  };
  const formula = (
    id: string,
    label: string,
    unitId: string,
    expression: Expression,
    ruleSourceId: string,
    digits?: number,
  ): CalculatedQuantity => {
    session.registerMetric({ id, label, unitId, kind: 'result' });
    session.formulas.register({
      id: `formula.${id}`,
      metricId: id,
      expression,
      outputUnitId: unitId,
      ...(digits == null ? {} : { displayRounding: nearest(digits, `显示保留 ${digits} 位小数`) }),
      ruleSourceId,
    });
    const trace = session.engine.evaluateFormula(`formula.${id}`, { values });
    const calculated = session.fromTrace(trace);
    values[id] = derived(trace);
    return calculated;
  };
  const bindCalculated = (calculated: CalculatedQuantity, sourceId: string): void => {
    values[calculated.key] = fact(calculated.key, calculated.exact, sourceId);
  };
  return Object.freeze({ bind, formula, bindCalculated });
}

function itemPerCycleRateGs(materialId: string, itemCount = 1): number {
  return physicalKgForCatalogAmount(materialId, itemCount) * KG_TO_G / SECONDS_PER_CYCLE;
}

function assertPortParity(
  port: ProcPort,
  solverCoefficient: CalculatedQuantity,
  session: CalculationSession,
): void {
  const expected = quantity(port.rate, session.semantics.units.get(solverFlowUnitId(port.materialId)));
  if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
    throw new Error(`Bionic Provider no longer matches bionicPorts for ${port.materialId}`);
  }
}

function directPortCoefficient(
  session: CalculationSession,
  metricId: string,
  label: string,
  port: ProcPort,
): CalculatedQuantity {
  const unitId = solverFlowUnitId(port.materialId);
  session.registerMetric({ id: metricId, label, unitId, kind: 'fact' });
  return session.direct(
    metricId,
    quantity(port.rate, session.semantics.units.get(unitId)),
    SOURCE_GAME,
  );
}

type BionicFacilityDemand = Readonly<{
  kind: DuplicantAdjustableFacilityKind;
  materialId: string;
  mode: 'calculated' | 'manual';
  usesPerCycle: number;
}>;

const BIONIC_FACILITY_KINDS = MINION_FACILITY_KINDS.filter(
  (kind): kind is DuplicantAdjustableFacilityKind => kind !== 'waste',
);

function bionicFacilityDemands(config: BionicConfig): readonly BionicFacilityDemand[] {
  const services = minionServicesFromBionic(config);
  return Object.freeze(BIONIC_FACILITY_KINDS.flatMap((kind) => {
    const materialId = duplicantFacilityUseMaterialIdForKind(kind, services);
    if (!materialId) return [];
    const use = duplicantFacilityUseSettingForKind(kind, services, 'bionic');
    if (use.usesPerCycle <= 0) return [];
    return [Object.freeze({
      kind,
      materialId,
      mode: use.mode,
      usesPerCycle: use.usesPerCycle,
    })];
  }));
}

function bionicConfigWithFacility(
  base: Readonly<BionicConfig>,
  facility: (typeof DUPLICANT_FACILITIES)[number],
): BionicConfig {
  const current = minionServicesFromBionic(base);
  const services = {
    ...current,
    facilityUses: { ...current.facilityUses },
  };
  if (facility.kind === 'wash') {
    services.washMode = facility.mode as typeof services.washMode;
  } else if (facility.kind === 'waterCooler') {
    services.waterCoolerMode = facility.mode as typeof services.waterCoolerMode;
  } else if (facility.kind === 'drink') {
    services.drinkMode = facility.mode as typeof services.drinkMode;
  } else if (facility.kind === 'sauna') {
    services.saunaMode = facility.mode as typeof services.saunaMode;
  } else if (facility.kind === 'spaceRacer' || facility.kind === 'spaceRacerTurbo') {
    services.u60Recreation = { ...services.u60Recreation, [facility.kind]: true };
  }
  return { ...base, services };
}

function bionicConfigWithBites(base: Readonly<BionicConfig>): BionicConfig {
  const services = minionServicesFromBionic(base);
  return {
    ...base,
    services: {
      ...services,
      receiveBites: true,
      facilityUses: { ...services.facilityUses },
      medicines: { ...services.medicines },
    },
  };
}

const BIONIC_FACILITY_DEFINITIONS = [...DUPLICANT_FACILITIES.filter((facility) => (
  facilityUseMaterialId(facility.processId) != null
  && facility.kind !== 'waste'
  && facility.kind !== 'shower'
  && facility.kind !== 'hotTub'
  && (facility.kind === 'spaceRacer' || !u60RecreationByProcessId(facility.processId))
)), SPACE_RACER_TURBO_FACILITY];

function evaluateBionicProvider(
  context: ProcessCalculationContext<BionicCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (context.config.processId !== BIONIC_PROVIDER_PROCESS_ID
    || context.identity.processId !== BIONIC_PROVIDER_PROCESS_ID
    || context.identity.entityId !== BIONIC_PROVIDER_ENTITY_ID) {
    throw new Error('Bionic Provider identity does not match the selected duplicant');
  }
  const config = context.config.bionic;
  const authoritative = bionicPorts(config as BionicConfig);
  const session = new CalculationSession(BIONIC_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const workspace = formulaWorkspace(session);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: BIONIC_CALCULATION_PROVIDER_ID,
    providerVersion: BIONIC_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: BIONIC_CALCULATION_PROVIDER_ID,
      providerVersion: BIONIC_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });

  const explainedPorts: ExplainedPort[] = [];
  const addPort = (args: Readonly<{
    port: ProcPort;
    direction: 'input' | 'output';
    roleKey: string;
    solverCoefficient: CalculatedQuantity;
  }>) => {
    assertPortParity(args.port, args.solverCoefficient, session);
    builder.metric(args.solverCoefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `bionic.port.${args.direction}.${args.roleKey}.player`,
      label: `${nameOf(args.port.materialId)}${args.direction === 'input' ? '每人每周期消耗量' : '每人每周期产出量'}`,
      materialId: args.port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient: args.solverCoefficient,
    });
    builder.metric(playerValue);
    const explained = createExplainedPort({
      portKey: `bionic/${args.direction}/${args.roleKey}`,
      direction: args.direction,
      materialId: args.port.materialId,
      ...(args.port.itemMaterial ? { itemMaterial: args.port.itemMaterial } : {}),
      role: 'material',
      playerValue,
      solverCoefficient: args.solverCoefficient,
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(args.port.materialId, context.identity.unitLabel),
      },
      session,
    });
    builder.visiblePort(explained);
    explainedPorts.push(explained);
    return explained;
  };

  const oxygenPort = authoritative.inputs[0];
  if (!oxygenPort || oxygenPort.materialId !== 'Oxygen') {
    throw new Error('Bionic authoritative oxygen port is missing');
  }
  addPort({
    port: oxygenPort,
    direction: 'input',
    roleKey: 'oxygen',
    solverCoefficient: directPortCoefficient(
      session,
      'bionic.port.input.oxygen.solver',
      '仿生人基础耗氧速率',
      oxygenPort,
    ),
  });

  const powerMultiplier = workspace.bind(
    'bionic.power.multiplier',
    '当前耗电难度倍率',
    'scalar',
    bionicPowerMult(config.power),
    SOURCE_SETTING,
  );
  const garnish = minionGarnishStats({
    config: config.garnish,
    model: 'bionic',
  });
  if (garnish.definition && garnish.rateGs > 0) {
    const garnishPort = authoritative.inputs.find((port) => port.materialId === garnish.definition!.materialId);
    if (!garnishPort) throw new Error(`Bionic authoritative garnish port is missing: ${garnish.definition.materialId}`);
    const oneUseRate = workspace.bind(
      `bionic.garnish.${garnish.definition.kind}.one-use-rate`,
      `单次餐桌换电事件消耗 ${garnish.definition.massPerUseG}g ${garnish.definition.label}的周期质量流`,
      'g/second/process',
      garnish.definition.massPerUseG / SECONDS_PER_CYCLE,
      SOURCE_GAME,
    );
    const usesPerCycle = workspace.bind(
      `bionic.garnish.${garnish.definition.kind}.uses-per-cycle`,
      garnish.config.frequencyMode === 'manual'
        ? '手动每周期餐桌换电事件数'
        : '三周期日程的平均餐桌换电事件数',
      'scalar',
      garnish.usesPerCycle,
      garnish.config.frequencyMode === 'manual' ? SOURCE_SETTING : SOURCE_GARNISH_RULE,
    );
    addPort({
      port: garnishPort,
      direction: 'input',
      roleKey: `garnish-${garnish.definition.kind}`,
      solverCoefficient: workspace.formula(
        `bionic.port.input.garnish.${garnish.definition.kind}.solver`,
        `${garnish.definition.label}当前消耗速率`,
        'g/second/process',
        multiply(input(oneUseRate), input(usesPerCycle)),
        SOURCE_GARNISH_RULE,
        9,
      ),
    });
  }

  const battery = BIONIC_BATTERIES.find((candidate) => candidate.id === config.battery)
    ?? BIONIC_BATTERIES[0];
  const batteryPort = authoritative.inputs.find((port) => port.materialId === battery.mat);
  if (!batteryPort) throw new Error(`Bionic authoritative battery port is missing: ${battery.mat}`);
  const batteryBaseRate = workspace.bind(
    'bionic.battery.one-per-cycle-rate',
    `每周期一块${nameOf(battery.mat)}的物理质量流`,
    'g/second/process',
    itemPerCycleRateGs(battery.mat),
    SOURCE_GAME,
  );
  const batteryCoefficient = workspace.formula(
    'bionic.port.input.battery.solver',
    `${nameOf(battery.mat)}当前消耗速率`,
    'g/second/process',
    multiply(input(batteryBaseRate), input(powerMultiplier)),
    SOURCE_POWER_RULE,
    6,
  );
  addPort({
    port: batteryPort,
    direction: 'input',
    roleKey: 'battery',
    solverCoefficient: batteryCoefficient,
  });

  if (battery.empty) {
    const emptyPort = authoritative.outputs.find((port) => port.materialId === battery.empty);
    if (!emptyPort) throw new Error(`Bionic authoritative empty battery port is missing: ${battery.empty}`);
    const emptyBaseRate = workspace.bind(
      'bionic.battery.empty-one-per-cycle-rate',
      `每周期一块${nameOf(battery.empty)}的物理质量流`,
      'g/second/process',
      itemPerCycleRateGs(battery.empty),
      SOURCE_GAME,
    );
    addPort({
      port: emptyPort,
      direction: 'output',
      roleKey: 'empty-battery',
      solverCoefficient: workspace.formula(
        'bionic.port.output.empty-battery.solver',
        `${nameOf(battery.empty)}当前产出速率`,
        'g/second/process',
        multiply(input(emptyBaseRate), input(powerMultiplier)),
        SOURCE_POWER_RULE,
        6,
      ),
    });
  }

  const services = minionServicesFromBionic(config);
  const turboVisits = spaceRacerTurboCompletedUses(services, 'bionic');
  let gunkExpression: Expression | undefined;
  if (config.lubricated) {
    const lubricant = BIONIC_LUBRICANTS.find((candidate) => candidate.id === config.lubricant)
      ?? BIONIC_LUBRICANTS[0];
    const lubricantPort = authoritative.inputs.find((port) => port.materialId === lubricant.id);
    if (!lubricantPort) throw new Error('Bionic authoritative lubrication port is missing');

    let lubricantCoefficient: CalculatedQuantity;
    if (lubricant.count) {
      const oneStickRate = workspace.bind(
        'bionic.lubricant.one-stick-per-cycle-rate',
        `每周期一根${nameOf(lubricant.id)}的物理质量流`,
        'g/second/process',
        itemPerCycleRateGs(lubricant.id),
        SOURCE_GAME,
      );
      const stickUsage = workspace.bind(
        'bionic.lubricant.sticks-per-cycle',
        '每周期使用的齿轮膏份数',
        'scalar',
        BIONIC_STICK_PER_CYCLE,
        SOURCE_GAME,
      );
      lubricantCoefficient = workspace.formula(
        'bionic.port.input.lubricant.solver',
        `${nameOf(lubricant.id)}当前消耗速率`,
        'g/second/process',
        multiply(input(oneStickRate), input(stickUsage)),
        SOURCE_LUBRICATION_RULE,
        6,
      );
    } else {
      lubricantCoefficient = directPortCoefficient(
        session,
        'bionic.port.input.lubricant.solver',
        `${nameOf(lubricant.id)}固定润滑消耗速率`,
        lubricantPort,
      );
      workspace.bindCalculated(lubricantCoefficient, SOURCE_GAME);
    }
    addPort({
      port: lubricantPort,
      direction: 'input',
      roleKey: 'lubricant',
      solverCoefficient: lubricantCoefficient,
    });
    const gunkMassRatio = workspace.bind(
      'bionic.lubricant.gunk-mass-ratio',
      '润滑剂转为粘渣油的质量比',
      'scalar',
      1,
      SOURCE_GAME,
    );
    gunkExpression = multiply(input(lubricantCoefficient.key), input(gunkMassRatio));
  }
  if (turboVisits > 0) {
    const oneVisit = workspace.bind('bionic.turbo.vomit-rate', '每周期完成一次涡轮骑行的呕吐速率',
      'g/second/process', SPACE_RACER_TURBO.vomitKg * KG_TO_G / SECONDS_PER_CYCLE, SOURCE_GAME);
    const visits = workspace.bind('bionic.turbo.visits', '每人每周期完成的涡轮骑行次数',
      'scalar', turboVisits, SOURCE_SETTING);
    const vomitExpression = multiply(input(oneVisit), input(visits));
    gunkExpression = gunkExpression ? add(gunkExpression, vomitExpression) : vomitExpression;
  }
  const gunkPort = authoritative.outputs.find((port) => port.materialId === SPACE_RACER_TURBO.vomitMaterial.bionic);
  if (gunkPort && gunkExpression) {
    addPort({
      port: gunkPort,
      direction: 'output',
      roleKey: 'liquid-gunk',
      solverCoefficient: workspace.formula(
        'bionic.port.output.liquid-gunk.solver',
        '粘渣油当前产出速率',
        'g/second/process',
        gunkExpression,
        turboVisits > 0 ? SOURCE_TURBO_RULE : SOURCE_LUBRICATION_RULE,
        6,
      ),
    });
  }

  const microchipPort = authoritative.outputs.find((port) => port.materialId === POWER_STATION_TOOLS_MATERIAL_ID);
  if (microchipPort) {
    const bedtime = workspace.bind(
      'bionic.microchip.bedtime-seconds',
      '每周期实际碎片整理时间',
      'second',
      normalizeBionicMicrochipBedtimeSeconds(config.microchipBedtimeSeconds),
      SOURCE_SETTING,
    );
    const productionSeconds = workspace.bind(
      'bionic.microchip.seconds-per-item',
      '产出一枚微芯片所需整理时间',
      'second',
      BIONIC_MICROCHIP_PRODUCTION_SECONDS,
      SOURCE_GAME,
    );
    const itemsPerCycle = workspace.formula(
      'bionic.microchip.items-per-cycle',
      '当前每周期自产微芯片数量',
      'scalar',
      divide(input(bedtime), input(productionSeconds)),
      SOURCE_MICROCHIP_RULE,
      4,
    );
    const oneItemRate = workspace.bind(
      'bionic.microchip.one-per-cycle-rate',
      '每周期一枚微芯片的物理质量流',
      'g/second/process',
      itemPerCycleRateGs(POWER_STATION_TOOLS_MATERIAL_ID),
      SOURCE_GAME,
    );
    addPort({
      port: microchipPort,
      direction: 'output',
      roleKey: 'microchip',
      solverCoefficient: workspace.formula(
        'bionic.port.output.microchip.solver',
        '微芯片当前产出速率',
        'g/second/process',
        multiply(input(oneItemRate), input(itemsPerCycle.key)),
        SOURCE_MICROCHIP_RULE,
        6,
      ),
    });
  }

  for (const demand of bionicFacilityDemands(config as BionicConfig)) {
    const facilityPort = authoritative.outputs.find((port) => port.materialId === demand.materialId);
    if (!facilityPort) throw new Error(`Bionic authoritative facility-use port is missing: ${demand.materialId}`);
    const unitId = solverFlowUnitId(demand.materialId);
    const oneUseRate = workspace.bind(
      `bionic.facility.${demand.kind}.${demand.materialId}.one-use-per-cycle-rate`,
      `每周期一次${nameOf(demand.materialId)}的计数流`,
      unitId,
      KG_TO_G / SECONDS_PER_CYCLE,
      SOURCE_FACILITY_RULE,
    );
    const usesPerCycle = workspace.bind(
      `bionic.facility.${demand.kind}.${demand.materialId}.uses-per-cycle`,
      '当前每周期设施使用次数',
      'scalar',
      demand.usesPerCycle,
      demand.mode === 'manual' ? SOURCE_SETTING : SOURCE_FACILITY_RULE,
    );
    addPort({
      port: facilityPort,
      direction: 'output',
      roleKey: `facility-${demand.materialId}`,
      solverCoefficient: workspace.formula(
        `bionic.port.output.facility.${demand.materialId}.solver`,
        `${nameOf(demand.materialId)}长期事件产出速率`,
        unitId,
        multiply(input(oneUseRate), input(usesPerCycle)),
        SOURCE_FACILITY_RULE,
        6,
      ),
    });
  }
  if (services.receiveBites === true) {
    const bitePort = authoritative.inputs.find((port) => port.materialId === MOSQUITO_BITE_ID);
    if (!bitePort) throw new Error('Bionic authoritative mosquito-bite port is missing');
    const unitId = solverFlowUnitId(MOSQUITO_BITE_ID);
    const oneBiteRate = workspace.bind(
      'bionic.mosquito-bite.one-event-per-cycle-rate',
      '每人每周期一次蚋虱叮咬的计数流',
      unitId,
      KG_TO_G / SECONDS_PER_CYCLE,
      SOURCE_BITE_RULE,
    );
    const enabled = workspace.bind(
      'bionic.mosquito-bite.enabled',
      '当前是否计入被蚋虱叮咬',
      'scalar',
      1,
      SOURCE_SETTING,
    );
    addPort({
      port: bitePort,
      direction: 'input',
      roleKey: 'mosquito-bite',
      solverCoefficient: workspace.formula(
        'bionic.port.input.mosquito-bite.solver',
        '蚋虱叮咬长期需求速率',
        unitId,
        multiply(input(oneBiteRate), input(enabled)),
        SOURCE_BITE_RULE,
        6,
      ),
    });
  }
  for (const medicine of MINION_MEDICINES) {
    const use = minionMedicineUseSetting(medicine.id, services);
    if (!use.enabled || use.usesPerCycle <= 0) continue;
    const medicinePort = authoritative.inputs.find((port) => port.materialId === medicine.id);
    if (!medicinePort) throw new Error(`Bionic authoritative medicine port is missing: ${medicine.id}`);
    const oneItemRate = workspace.bind(
      `bionic.medicine.${medicine.id}.one-item-per-cycle-rate`,
      `每周期一份${nameOf(medicine.id)}的物理质量流`,
      'g/second/process',
      itemPerCycleRateGs(medicine.id),
      SOURCE_GAME,
    );
    const usesPerCycle = workspace.bind(
      `bionic.medicine.${medicine.id}.uses-per-cycle`,
      '当前每周期服用次数',
      'scalar',
      use.usesPerCycle,
      use.mode === 'manual' ? SOURCE_SETTING : SOURCE_MEDICINE_RULE,
    );
    addPort({
      port: medicinePort,
      direction: 'input',
      roleKey: `medicine-${medicine.id}`,
      solverCoefficient: workspace.formula(
        `bionic.port.input.medicine.${medicine.id}.solver`,
        `${nameOf(medicine.id)}长期消耗速率`,
        'g/second/process',
        multiply(input(oneItemRate), input(usesPerCycle)),
        SOURCE_MEDICINE_RULE,
        6,
      ),
    });
  }

  const expectedPortCount = authoritative.inputs.length + authoritative.outputs.length;
  if (explainedPorts.length !== expectedPortCount) {
    throw new Error(`Bionic Provider omitted authoritative ports: ${explainedPorts.length}/${expectedPortCount}`);
  }
  builder.recipe('bionic-current-config', context.identity.entityName, explainedPorts);
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  bionic: Partial<BionicConfig>,
): ProviderScenario<BionicCalculationProviderConfig> {
  return Object.freeze({
    scenarioId,
    label,
    config: Object.freeze({
      processId: BIONIC_PROVIDER_PROCESS_ID,
      bionic: normalizeBionicConfig({ ...DEFAULT_BIONIC_CONFIG, ...bionic }),
    }),
  });
}

function scenarioKey(config: BionicCalculationProviderConfig): string {
  const bionic = config.bionic;
  return [
    bionic.battery,
    bionic.lubricated ? 'lubricated' : 'dry',
    bionic.lubricant,
    bionic.power,
    bionic.microchipBedtimeSeconds,
    JSON.stringify(bionic.garnish ?? {}),
    JSON.stringify(bionic.services?.medicines ?? {}),
    JSON.stringify({
      wash: bionic.services?.washMode ?? 'none',
      waterCooler: bionic.services?.waterCoolerMode ?? 'none',
      drink: bionic.services?.drinkMode ?? 'none',
      sauna: bionic.services?.saunaMode ?? 'none',
      u60Recreation: bionic.services?.u60Recreation ?? {},
      facilityUses: bionic.services?.facilityUses ?? {},
      receiveBites: bionic.services?.receiveBites === true,
    }),
  ].join('|');
}

function providerScenarios(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<BionicCalculationProviderConfig>[] {
  if (identity.processId !== BIONIC_PROVIDER_PROCESS_ID || identity.entityId !== BIONIC_PROVIDER_ENTITY_ID) {
    return Object.freeze([]);
  }
  let current = normalizeBionicConfig(DEFAULT_BIONIC_CONFIG);
  if (baseConfig != null) {
    try {
      current = normalizeBionicProviderConfig(baseConfig).bionic;
    } catch {
      current = normalizeBionicConfig(DEFAULT_BIONIC_CONFIG);
    }
  }
  const candidates: ProviderScenario<BionicCalculationProviderConfig>[] = [
    scenario('current', '当前仿生人设置', current),
    scenario('default', '默认配置', DEFAULT_BIONIC_CONFIG),
    ...BIONIC_BATTERIES.map((battery) => scenario(
      `battery-${battery.id}`,
      `${battery.label}电池`,
      { ...DEFAULT_BIONIC_CONFIG, battery: battery.id },
    )),
    ...BIONIC_LUBRICANTS.map((lubricant) => scenario(
      `lubricant-${lubricant.id}`,
      `${lubricant.label}润滑`,
      { ...DEFAULT_BIONIC_CONFIG, lubricated: true, lubricant: lubricant.id },
    )),
    scenario('without-lubrication', '关闭润滑', { ...DEFAULT_BIONIC_CONFIG, lubricated: false }),
    ...BIONIC_POWER_SETTINGS.map((setting) => scenario(
      `power-${setting.id}`,
      `${setting.label}耗电难度`,
      { ...DEFAULT_BIONIC_CONFIG, power: setting.id },
    )),
    ...MINION_GARNISH_DEFINITIONS.map((definition) => scenario(
      `garnish-${definition.kind}`,
      `餐桌佐料 · ${definition.label}`,
      {
        ...DEFAULT_BIONIC_CONFIG,
        garnish: { kind: definition.kind, frequencyMode: 'calculated' },
      },
    )),
    scenario('microchip-one', '碎片整理 150 秒', {
      ...DEFAULT_BIONIC_CONFIG,
      microchipBedtimeSeconds: BIONIC_MICROCHIP_PRODUCTION_SECONDS,
    }),
    scenario('microchip-partial', '碎片整理 375 秒', {
      ...DEFAULT_BIONIC_CONFIG,
      microchipBedtimeSeconds: 375,
    }),
    scenario('microchip-full-cycle', '整周期碎片整理', {
      ...DEFAULT_BIONIC_CONFIG,
      microchipBedtimeSeconds: 600,
    }),
    ...MINION_MEDICINES.map((medicine) => scenario(
      `medicine-${medicine.id}`,
      `${medicine.label} · ${medicine.policy === 'event' ? '手动 0.2 次/周期' : '按效果持续时间'}`,
      {
        ...DEFAULT_BIONIC_CONFIG,
        services: {
          ...minionServicesFromBionic(DEFAULT_BIONIC_CONFIG),
          medicines: {
            [medicine.id]: {
              enabled: true,
              mode: medicine.policy === 'event' ? 'manual' : 'calculated',
              usesPerCycle: medicine.policy === 'event' ? 0.2 : undefined,
            },
          },
        },
      },
    )),
    ...BIONIC_FACILITY_DEFINITIONS.map((facility) => scenario(
      `facility-${facilityUseMaterialId(facility.processId, facility.kind === 'spaceRacerTurbo')}`,
      `使用${facility.label}`,
      bionicConfigWithFacility(DEFAULT_BIONIC_CONFIG, facility),
    )),
    scenario(
      'mosquito-bite',
      '被蚋虱叮咬',
      bionicConfigWithBites(DEFAULT_BIONIC_CONFIG),
    ),
  ];
  const seen = new Set<string>();
  return Object.freeze(candidates.filter((candidate) => {
    const key = scenarioKey(candidate.config);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }));
}

export const bionicCalculationProvider: CalculationProvider<BionicCalculationProviderConfig> = Object.freeze({
  id: BIONIC_CALCULATION_PROVIDER_ID,
  version: BIONIC_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '仿生人物质账本',
    owner: 'calculation-provider/bionic',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeBionicProviderConfig,
  evaluate: evaluateBionicProvider,
  capabilities(identity: ProcessIdentity) {
    if (identity.processId !== BIONIC_PROVIDER_PROCESS_ID || identity.entityId !== BIONIC_PROVIDER_ENTITY_ID) {
      return Object.freeze([]);
    }
    const capabilities: ProviderCapability<BionicCalculationProviderConfig>[] = [];
    for (const battery of BIONIC_BATTERIES) {
      if (battery.id === DEFAULT_BIONIC_CONFIG.battery) continue;
      capabilities.push(Object.freeze({
        capabilityId: `battery:${battery.id}`,
        label: `${battery.label}电池`,
        visibility: 'recommended',
        config: scenario(
          `capability-battery-${battery.id}`,
          `${battery.label}电池`,
          { ...DEFAULT_BIONIC_CONFIG, battery: battery.id },
        ).config,
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: battery.mat }),
        ]),
      }));
    }
    for (const lubricant of BIONIC_LUBRICANTS) {
      if (lubricant.id === DEFAULT_BIONIC_CONFIG.lubricant) continue;
      capabilities.push(Object.freeze({
        capabilityId: `lubricant:${lubricant.id}`,
        label: `${lubricant.label}润滑`,
        visibility: 'recommended',
        config: scenario(
          `capability-lubricant-${lubricant.id}`,
          `${lubricant.label}润滑`,
          { ...DEFAULT_BIONIC_CONFIG, lubricated: true, lubricant: lubricant.id },
        ).config,
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: lubricant.id }),
        ]),
      }));
    }
    for (const definition of MINION_GARNISH_DEFINITIONS) {
      capabilities.push(Object.freeze({
        capabilityId: `garnish:${definition.kind}`,
        label: `餐桌使用${definition.label}`,
        visibility: 'recommended',
        config: scenario(
          `capability-garnish-${definition.kind}`,
          `餐桌使用${definition.label}`,
          {
            ...DEFAULT_BIONIC_CONFIG,
            garnish: { kind: definition.kind, frequencyMode: 'calculated' },
          },
        ).config,
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: definition.materialId }),
        ]),
      }));
    }
    for (const medicine of MINION_MEDICINES) {
      capabilities.push(Object.freeze({
        capabilityId: `medicine:${medicine.id}`,
        label: `服用${medicine.label}`,
        visibility: 'advanced',
        config: scenario(
          `capability-medicine-${medicine.id}`,
          `服用${medicine.label}`,
          {
            ...DEFAULT_BIONIC_CONFIG,
            services: {
              ...minionServicesFromBionic(DEFAULT_BIONIC_CONFIG),
              medicines: {
                [medicine.id]: {
                  enabled: true,
                  mode: medicine.policy === 'event' ? 'manual' : 'calculated',
                  usesPerCycle: medicine.policy === 'event' ? 0.2 : undefined,
                },
              },
            },
          },
        ).config,
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: medicine.id }),
        ]),
      }));
    }
    for (const facility of BIONIC_FACILITY_DEFINITIONS) {
      const turbo = facility.kind === 'spaceRacerTurbo';
      const useMaterialId = facilityUseMaterialId(facility.processId, turbo);
      if (!useMaterialId) continue;
      capabilities.push(Object.freeze({
        capabilityId: `facility:${facility.processId}${turbo ? ':turbo' : ''}`,
        label: `使用${facility.label}`,
        visibility: 'recommended',
        config: scenario(
          `capability-facility-${useMaterialId}`,
          `使用${facility.label}`,
          bionicConfigWithFacility(DEFAULT_BIONIC_CONFIG, facility),
        ).config,
        expose: Object.freeze([useMaterialId, ...(turbo ? [SPACE_RACER_TURBO.vomitMaterial.bionic] : [])]
          .map((materialId) => Object.freeze({ direction: 'output' as const, materialId }))),
      }));
    }
    capabilities.push(Object.freeze({
      capabilityId: 'mosquito-bite',
      label: '被蚋虱叮咬',
      visibility: 'recommended',
      config: scenario(
        'capability-mosquito-bite',
        '被蚋虱叮咬',
        bionicConfigWithBites(DEFAULT_BIONIC_CONFIG),
      ).config,
      expose: Object.freeze([
        Object.freeze({ direction: 'input' as const, materialId: MOSQUITO_BITE_ID }),
      ]),
    }));
    capabilities.push(Object.freeze({
      capabilityId: 'microchip-production',
      label: '碎片整理产出芯片',
      visibility: 'advanced',
      config: scenario(
        'capability-microchip',
        '碎片整理产出芯片',
        {
          ...DEFAULT_BIONIC_CONFIG,
          microchipBedtimeSeconds: BIONIC_MICROCHIP_PRODUCTION_SECONDS,
        },
      ).config,
      expose: Object.freeze([
        Object.freeze({ direction: 'output' as const, materialId: POWER_STATION_TOOLS_MATERIAL_ID }),
      ]),
    }));
    return Object.freeze(capabilities);
  },
  scenarios: providerScenarios,
});

/** Test-only convenience: evaluates one normalized Bionic configuration without the global registry. */
export function calculateBionicBundleForCheck(
  bionic: Readonly<BionicConfig>,
  identity: ProcessIdentity = Object.freeze({
    processId: BIONIC_PROVIDER_PROCESS_ID,
    kind: 'duplicant',
    entityId: BIONIC_PROVIDER_ENTITY_ID,
    entityName: '仿生人',
    unitLabel: '人',
  }),
): ProcessCalculationBundle {
  const config = normalizeBionicProviderConfig({ processId: BIONIC_PROVIDER_PROCESS_ID, bionic });
  return evaluateBionicProvider({
    identity,
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [BIONIC_PROVIDER_PROCESS_ID],
  });
}
