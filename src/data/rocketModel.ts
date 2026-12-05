import {
  ROCKET_OXIDIZER_EFFICIENCIES, rocketEngineById, rocketModuleById,
  type RocketEngine, type RocketModule, type RocketOxidizerId,
} from './rocketCatalog';
import { rocketTravelMaterialId } from './rocketIdentity';
import { rocketEngineModelById } from './rocketEngineModels';
export { isRocketProcessId, rocketProcessId } from './rocketIdentity';

export type RocketModuleInstance = { instanceId: string; moduleId: string; loadAmount: number };
export type RocketExhaustEventMode = 'launch' | 'landing' | 'both';
/** Modules are ordered from the bottom upward; the engine is separate and always lowest. */
export type RocketConfig = {
  instanceId: string; engineId: string; modules: RocketModuleInstance[];
  loadMode: 'full' | 'custom'; fuelMaterialId: string; engineFuelAmount: number;
  oxidizerId: RocketOxidizerId; pilotMode: 'piloted' | 'autopilot'; pilotSkill: number;
  missionControl: boolean;
  exhaustRecovery: boolean; exhaustEventMode: RocketExhaustEventMode;
  exhaustTravelDistance: number; exhaustMissionInterval: number; exhaustRecoveryRate: number;
};
export type RocketDiagnostic = {
  code: string; severity: 'error' | 'warning' | 'info';
  moduleInstanceId?: string; params?: Record<string, string | number>;
};
export type RocketFormulaOperation = 'add' | 'multiply' | 'divide' | 'min' | 'max' | 'ceil' | 'floor' | 'convert' | 'conditional';
/** The domain's executable arithmetic record is also the native Provider's evidence input. */
export type RocketCalculationRecord = {
  key: string; label: string; unitId: string; value: number | null;
  source: 'game' | 'setting' | 'rule';
  operation?: RocketFormulaOperation; operands?: string[]; conditionId?: string;
};
export type RocketCalculationCondition = { id: string; label: string; value: boolean; source: 'setting' | 'rule' };
export type RocketCargoKind = 'solid' | 'liquid' | 'gas' | 'artifact' | 'critter';
export type RocketExhaustStats = {
  enabled: boolean; materialId: string; temperatureC: number; emissionRateKgPerSecond: number;
  launchPreSeconds: number; travelDistanceCells: number; movementSeconds: number;
  launchBurnSeconds: number; landingBurnSeconds: number; selectedBurnSeconds: number;
  generatedKgPerMission: number; recoveredKgPerMission: number; recoveredKgPerCycle: number;
  recoveryRate: number; missionIntervalCycles: number;
  dryHeatKDTUPerSecond: number; recoveredHeatKDTUPerSecond: number; dryHeatTemperatureCapC: number;
};
export type RocketStats = {
  config: RocketConfig; engine: RocketEngine | undefined; height: number; maxHeight: number;
  burden: number; power: number; baseSpeedHexPerCycle: number; speedHexPerCycle: number;
  baselineSpeedHexPerCycle: number; rangeHex: number; enduranceCycles: number | null;
  fuelCapacity: number; fuelLoaded: number; oxidizerCapacity: number; oxidizerLoaded: number;
  oxidizerFuelEquivalent: number; roboDatabaseLoaded: number; hasPassenger: boolean;
  cargoCapacities: Readonly<Record<RocketCargoKind, number>>;
  engineGenerationW: number; solarGenerationW: number; inFlightGenerationW: number;
  fuelRemainingAfterRange: number; oxidizerRemainingAfterRange: number;
  hasRoboPilot: boolean; isRoboPrimary: boolean; fuelPerCycle: number; oxidizerPerCycle: number;
  databanksPerCycle: number; diagnostics: RocketDiagnostic[]; valid: boolean;
  exhaust: RocketExhaustStats;
  records: RocketCalculationRecord[]; conditions: RocketCalculationCondition[];
};
export type RocketPort = {
  materialId: string; rate: number; portKey: string; metricKey: string;
  temperatureC?: number; fixedProducerTemperature?: boolean; split?: boolean;
};

export const DEFAULT_ROCKET_PILOT_SKILL = 20;
export const DEFAULT_ROCKET_EXHAUST_TRAVEL_DISTANCE = 20;
export const ROCKET_DRY_EXHAUST_TEMPERATURE_CAP_C = 2926.85;
export const ROCKET_DRY_EXHAUST_WEIGHT_PER_PULSE = 6.686904761904763;
export const ROCKET_DRY_EXHAUST_PULSE_SECONDS = 0.2;

/** Values read from the SO engine exhaust prefab components in release 744825. */
export const ROCKET_EXHAUST_BY_ENGINE = Object.freeze({
  CO2Engine: { materialId: 'CarbonDioxide', temperatureC: -28.15, emissionRateKgPerSecond: 50, launchPreSeconds: 1.6 },
  SugarEngine: { materialId: 'CarbonDioxide', temperatureC: 1226.85, emissionRateKgPerSecond: 50, launchPreSeconds: 0.6 },
  SteamEngineCluster: { materialId: 'Steam', temperatureC: 149.35, emissionRateKgPerSecond: 50, launchPreSeconds: 1.6 },
  KeroseneEngineClusterSmall: { materialId: 'CarbonDioxide', temperatureC: 990, emissionRateKgPerSecond: 50, launchPreSeconds: 1.6 },
  KeroseneEngineCluster: { materialId: 'CarbonDioxide', temperatureC: 990, emissionRateKgPerSecond: 50, launchPreSeconds: 1.6 },
  BiodieselEngineCluster: { materialId: 'CarbonDioxide', temperatureC: 990, emissionRateKgPerSecond: 50, launchPreSeconds: 1.3 },
  HEPEngine: { materialId: 'Fallout', temperatureC: 600, emissionRateKgPerSecond: 25, launchPreSeconds: 1.9333333333333333 },
  HydrogenEngineCluster: { materialId: 'Steam', temperatureC: 1726.85, emissionRateKgPerSecond: 50, launchPreSeconds: 3.6 },
} satisfies Record<string, { materialId: string; temperatureC: number; emissionRateKgPerSecond: number; launchPreSeconds: number }>);

const record = (value: unknown): Record<string, unknown> => value != null && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : {};
const text = (value: unknown, fallback: string): string => typeof value === 'string' && value.length > 0 ? value : fallback;
const number = (value: unknown, fallback: number): number => value == null ? fallback
  : typeof value === 'number' && Number.isFinite(value) ? value : -1;

export function createRocketModuleInstance(moduleId: string, instanceId = `module-${moduleId}`): RocketModuleInstance {
  return { instanceId, moduleId, loadAmount: rocketModuleById.get(moduleId)?.capacity ?? 0 };
}

export function defaultRocketConfig(engineId = 'CO2Engine', instanceId = `catalog-${engineId}`): RocketConfig {
  const engine = rocketEngineById.get(engineId);
  return {
    instanceId, engineId, modules: [], loadMode: 'full',
    fuelMaterialId: engine?.fuelId ?? '', engineFuelAmount: engine?.fuelCapacity ?? 0,
    oxidizerId: 'OxyRock', pilotMode: 'piloted', pilotSkill: DEFAULT_ROCKET_PILOT_SKILL, missionControl: false,
    exhaustRecovery: false, exhaustEventMode: 'both',
    exhaustTravelDistance: DEFAULT_ROCKET_EXHAUST_TRAVEL_DISTANCE, exhaustMissionInterval: 1, exhaustRecoveryRate: 1,
  };
}

/** Idempotent shape normalization; unsupported IDs and invalid finite values remain diagnosable. */
export function normalizeRocketConfig(raw?: unknown, fallbackEngineId = 'CO2Engine'): RocketConfig {
  const input = record(raw);
  const engineId = text(input.engineId, fallbackEngineId);
  const defaults = defaultRocketConfig(engineId);
  return {
    instanceId: text(input.instanceId, defaults.instanceId), engineId,
    modules: Array.isArray(input.modules) ? input.modules.map((entry, index) => {
      const module = record(entry); const moduleId = text(module.moduleId, 'unknown');
      return {
        instanceId: text(module.instanceId, `module-${index}-${moduleId}`), moduleId,
        loadAmount: number(module.loadAmount, rocketModuleById.get(moduleId)?.capacity ?? 0),
      };
    }) : [],
    loadMode: input.loadMode === 'custom' ? 'custom' : 'full',
    fuelMaterialId: text(input.fuelMaterialId, defaults.fuelMaterialId),
    engineFuelAmount: number(input.engineFuelAmount, defaults.engineFuelAmount),
    oxidizerId: text(input.oxidizerId, defaults.oxidizerId) as RocketOxidizerId,
    pilotMode: input.pilotMode === 'autopilot' ? 'autopilot' : 'piloted',
    pilotSkill: number(input.pilotSkill, defaults.pilotSkill), missionControl: input.missionControl === true,
    exhaustRecovery: input.exhaustRecovery === true,
    exhaustEventMode: input.exhaustEventMode === 'launch' || input.exhaustEventMode === 'landing'
      ? input.exhaustEventMode : 'both',
    exhaustTravelDistance: number(input.exhaustTravelDistance, defaults.exhaustTravelDistance),
    exhaustMissionInterval: number(input.exhaustMissionInterval, defaults.exhaustMissionInterval),
    exhaustRecoveryRate: number(input.exhaustRecoveryRate, defaults.exhaustRecoveryRate),
  };
}

/** The launch/landing movement curve copied from RocketClusterDestinationSelector's tuning. */
export function rocketVerticalMovementSeconds(rocketHeight: number, distanceCells: number): number {
  if (!(rocketHeight > 0) || !(distanceCells > 0)) return 0;
  const rootHeight = Math.sqrt(rocketHeight);
  if (distanceCells <= 25) return rootHeight * distanceCells ** 0.25;
  const accelerationSeconds = Math.sqrt(5 * rocketHeight);
  const transitionSpeed = (25 - (((25 ** 0.25 * rootHeight - 0.033) / rootHeight) ** 4)) / 0.033;
  return accelerationSeconds + (distanceCells - 25) / transitionSpeed;
}

class Arithmetic {
  readonly records: RocketCalculationRecord[] = [];
  readonly conditions: RocketCalculationCondition[] = [];
  private values = new Map<string, number | null>();
  get(key: string): number | null { return this.values.get(key) ?? null; }
  fact(key: string, label: string, unitId: string, value: number | null, source: RocketCalculationRecord['source'] = 'game'): string {
    this.records.push({ key, label, unitId, value, source }); this.values.set(key, value); return key;
  }
  calc(key: string, label: string, unitId: string, operation: RocketFormulaOperation, operands: string[], factor = 1): string {
    const inputs = operands.map((operand) => this.get(operand));
    let value: number | null = null;
    if (inputs.every((input) => input !== null)) {
      const rows = inputs as number[];
      switch (operation) {
        case 'add': value = rows.reduce((a, b) => a + b, 0); break;
        case 'multiply': value = rows.reduce((a, b) => a * b, 1); break;
        case 'divide': value = rows[1] === 0 ? null : rows[0]! / rows[1]!; break;
        case 'min': value = Math.min(...rows); break;
        case 'max': value = Math.max(...rows); break;
        case 'ceil': value = Math.ceil(rows[0]!); break;
        case 'floor': value = Math.floor(rows[0]!); break;
        case 'convert': value = rows[0]! * factor; break;
      }
    }
    if (value !== null && !Number.isFinite(value)) value = null;
    this.records.push({ key, label, unitId, value, source: 'rule', operation, operands });
    this.values.set(key, value); return key;
  }
  choose(key: string, label: string, unitId: string, conditionLabel: string, selected: boolean, yes: string, no: string): string {
    const conditionId = `${key}.condition`;
    this.conditions.push({ id: conditionId, label: conditionLabel, value: selected, source: 'setting' });
    const value = this.get(selected ? yes : no);
    this.records.push({ key, label, unitId, value, source: 'rule', operation: 'conditional', operands: [yes, no], conditionId });
    this.values.set(key, value); return key;
  }
}

export function rocketStats(raw?: unknown): RocketStats {
  const config = normalizeRocketConfig(raw); const engine = rocketEngineById.get(config.engineId);
  const diagnostics: RocketDiagnostic[] = [];
  const addIssue = (code: string, severity: RocketDiagnostic['severity'] = 'error', moduleInstanceId?: string, params?: RocketDiagnostic['params']) => {
    diagnostics.push({ code, severity, ...(moduleInstanceId ? { moduleInstanceId } : {}), ...(params ? { params } : {}) });
  };
  const a = new Arithmetic();
  const f = (key: string, label: string, unit: string, value: number | null, source?: RocketCalculationRecord['source']) => a.fact(`rocket.${key}`, label, unit, value, source);
  const c = (key: string, label: string, unit: string, op: RocketFormulaOperation, operands: string[], factor?: number) => a.calc(`rocket.${key}`, label, unit, op, operands, factor);
  const choose = (key: string, label: string, unit: string, conditionLabel: string, condition: boolean, yes: string, no: string) => a.choose(`rocket.${key}`, label, unit, conditionLabel, condition, yes, no);
  const value = (key: string) => a.get(key) ?? 0;
  const scalarZero = f('zero', '零', 'scalar', 0, 'rule');
  const scalarOne = f('one', '单位倍率', 'scalar', 1, 'rule');
  const massZero = f('mass-zero', '无质量库存', 'kg', 0, 'rule');
  const countZero = f('count-zero', '无计件库存', 'rocket-count', 0, 'rule');
  const heightZero = f('height-zero', '无附加高度', 'rocket-height-cell', 0, 'rule');
  const speedZero = f('speed-zero', '无有效驾驶时的速度', 'hex/cycle', 0, 'rule');
  const speedScale = f('speed-scale', '动力负担比的速度单位', 'hex/cycle', 1, 'rule');
  const heightKeys = [f('engine.height', '引擎高度', 'rocket-height-cell', engine?.height ?? null)];
  const burdenKeys = [f('engine.burden', '引擎负担', 'scalar', engine?.burden ?? null)];
  const power = f('power', '引擎动力', 'scalar', engine?.power ?? null);
  const maxHeight = f('max-height', '引擎高度上限', 'rocket-height-cell', engine?.maxHeight ?? null);
  const fuelUnit = engine?.fuelUnit === 'radbolt' ? 'rocket-count' : 'kg';
  const fuelZero = fuelUnit === 'kg' ? massZero : countZero;
  const qUnit = fuelUnit === 'kg' ? 'rocket-kg/internal-distance' : 'rocket-count/internal-distance';
  const perHexUnit = fuelUnit === 'kg' ? 'rocket-kg/hex' : 'rocket-count/hex';
  const q = f('fuel-per-internal-distance', '每内部推进单位的燃料', qUnit, engine?.fuelPerInternalDistance ?? null);
  const internalPerHex = f('internal-per-hex', '每星图格的内部推进单位', 'rocket-internal/hex', 600);
  const fuelPerHex = c('fuel-per-hex', '每星图格的推进燃料', perHexUnit, 'multiply', [q, internalPerHex]);
  const fuelCompatible = !!engine && config.fuelMaterialId === engine.fuelId;
  if (!engine) addIssue('unknown-engine');
  if (engine && !fuelCompatible) addIssue('incompatible-fuel', 'error', undefined, { fuelId: config.fuelMaterialId });
  const liquidFuel = rocketEngineModelById.get(config.engineId)?.allowsLiquidFuelTank ?? false;
  const capacityKeys: string[] = []; const fuelKeys: string[] = []; const oxidizerCapacityKeys: string[] = []; const oxidizerKeys: string[] = []; const robotKeys: string[] = [];
  const load = (prefix: string, label: string, unit: string, capacity: number, configured: number, compatible: boolean, instance?: string, enabled = true) => {
    const cap = f(`${prefix}.capacity`, `${label}容量`, unit, capacity);
    const custom = f(`${prefix}.configured`, `${label}自定义装载`, unit, configured, 'setting');
    const selected = choose(`${prefix}.selected`, `${label}选定装载`, unit, '采用满载库存', config.loadMode === 'full', cap, custom);
    const amount = value(selected);
    const valid = Number.isFinite(amount) && amount >= 0 && amount <= capacity;
    if (enabled && !valid) addIssue(amount < 0 ? 'invalid-load' : 'load-exceeded', 'error', instance, { amount, capacity });
    const zero = unit === 'kg' ? massZero : countZero;
    const effective = choose(`${prefix}.effective`, `${label}有效库存`, unit, '装载合法且适配所选推进工况', enabled && valid && compatible, selected, zero);
    return { cap, effective };
  };
  // Engines without integrated storage keep the authored amount dormant, so
  // switching back can restore it. Only actual tanks participate in validation.
  const engineLoad = load('engine.fuel', '引擎内置燃料', fuelUnit, engine?.fuelCapacity ?? 0, config.engineFuelAmount, fuelCompatible, undefined, (engine?.fuelCapacity ?? 0) > 0);
  capacityKeys.push(engineLoad.cap); fuelKeys.push(engineLoad.effective);
  const cargoCapacities: Record<RocketCargoKind, number> = { solid: 0, liquid: 0, gas: 0, artifact: 0, critter: 0 };
  const seen = new Set<string>(); let passengerCount = 0; let robotCount = 0; let topCount = 0; let solarGenerationW = 0;
  const knownModules: { instance: RocketModuleInstance; definition: RocketModule }[] = [];
  config.modules.forEach((instance, index) => {
    const module = rocketModuleById.get(instance.moduleId);
    if (seen.has(instance.instanceId)) addIssue('duplicate-instance', 'error', instance.instanceId);
    seen.add(instance.instanceId);
    if (!module) { addIssue('unknown-module', 'error', instance.instanceId, { moduleId: instance.moduleId }); return; }
    knownModules.push({ instance, definition: module });
    const prefix = `module.${index}`; const label = `${module.name}（${index + 1}）`;
    heightKeys.push(f(`${prefix}.height`, `${label}高度`, 'rocket-height-cell', module.height));
    burdenKeys.push(f(`${prefix}.burden`, `${label}负担`, 'scalar', module.burden));
    solarGenerationW += module.generationW ?? 0;
    if (module.storageKind === 'solid' || module.storageKind === 'liquid' || module.storageKind === 'gas'
      || module.storageKind === 'artifact' || module.storageKind === 'critter') {
      cargoCapacities[module.storageKind] += module.capacity;
    }
    if (module.command) passengerCount += 1;
    if (module.robot) robotCount += 1;
    if (module.topOnly) { topCount += 1; if (index !== config.modules.length - 1) addIssue('top-only', 'error', instance.instanceId); }
    if (module.storageKind === 'fuel') {
      if (!liquidFuel) addIssue('incompatible-fuel-tank', 'error', instance.instanceId);
      const loaded = load(prefix, label, 'kg', module.capacity, instance.loadAmount, fuelCompatible && liquidFuel, instance.instanceId);
      // A liquid tank cannot hold particle or gas fuel; keep its capacity out of that fuel dimension.
      if (fuelUnit === 'kg') { capacityKeys.push(loaded.cap); fuelKeys.push(loaded.effective); }
    } else if (module.storageKind === 'solid-oxidizer' || module.storageKind === 'liquid-oxidizer') {
      const compatible = module.storageKind === 'liquid-oxidizer' ? config.oxidizerId === 'LiquidOxygen'
        : config.oxidizerId === 'OxyRock' || config.oxidizerId === 'Fertilizer';
      if (!compatible) addIssue('incompatible-oxidizer', 'error', instance.instanceId);
      const loaded = load(prefix, label, 'kg', module.capacity, instance.loadAmount, compatible, instance.instanceId);
      oxidizerCapacityKeys.push(loaded.cap); oxidizerKeys.push(loaded.effective);
    } else if (module.robot) {
      const loaded = load(prefix, label, 'rocket-count', module.capacity, instance.loadAmount, Number.isInteger(config.loadMode === 'full' ? module.capacity : instance.loadAmount), instance.instanceId);
      if (config.loadMode === 'custom' && !Number.isInteger(instance.loadAmount)) addIssue('invalid-load', 'error', instance.instanceId);
      robotKeys.push(loaded.effective);
    } else if (module.capacity > 0 && config.loadMode === 'custom' && (instance.loadAmount < 0 || instance.loadAmount > module.capacity)) {
      addIssue(instance.loadAmount < 0 ? 'invalid-load' : 'load-exceeded', 'error', instance.instanceId, { amount: instance.loadAmount, capacity: module.capacity });
    }
  });
  const height = c('height', '火箭实际高度', 'rocket-height-cell', 'add', [...heightKeys, heightZero]);
  const burden = c('burden', '火箭总负担', 'scalar', 'add', [...burdenKeys, scalarZero]);
  if (value(height) > value(maxHeight) && engine) addIssue('height-exceeded', 'error', undefined, { height: value(height), maxHeight: value(maxHeight) });
  if (!topCount) addIssue('missing-nosecone');
  if (!passengerCount && !robotCount) addIssue('missing-command');
  if (passengerCount > 1) addIssue('duplicate-command');
  if (robotCount > 1) addIssue('duplicate-robot');
  const fuelCapacity = c('fuel-capacity', '推进燃料总容量', fuelUnit, 'add', capacityKeys);
  const fuelLoaded = c('fuel-loaded', '匹配燃料的总库存', fuelUnit, 'add', fuelKeys);
  const oxidizerCapacity = c('oxidizer-capacity', '氧化剂总容量', 'kg', 'add', [...oxidizerCapacityKeys, massZero]);
  const oxidizerLoaded = c('oxidizer-loaded', '适配氧化剂的总库存', 'kg', 'add', [...oxidizerKeys, massZero]);
  if (engine && value(fuelCapacity) <= 0) addIssue('missing-fuel-tank');
  if (engine?.requiresOxidizer && value(oxidizerCapacity) <= 0) addIssue('missing-oxidizer-tank');
  const efficiency = f('oxidizer-efficiency', '氧化剂的燃料当量倍率', 'scalar', ROCKET_OXIDIZER_EFFICIENCIES[config.oxidizerId] ?? null);
  if (!(config.oxidizerId in ROCKET_OXIDIZER_EFFICIENCIES)) addIssue('incompatible-oxidizer');
  const oxidizerFuelEquivalent = c('oxidizer-equivalent', '氧化剂可配套的燃料质量', 'kg', 'multiply', [oxidizerLoaded, efficiency]);
  const databases = c('databanks-loaded', '机器人驾驶数据库库存', 'rocket-count', 'add', [...robotKeys, countZero]);
  const roundedFuel = c('rounded-fuel', '游戏向上取整后的燃料库存', fuelUnit, 'ceil', [fuelLoaded]);
  const roundedOxidizer = c('rounded-oxidizer', '游戏向上取整后的氧化能力', 'kg', 'ceil', [oxidizerFuelEquivalent]);
  const burnable = engine?.requiresOxidizer
    ? c('burnable', '燃料与氧化剂共同允许的燃料', 'kg', 'min', [roundedFuel, roundedOxidizer])
    : c('burnable', '无需氧化剂的推进燃料', fuelUnit, 'add', [roundedFuel, fuelZero]);
  const fuelInternalRange = c('fuel-internal-range', '推进资源支持的内部距离', 'rocket-internal-distance', 'divide', [burnable, q]);
  const databasePerHex = f('databanks-per-hex', '每星图格机器人数据库用量', 'rocket-count/hex', 2);
  const databaseRange = c('databank-range', '数据库支持的距离', 'hex', 'divide', [databases, databasePerHex]);
  const databaseInternalRange = c('databank-internal-range', '数据库支持的内部距离', 'rocket-internal-distance', 'multiply', [databaseRange, internalPerHex]);
  const resourceInternalRange = robotCount > 0 && passengerCount === 0
    ? c('resource-internal-range', '无人火箭推进资源共同允许的距离', 'rocket-internal-distance', 'min', [fuelInternalRange, databaseInternalRange])
    : c('resource-internal-range', '载人驾驶推进资源允许的距离', 'rocket-internal-distance', 'add', [fuelInternalRange, f('internal-zero', '无额外内部距离', 'rocket-internal-distance', 0, 'rule')]);
  const tolerance = f('distance-tolerance', '游戏内部距离容差', 'rocket-internal-distance', 0.001);
  const rangeWithTolerance = c('range-tolerance', '加入游戏容差后的内部距离', 'rocket-internal-distance', 'add', [resourceInternalRange, tolerance]);
  const rangeContinuous = c('range-continuous', '取整前的星图距离', 'hex', 'divide', [rangeWithTolerance, internalPerHex]);
  const range = c('range', '装载可支持的完整星图格', 'hex', 'floor', [rangeContinuous]);
  const nominalFuelDemand = Math.max(0, value(range) * value(fuelPerHex));
  const fuelRemainingAfterRange = Math.max(0, value(fuelLoaded) - Math.min(value(fuelLoaded), nominalFuelDemand));
  const nominalOxidizerDemand = value(efficiency) > 0 ? nominalFuelDemand / value(efficiency) : Infinity;
  const oxidizerRemainingAfterRange = engine?.requiresOxidizer
    ? Math.max(0, value(oxidizerLoaded) - Math.min(value(oxidizerLoaded), nominalOxidizerDemand)) : 0;

  const performance = c('performance-ratio', '引擎动力与负担之比', 'scalar', 'divide', [power, burden]);
  const baseSpeed = c('base-speed', '基础巡航速度', 'hex/cycle', 'multiply', [performance, speedScale]);
  const skill = f('pilot-skill', '固定驾驶属性', 'scalar', config.pilotSkill, 'setting');
  if (!Number.isFinite(config.pilotSkill) || config.pilotSkill < 0) addIssue('invalid-pilot-skill');
  const skillFactor = f('pilot-skill-factor', '每点驾驶属性的加成', 'scalar', 0.025);
  const skillBonus = c('pilot-skill-bonus', '驾驶属性速度加成', 'scalar', 'multiply', [skill, skillFactor]);
  const skillRaw = c('pilot-multiplier-raw', '驾驶属性的原始速度倍率', 'scalar', 'add', [scalarOne, skillBonus]);
  const minimumPilot = f('minimum-pilot', '驾驶速度最小倍率', 'scalar', 0.1);
  const pilotMultiplier = c('pilot-multiplier', '驾驶属性速度倍率', 'scalar', 'max', [skillRaw, minimumPilot]);
  const selectedPilotMultiplier = choose('selected-pilot-multiplier', '所选驾驶舱的属性倍率', 'scalar', '存在载人驾驶舱', passengerCount > 0, pilotMultiplier, scalarOne);
  const pilotSpeed = c('pilot-speed', '应用驾驶属性的巡航速度', 'hex/cycle', 'multiply', [baseSpeed, selectedPilotMultiplier]);
  const robotReady = robotCount > 0 && value(databases) > 1;
  const activeControl = passengerCount === 0 || config.pilotMode === 'piloted';
  const roboFactor = f('robot-factor', '机器人有效辅助倍率', 'scalar', 1.5);
  const autoFactor = f('autopilot-factor', '维护失效自动驾驶倍率', 'scalar', 0.5);
  const autoSpeed = c('autopilot-speed', '自动驾驶巡航速度', 'hex/cycle', 'multiply', [pilotSpeed, autoFactor]);
  const ordinarySpeed = choose('ordinary-speed', '载人驾驶状态下的巡航速度', 'hex/cycle', '载人驾驶维护失效', passengerCount > 0 && !activeControl, autoSpeed, pilotSpeed);
  const validDriverSpeed = choose('valid-driver-speed', '具有驾驶资源的巡航速度', 'hex/cycle', '具备载人舱或充足机器人数据库', passengerCount > 0 || robotReady, ordinarySpeed, speedZero);
  const enhancedSpeed = c('robot-speed', '机器人辅助巡航速度', 'hex/cycle', 'multiply', [pilotSpeed, roboFactor]);
  const baselineSpeed = choose('baseline-speed', '无临时地面加成的固定工况速度', 'hex/cycle', '机器人数据库充足且驾驶控制有效', robotReady && activeControl, enhancedSpeed, validDriverSpeed);
  const controlFactor = f('mission-control-factor', '地面任务控制的基础速度加成', 'scalar', 0.20000005);
  const controlSpeed = c('mission-control-speed', '地面任务控制增加的速度', 'hex/cycle', 'multiply', [baseSpeed, controlFactor]);
  const augmented = c('augmented-speed', '临时加成生效时的速度', 'hex/cycle', 'add', [baselineSpeed, controlSpeed]);
  const speed = choose('speed', '所选固定工况的巡航速度', 'hex/cycle', '当前任务控制加成有效', config.missionControl, augmented, baselineSpeed);
  if (config.missionControl) addIssue('temporary-control', 'info');
  const rawEndurance = c('raw-endurance', '完整推进距离的基准工况等效周期', 'cycle', 'divide', [range, baselineSpeed]);
  const robotChanges = passengerCount > 0 && robotReady && activeControl && value(databaseRange) < value(range);
  const nominalFuelRange = value(fuelLoaded) / (value(fuelPerHex) || Infinity);
  const nominalOxidizerRange = engine?.requiresOxidizer ? value(oxidizerFuelEquivalent) / (value(fuelPerHex) || Infinity) : Infinity;
  const roundingAllowsExtra = value(range) > Math.min(nominalFuelRange, nominalOxidizerRange) + 1e-9;
  if (robotChanges) addIssue('robot-speed-changes', 'warning');
  if (roundingAllowsExtra) addIssue('rounded-range', 'warning');
  const unknownEndurance = f('unknown-endurance', '驾驶或库存边界变化时未确定的等效续航', 'cycle', null, 'rule');
  const endurance = choose('endurance', '基准工况等效续航', 'cycle', '基准驾驶稳定且无库存取整放行边界', value(baselineSpeed) > 0 && !robotChanges && !roundingAllowsExtra, rawEndurance, unknownEndurance);
  if (value(fuelLoaded) <= 0) addIssue('empty-fuel', 'warning');
  if (engine?.requiresOxidizer && value(oxidizerFuelEquivalent) <= 0) addIssue('empty-oxidizer', 'warning');
  if (robotCount > 0 && !robotReady) addIssue('robot-databanks-empty', passengerCount ? 'warning' : 'error');
  if (knownModules.some(({ definition }) => definition.category === 'mission' || definition.category === 'cargo')) addIssue('unmodeled-mission', 'info');
  const fuelRateUnit = fuelUnit === 'kg' ? 'kg/cycle' : 'rocket-count/cycle';
  const fuelRate = c('fuel-rate', '连续巡航每周期燃料需求', fuelRateUnit, 'multiply', [fuelPerHex, speed]);
  const oxidizerRate = engine?.requiresOxidizer ? c('oxidizer-rate', '连续巡航每周期氧化剂需求', 'kg/cycle', 'divide', [fuelRate, efficiency]) : undefined;
  const robotCountKey = f('robot-module-count', '参与数据库消耗的机器人模块数量', 'scalar', robotCount, 'setting');
  const databasesPerStep = c('all-databanks-per-hex', '全部机器人每星图格数据库需求', 'rocket-count/hex', 'multiply', [databasePerHex, robotCountKey]);
  const databaseRate = c('databank-rate', '连续巡航每周期数据库需求', 'rocket-count/cycle', 'multiply', [databasesPerStep, speed]);
  const exhaustDefinition = ROCKET_EXHAUST_BY_ENGINE[config.engineId as keyof typeof ROCKET_EXHAUST_BY_ENGINE]
    ?? { materialId: 'CarbonDioxide', temperatureC: 0, emissionRateKgPerSecond: 0, launchPreSeconds: 0 };
  const exhaustDistanceValid = Number.isFinite(config.exhaustTravelDistance) && config.exhaustTravelDistance >= 0;
  const exhaustIntervalValid = Number.isFinite(config.exhaustMissionInterval) && config.exhaustMissionInterval > 0;
  const exhaustRecoveryRateValid = Number.isFinite(config.exhaustRecoveryRate)
    && config.exhaustRecoveryRate >= 0 && config.exhaustRecoveryRate <= 1;
  if (config.exhaustRecovery && !exhaustDistanceValid) addIssue('invalid-exhaust-distance');
  if (config.exhaustRecovery && !exhaustIntervalValid) addIssue('invalid-exhaust-interval');
  if (config.exhaustRecovery && !exhaustRecoveryRateValid) addIssue('invalid-exhaust-recovery-rate');
  const exhaustDistance = exhaustDistanceValid ? config.exhaustTravelDistance : 0;
  const exhaustInterval = exhaustIntervalValid ? config.exhaustMissionInterval : 1;
  const exhaustRecoveryRate = exhaustRecoveryRateValid ? config.exhaustRecoveryRate : 0;
  const exhaustMovementSeconds = rocketVerticalMovementSeconds(value(height), exhaustDistance);
  const launchBurnSeconds = Math.max(0, 5 + exhaustMovementSeconds - exhaustDefinition.launchPreSeconds);
  const landingBurnSeconds = exhaustMovementSeconds + 2;
  const selectedBurnSeconds = config.exhaustEventMode === 'launch' ? launchBurnSeconds
    : config.exhaustEventMode === 'landing' ? landingBurnSeconds
      : launchBurnSeconds + landingBurnSeconds;
  const generatedKgPerMission = exhaustDefinition.emissionRateKgPerSecond * selectedBurnSeconds;
  const recoveredKgPerMission = generatedKgPerMission * exhaustRecoveryRate;
  const recoveredKgPerCycle = recoveredKgPerMission / exhaustInterval;
  const dryHeatKDTUPerSecond = ROCKET_DRY_EXHAUST_WEIGHT_PER_PULSE / ROCKET_DRY_EXHAUST_PULSE_SECONDS
    * (exhaustDefinition.temperatureC + 273.15);
  const recoveredHeatKDTUPerSecond = dryHeatKDTUPerSecond * selectedBurnSeconds
    / (exhaustInterval * 600) * exhaustRecoveryRate;
  f('exhaust.distance', '尾气回收的喷口升降距离', 'rocket-height-cell', exhaustDistance, 'setting');
  f('exhaust.mission-interval', '尾气回收任务间隔', 'cycle', exhaustInterval, 'setting');
  f('exhaust.recovery-rate', '尾气回收率', 'scalar', exhaustRecoveryRate, 'setting');
  f('exhaust.temperature', '尾气生成温度', 'celsius', exhaustDefinition.temperatureC);
  f('exhaust.movement-seconds', '单程起降移动时间', 'second', exhaustMovementSeconds, 'rule');
  f('exhaust.launch-burn-seconds', '起飞尾焰持续时间', 'second', launchBurnSeconds, 'rule');
  f('exhaust.landing-burn-seconds', '降落尾焰持续时间', 'second', landingBurnSeconds, 'rule');
  f('exhaust.selected-burn-seconds', '所选事件尾焰总时长', 'second', selectedBurnSeconds, 'rule');
  f('exhaust-generated-mass', '单次任务理论尾气质量', 'kg', generatedKgPerMission, 'rule');
  f('exhaust-recovered-mass', '单次任务回收尾气质量', 'kg', recoveredKgPerMission, 'rule');
  f('exhaust-recovered-rate', '平均每周期回收尾气', 'kg/cycle', recoveredKgPerCycle, 'rule');
  f('exhaust-dry-heat-power', '尾焰脉冲期间名义热量请求', 'kDTU/second/process', dryHeatKDTUPerSecond, 'rule');
  f('exhaust-recovered-heat', '平均每周期可回收尾焰热量', 'kDTU/second/process', recoveredHeatKDTUPerSecond, 'rule');
  const exhaust: RocketExhaustStats = {
    enabled: config.exhaustRecovery, ...exhaustDefinition,
    travelDistanceCells: exhaustDistance, movementSeconds: exhaustMovementSeconds,
    launchBurnSeconds, landingBurnSeconds, selectedBurnSeconds,
    generatedKgPerMission, recoveredKgPerMission, recoveredKgPerCycle,
    recoveryRate: exhaustRecoveryRate, missionIntervalCycles: exhaustInterval,
    dryHeatKDTUPerSecond, recoveredHeatKDTUPerSecond,
    dryHeatTemperatureCapC: ROCKET_DRY_EXHAUST_TEMPERATURE_CAP_C,
  };
  return {
    config, engine, height: value(height), maxHeight: value(maxHeight), burden: value(burden), power: value(power),
    baseSpeedHexPerCycle: value(baseSpeed), baselineSpeedHexPerCycle: value(baselineSpeed), speedHexPerCycle: value(speed),
    rangeHex: value(range), enduranceCycles: a.get(endurance), fuelCapacity: value(fuelCapacity), fuelLoaded: value(fuelLoaded),
    oxidizerCapacity: value(oxidizerCapacity), oxidizerLoaded: value(oxidizerLoaded), oxidizerFuelEquivalent: value(oxidizerFuelEquivalent),
    roboDatabaseLoaded: value(databases), hasPassenger: passengerCount > 0, hasRoboPilot: robotCount > 0, isRoboPrimary: robotCount > 0 && passengerCount === 0,
    cargoCapacities, engineGenerationW: engine?.generationW ?? 0, solarGenerationW,
    inFlightGenerationW: (engine?.generationW ?? 0) + solarGenerationW,
    fuelRemainingAfterRange: fuelRemainingAfterRange < 1e-9 ? 0 : fuelRemainingAfterRange,
    oxidizerRemainingAfterRange: oxidizerRemainingAfterRange < 1e-9 ? 0 : oxidizerRemainingAfterRange,
    fuelPerCycle: value(fuelRate), oxidizerPerCycle: oxidizerRate ? value(oxidizerRate) : 0, databanksPerCycle: value(databaseRate),
    exhaust,
    diagnostics, valid: !diagnostics.some((diagnostic) => diagnostic.severity === 'error'), records: a.records, conditions: a.conditions,
  };
}

/** Fixed one-rocket rated recipe. Keep configured ports even when the assembly is invalid or empty. */
export function rocketPorts(raw?: unknown): { inputs: RocketPort[]; outputs: RocketPort[]; meta: RocketStats } {
  const stats = rocketStats(raw);
  const inputs: RocketPort[] = [{
    materialId: stats.engine?.fuelId ?? stats.config.fuelMaterialId,
    rate: stats.fuelPerCycle * 1000 / 600, portKey: 'rocket/input/fuel', metricKey: 'rocket.fuel-rate',
  }];
  // The tank determines the oxidizer input; an absent tank is not a default solid tank.
  if (stats.engine?.requiresOxidizer && stats.oxidizerCapacity > 0) inputs.push({ materialId: stats.config.oxidizerId, rate: stats.oxidizerPerCycle * 1000 / 600, portKey: 'rocket/input/oxidizer', metricKey: 'rocket.oxidizer-rate' });
  if (stats.hasRoboPilot) inputs.push({ materialId: 'OrbitalResearchDatabank', rate: stats.databanksPerCycle * 1000 / 600, portKey: 'rocket/input/databanks', metricKey: 'rocket.databank-rate' });
  const outputs: RocketPort[] = [{
    materialId: rocketTravelMaterialId(stats.config.engineId), rate: stats.speedHexPerCycle / 600,
    portKey: 'rocket/output/travel', metricKey: 'rocket.speed',
  }];
  if (stats.exhaust.enabled) {
    outputs.push({
      materialId: stats.exhaust.materialId, rate: stats.exhaust.recoveredKgPerCycle * 1000 / 600,
      portKey: 'rocket/output/exhaust', metricKey: 'rocket.exhaust-recovered-rate',
      temperatureC: stats.exhaust.temperatureC, fixedProducerTemperature: true,
      split: inputs.some((port) => port.materialId === stats.exhaust.materialId),
    });
    outputs.push({
      materialId: 'Heat', rate: stats.exhaust.recoveredHeatKDTUPerSecond,
      portKey: 'rocket/output/exhaust-heat', metricKey: 'rocket.exhaust-recovered-heat', split: true,
    });
  }
  return { inputs, outputs, meta: stats };
}
