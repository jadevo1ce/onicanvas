import materialsRaw from './oni/materials.json';
import { nameOf, transitionsTo, type Transition } from './database';
import { ITEM_PHASE_ITEM_IDS, fixedItemPrimaryElementId } from './itemPhaseModel';
import {
  isBeyondPhaseChangeTrigger,
  PHASE_CHANGE_HYSTERESIS_C,
  phaseChangeTriggerTemperature,
} from './phaseChange';
import { isPublicMaterialId } from './materialAvailability';
import type { HeatTransferNodeConfig, ItemMaterialBinding, LiquidTepidizerNodeConfig, SteamTurbineNodeConfig, TemperatureChangeNodeConfig, TransitionNodeConfig } from '../types';

export { PHASE_CHANGE_HYSTERESIS_C } from './phaseChange';

/* eslint-disable @typescript-eslint/no-explicit-any */

type ThermalMaterial = {
  id: string;
  state?: 'Solid' | 'Liquid' | 'Gas' | string | null;
  specificHeatCapacity?: number | null;
  thermalConductivity?: number | null;
  lowTemp?: number | null;
  lowTempTransitionTarget?: string | null;
  lowTempTransitionOreId?: string | null;
  lowTempTransitionOreMassConversion?: number | null;
  highTemp?: number | null;
  highTempTransitionTarget?: string | null;
  highTempTransitionOreId?: string | null;
  highTempTransitionOreMassConversion?: number | null;
};

const materialById = new Map((materialsRaw as ThermalMaterial[]).map((m) => [m.id, m]));

export const KELVIN_OFFSET = 273.15;

export const AQUATUNER = {
  id: 'LiquidConditioner',
  powerW: 1200,
  maxLiquidFlowKgS: 10,
  temperatureDeltaC: 14,
} as const;

export const THERMO_REGULATOR = {
  id: 'AirConditioner',
  powerW: 240,
  maxGasFlowKgS: 1,
  temperatureDeltaC: 14,
  minimumOutputTemperatureK: 1,
  defaultGasId: 'Oxygen',
  defaultInputTemperatureC: 20,
  overheatTemperatureC: 75,
} as const;

export type ThermalConditionerEntityId = typeof AQUATUNER.id | typeof THERMO_REGULATOR.id;

export type ThermalConditionerSpec = Readonly<{
  entityId: ThermalConditionerEntityId;
  phase: 'Liquid' | 'Gas';
  powerW: number;
  maxFlowKgS: number;
  temperatureDeltaC: number;
  minimumOutputTemperatureK: number;
  defaultCoolantId: string;
  defaultInputTemperatureC: number;
}>;

const THERMAL_CONDITIONER_SPECS: Readonly<Record<ThermalConditionerEntityId, ThermalConditionerSpec>> = Object.freeze({
  LiquidConditioner: Object.freeze({
    entityId: AQUATUNER.id,
    phase: 'Liquid',
    powerW: AQUATUNER.powerW,
    maxFlowKgS: AQUATUNER.maxLiquidFlowKgS,
    temperatureDeltaC: AQUATUNER.temperatureDeltaC,
    minimumOutputTemperatureK: 1,
    defaultCoolantId: 'Water',
    defaultInputTemperatureC: 20,
  }),
  AirConditioner: Object.freeze({
    entityId: THERMO_REGULATOR.id,
    phase: 'Gas',
    powerW: THERMO_REGULATOR.powerW,
    maxFlowKgS: THERMO_REGULATOR.maxGasFlowKgS,
    temperatureDeltaC: THERMO_REGULATOR.temperatureDeltaC,
    minimumOutputTemperatureK: THERMO_REGULATOR.minimumOutputTemperatureK,
    defaultCoolantId: THERMO_REGULATOR.defaultGasId,
    defaultInputTemperatureC: THERMO_REGULATOR.defaultInputTemperatureC,
  }),
});

export function isThermalConditionerEntityId(entityId: string | undefined): entityId is ThermalConditionerEntityId {
  return entityId === AQUATUNER.id || entityId === THERMO_REGULATOR.id;
}

export function thermalConditionerSpec(entityId: string = AQUATUNER.id): ThermalConditionerSpec {
  if (!isThermalConditionerEntityId(entityId)) throw new Error(`Unknown thermal conditioner ${entityId}`);
  return THERMAL_CONDITIONER_SPECS[entityId];
}

export const STEAM_TURBINE = {
  id: 'SteamTurbine2',
  maxPowerW: 850,
  maxSteamFlowKgS: 2,
  steamFlowKgSPerInlet: 0.4,
  maxInlets: 5,
  minActiveSteamTempC: 125,
  idealSteamTempC: 200,
  outputWaterTempC: 95,
  wasteHeatFraction: 0.1,
  selfHeatKDTUPerS: 4,
  steamMaterialId: 'Steam',
} as const;

export const LIQUID_TEPIDIZER = {
  id: 'LiquidHeater',
  /** 缺省/旧图均采用游戏常规模式。 */
  powerW: 960,
  heatKDTUPerS: 975.36,
  environmentHeatKDTUPerS: 960,
  buildingHeatKDTUPerS: 15.36,
  modes: {
    normal: {
      powerW: 960,
      heatKDTUPerS: 975.36,
      environmentHeatKDTUPerS: 960,
      buildingHeatKDTUPerS: 15.36,
    },
    turbo: {
      powerW: 4000,
      heatKDTUPerS: 4064,
      environmentHeatKDTUPerS: 4000,
      buildingHeatKDTUPerS: 64,
    },
  },
  targetTempC: 85,
  overheatTempC: 125,
} as const;

export const METAL_REFINERY = {
  id: 'MetalRefinery',
  coolantMassKg: 400,
  recipeSeconds: 40,
  outputTemperatureK: 313.15,
  coolantHeatFraction: 0.8,
  selfHeatKDTUPerS: 16,
} as const;

export const TEMPERATURE_CHANGE = {
  id: 'TemperatureChange',
  processId: 'custom:TemperatureChange#heat',
  icon: '/oni-icons/custom/temperature-change-yellow.png',
} as const;

/**
 * New canvases use an explicit direction.  The legacy process remains in the
 * catalog so older canvas files can still be opened without changing meaning.
 */
export const TEMPERATURE_HEATING = {
  id: 'TemperatureHeating',
  processId: 'custom:TemperatureHeating#heat',
  icon: '/oni-icons/transition/crew_state_temp_up.png',
} as const;

export const TEMPERATURE_COOLING = {
  id: 'TemperatureCooling',
  processId: 'custom:TemperatureCooling#heat',
  icon: '/oni-icons/transition/crew_state_temp_down.png',
} as const;

export type TemperatureChangeProcessDirection = 'heating' | 'cooling' | 'legacy';

const TEMPERATURE_CHANGE_PROCESS_IDS = new Set<string>([
  TEMPERATURE_CHANGE.processId,
  TEMPERATURE_HEATING.processId,
  TEMPERATURE_COOLING.processId,
]);

export function isTemperatureChangeProcessId(processId: string | undefined): boolean {
  return !!processId && TEMPERATURE_CHANGE_PROCESS_IDS.has(processId);
}

export function temperatureChangeProcessDirection(processId: string | undefined): TemperatureChangeProcessDirection | undefined {
  if (processId === TEMPERATURE_HEATING.processId) return 'heating';
  if (processId === TEMPERATURE_COOLING.processId) return 'cooling';
  if (processId === TEMPERATURE_CHANGE.processId) return 'legacy';
  return undefined;
}

export function temperatureChangeDirectionMismatch(
  processId: string | undefined,
  fromC: number,
  toC: number,
): boolean {
  const direction = temperatureChangeProcessDirection(processId);
  if (direction === 'heating') return toC < fromC - 1e-6;
  if (direction === 'cooling') return toC > fromC + 1e-6;
  return false;
}

export const COMMON_AQUATUNER_COOLANTS = [
  'SuperCoolant',
  'NuclearWaste',
  'Water',
  'DirtyWater',
  'SaltWater',
  'Brine',
  'Ethanol',
  'Naphtha',
  'Petroleum',
  'CrudeOil',
  'LiquidHydrogen',
  'LiquidOxygen',
  'LiquidMethane',
  'LiquidCarbonDioxide',
  'LiquidSulfur',
] as const;

export type CommonAquatunerCoolantId = typeof COMMON_AQUATUNER_COOLANTS[number];

const PREFERRED_THERMO_REGULATOR_GASES = [
  'Oxygen',
  'ContaminatedOxygen',
  'Hydrogen',
  'Methane',
  'CarbonDioxide',
  'ChlorineGas',
  'Steam',
  'SourGas',
  'EthanolGas',
  'SuperCoolantGas',
] as const;

/**
 * AirConditioner normally receives gas through a conduit and does not restrict
 * the element. Keep common gases first, then retain every public gas from the
 * current game dump so exotic high-temperature loops remain representable.
 */
export const THERMO_REGULATOR_GASES: readonly string[] = Object.freeze([
  ...PREFERRED_THERMO_REGULATOR_GASES.filter((id) => (
    materialById.get(id)?.state === 'Gas' && isPublicMaterialId(id)
  )),
  ...(materialsRaw as ThermalMaterial[])
    .filter((material) => material.state === 'Gas'
      && isPublicMaterialId(material.id)
      && !PREFERRED_THERMO_REGULATOR_GASES.includes(material.id as typeof PREFERRED_THERMO_REGULATOR_GASES[number]))
    .map((material) => material.id)
    .sort((left, right) => left.localeCompare(right)),
]);

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));
const safeDiv = (a: number, b: number): number => (Math.abs(b) > 1e-9 ? a / b : 0);
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function kelvinToCelsius(kelvin: number | null | undefined): number | null {
  return kelvin == null ? null : kelvin - KELVIN_OFFSET;
}

export function thermalMaterial(materialId: string): ThermalMaterial | undefined {
  const direct = materialById.get(materialId);
  if (direct) return direct;
  const primaryElementId = fixedItemPrimaryElementId(materialId);
  return primaryElementId ? materialById.get(primaryElementId) : undefined;
}

export function canTemperatureChangeMaterial(materialId: string): boolean {
  const shc = thermalMaterial(materialId)?.specificHeatCapacity;
  return typeof shc === 'number' && Number.isFinite(shc) && shc > 0;
}

export interface MaterialTemperatureRange {
  minC: number | null;
  maxC: number | null;
}

export function materialTemperatureRangeC(materialId: string): MaterialTemperatureRange {
  const material = thermalMaterial(materialId);
  const minPhaseC = kelvinToCelsius(material?.lowTemp ?? null);
  const maxPhaseC = kelvinToCelsius(material?.highTemp ?? null);
  return {
    minC: material?.lowTempTransitionTarget && minPhaseC != null
      ? phaseChangeTriggerTemperature(minPhaseC, false)
      : null,
    maxC: material?.highTempTransitionTarget && maxPhaseC != null
      ? phaseChangeTriggerTemperature(maxPhaseC, true)
      : null,
  };
}

export function clampMaterialTemperatureC(materialId: string, temperatureC: number | undefined): number | undefined {
  if (!Number.isFinite(temperatureC)) return undefined;
  const range = materialTemperatureRangeC(materialId);
  let next = temperatureC!;
  if (range.minC != null) next = Math.max(next, range.minC);
  if (range.maxC != null) next = Math.min(next, range.maxC);
  return next;
}

export function hasTemperatureChangeFromC(config: TemperatureChangeNodeConfig | undefined): boolean {
  return finite(config?.fromC);
}

export function hasTemperatureChangeToC(config: TemperatureChangeNodeConfig | undefined): boolean {
  return finite(config?.toC);
}

export function hasCompleteTemperatureChange(config: TemperatureChangeNodeConfig | undefined): boolean {
  return hasTemperatureChangeFromC(config) && hasTemperatureChangeToC(config);
}

export function hasTransitionFromC(config: TransitionNodeConfig | undefined): boolean {
  return config?.fromCMode !== 'fromHeat' && finite(config?.fromC);
}

export function hasTransitionPhaseC(config: TransitionNodeConfig | undefined): boolean {
  return config?.phaseCMode !== 'fromHeat' && finite(config?.phaseC);
}

export function hasCompleteTransitionTemperature(config: TransitionNodeConfig | undefined): boolean {
  return hasTransitionFromC(config) && hasTransitionPhaseC(config);
}

export function hasEffectiveTransitionPhaseC(processId: string, config: TransitionNodeConfig | undefined): boolean {
  if (config?.phaseCMode === 'fromHeat') return false;
  return hasTransitionPhaseC(config) || transitionForProcessId(processId)?.temp != null;
}

export function hasCompleteEffectiveTransitionTemperature(processId: string, config: TransitionNodeConfig | undefined): boolean {
  return hasTransitionFromC(config) && hasEffectiveTransitionPhaseC(processId, config);
}

const tempLabel = (value: number) => `${Math.round(value * 10) / 10}°C`;

export function materialTemperatureRangeLabel(materialId: string): string {
  const { minC, maxC } = materialTemperatureRangeC(materialId);
  if (minC != null && maxC != null) return `${tempLabel(minC)} - ${tempLabel(maxC)}`;
  if (minC != null) return `>= ${tempLabel(minC)}`;
  if (maxC != null) return `<= ${tempLabel(maxC)}`;
  return '无相变限制';
}

export const THERMAL_MATERIAL_IDS = [
  ...(materialsRaw as ThermalMaterial[])
    .filter((m) => canTemperatureChangeMaterial(m.id))
    .map((m) => m.id),
  ...ITEM_PHASE_ITEM_IDS.filter((id) => fixedItemPrimaryElementId(id) && canTemperatureChangeMaterial(id)),
];

export function specificHeatCapacityOf(materialId: string): number {
  const shc = thermalMaterial(materialId)?.specificHeatCapacity;
  if (shc == null || shc <= 0) throw new Error(`Missing positive specific heat capacity for ${materialId}`);
  return shc;
}

export function metalRefineryCoolantHeatKDTU(config: { productMaterialId: string; productAmountKg: number }): number {
  const material = thermalMaterial(config.productMaterialId);
  const shc = specificHeatCapacityOf(config.productMaterialId);
  if (material?.highTemp == null) throw new Error(`Missing high temperature for ${config.productMaterialId}`);
  return Math.max(0, (material.highTemp - METAL_REFINERY.outputTemperatureK) * config.productAmountKg * shc * METAL_REFINERY.coolantHeatFraction);
}

export function metalRefineryCoolantHeatKDTUPerS(config: { productMaterialId: string; productAmountKg: number; recipeSeconds?: number }): number {
  const seconds = config.recipeSeconds ?? METAL_REFINERY.recipeSeconds;
  return seconds > 0 ? metalRefineryCoolantHeatKDTU(config) / seconds : 0;
}

export interface TemperatureChangeHeatConfig {
  materialId: string;
  flowGs: number;
  fromC: number;
  toC: number;
}

/** Positive value means heat is released by cooling the material. */
export function heatReleasedByTemperatureChangeKDTUPerS(cfg: TemperatureChangeHeatConfig): number {
  return (cfg.flowGs / 1000) * specificHeatCapacityOf(cfg.materialId) * (cfg.fromC - cfg.toC);
}

export type TemperatureChangeDirection = 'heating' | 'cooling' | 'stable';

export interface TemperatureStep {
  kind: 'temperature';
  materialId: string;
  materialName: string;
  flowGs: number;
  fromC: number;
  toC: number;
  specificHeatCapacity: number;
  heatReleasedKDTUPerS: number;
}

export interface TemperaturePhaseStep {
  kind: 'phase';
  materialId: string;
  materialName: string;
  flowGs: number;
  triggerC: number;
  direction: 'heating' | 'cooling';
  outputs: TemperatureChangeOutput[];
}

export type TemperatureChangeStep = TemperatureStep | TemperaturePhaseStep;

export interface TemperatureChangeOutput {
  materialId: string;
  materialName: string;
  flowGs: number;
  temperatureC: number;
}

export interface TemperatureChangePlanConfig {
  materialId: string;
  flowGs: number;
  fromC: number;
  toC: number;
  /** Pending inverse calculations use single-phase mode only until the missing temperature is known. */
  phaseChangeMode?: 'auto' | 'single-phase';
}

export interface TemperatureChangePlan {
  inputMaterialId: string;
  inputMaterialName: string;
  inputFlowGs: number;
  fromC: number;
  toC: number;
  direction: TemperatureChangeDirection;
  outputMaterialId: string;
  outputMaterialName: string;
  outputFlowGs: number;
  outputs: TemperatureChangeOutput[];
  steps: TemperatureChangeStep[];
  phaseChanged: boolean;
  totalHeatReleasedKDTUPerS: number;
  heatProducedKDTUPerS: number;
  heatConsumedKDTUPerS: number;
  warnings: string[];
  errors: string[];
}

function addTemperatureStep(
  steps: TemperatureChangeStep[],
  materialId: string,
  flowGs: number,
  fromC: number,
  toC: number,
): void {
  if (flowGs <= 0 || Math.abs(fromC - toC) <= 1e-9) return;
  const specificHeatCapacity = specificHeatCapacityOf(materialId);
  steps.push({
    kind: 'temperature',
    materialId,
    materialName: nameOf(materialId),
    flowGs,
    fromC,
    toC,
    specificHeatCapacity,
    heatReleasedKDTUPerS: (flowGs / 1000) * specificHeatCapacity * (fromC - toC),
  });
}

const TEMPERATURE_EPSILON_C = 1e-9;
const MAX_AUTOMATIC_PHASE_DEPTH = 64;

function naturalTemperatureTransitions(materialId: string): Transition[] {
  return transitionsTo(materialId).filter((transition) => (
    transition.kind === 'phase'
    && transition.temp != null
    && transition.toId !== transition.fromId
  ));
}

function transitionOutputsAtFlow(transition: Transition, flowGs: number, temperatureC: number): TemperatureChangeOutput[] {
  const fraction = transition.secondaryId ? (transition.secondaryFraction ?? 0) : 0;
  const outputs = transition.outputRates
    ? transition.outputRates
    : [
        { materialId: transition.toId, rate: 1 - fraction },
        ...(transition.secondaryId && fraction > 0 ? [{ materialId: transition.secondaryId, rate: fraction }] : []),
      ];
  return outputs
    .filter((output) => output.rate > 0)
    .map((output) => ({
      materialId: output.materialId,
      materialName: nameOf(output.materialId),
      flowGs: flowGs * output.rate,
      temperatureC,
    }));
}

function unstableTransitionAt(materialId: string, temperatureC: number): Transition | undefined {
  return naturalTemperatureTransitions(materialId).find((transition) => {
    const phasePointC = kelvinToCelsius(transition.temp ?? null);
    return phasePointC != null
      && isBeyondPhaseChangeTrigger(temperatureC, phasePointC, transition.over);
  });
}

function crossedTransition(
  materialId: string,
  fromC: number,
  toC: number,
  direction: TemperatureChangeDirection,
): Transition | undefined {
  if (direction === 'stable') return undefined;
  const candidates = naturalTemperatureTransitions(materialId)
    .filter((transition) => {
      const phasePointC = kelvinToCelsius(transition.temp ?? null);
      if (phasePointC == null) return false;
      const triggerC = transitionTriggerTemperatureC(transition);
      return direction === 'heating'
        ? transition.over
          && triggerC >= fromC - TEMPERATURE_EPSILON_C
          && isBeyondPhaseChangeTrigger(toC, phasePointC, true)
        : !transition.over
          && triggerC <= fromC + TEMPERATURE_EPSILON_C
          && isBeyondPhaseChangeTrigger(toC, phasePointC, false);
    })
    .sort((left, right) => {
      const delta = transitionTriggerTemperatureC(left) - transitionTriggerTemperatureC(right);
      return direction === 'heating' ? delta : -delta;
    });
  return candidates[0];
}

/**
 * Build the complete sensible-heat ledger between two manually selected
 * temperatures. Natural phase changes are followed automatically; ONI has no
 * latent heat, so a phase event only changes the material/flow branches whose
 * subsequent sensible heat uses the product's heat capacity.
 */
export function temperatureChangePlan(config: TemperatureChangePlanConfig): TemperatureChangePlan {
  const inputFlowGs = Math.max(0, config.flowGs);
  const fromC = config.fromC;
  const toC = config.toC;
  const direction: TemperatureChangeDirection = toC > fromC
    ? 'heating'
    : toC < fromC
      ? 'cooling'
      : 'stable';
  const steps: TemperatureChangeStep[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!thermalMaterial(config.materialId)) throw new Error(`Unknown thermal material ${config.materialId}`);

  const outputByMaterial = new Map<string, TemperatureChangeOutput>();
  const addOutput = (materialId: string, flowGs: number) => {
    const existing = outputByMaterial.get(materialId);
    outputByMaterial.set(materialId, {
      materialId,
      materialName: nameOf(materialId),
      flowGs: (existing?.flowGs ?? 0) + flowGs,
      temperatureC: toC,
    });
  };

  if (config.phaseChangeMode === 'single-phase') {
    if (direction !== 'stable') addTemperatureStep(steps, config.materialId, inputFlowGs, fromC, toC);
    addOutput(config.materialId, inputFlowGs);
  } else {
    const walk = (
      materialId: string,
      flowGs: number,
      currentC: number,
      depth: number,
      trail: ReadonlySet<string>,
      inputState: boolean,
    ): void => {
      if (flowGs <= 0) return;
      if (depth >= MAX_AUTOMATIC_PHASE_DEPTH) {
        warnings.push(`自动相变链超过 ${MAX_AUTOMATIC_PHASE_DEPTH} 步，已停止继续转换 ${nameOf(materialId)}`);
        if (Math.abs(currentC - toC) > TEMPERATURE_EPSILON_C && canTemperatureChangeMaterial(materialId)) {
          addTemperatureStep(steps, materialId, flowGs, currentC, toC);
        }
        addOutput(materialId, flowGs);
        return;
      }

      const unstable = unstableTransitionAt(materialId, currentC);
      const transition = unstable ?? crossedTransition(materialId, currentC, toC, direction);
      if (!transition) {
        if (Math.abs(currentC - toC) > TEMPERATURE_EPSILON_C && canTemperatureChangeMaterial(materialId)) {
          addTemperatureStep(steps, materialId, flowGs, currentC, toC);
        }
        addOutput(materialId, flowGs);
        return;
      }

      const phaseC = unstable ? currentC : transitionTriggerTemperatureC(transition);
      const transitionDirection = transition.over ? 'heating' : 'cooling';
      const trailKey = `${transition.fromId}>${transition.toId}|${transitionDirection}|${Math.round(phaseC * 1e6)}`;
      if (trail.has(trailKey)) {
        warnings.push(`检测到循环相变 ${nameOf(transition.fromId)} → ${nameOf(transition.toId)}，已停止自动转换`);
        if (Math.abs(currentC - toC) > TEMPERATURE_EPSILON_C && canTemperatureChangeMaterial(materialId)) {
          addTemperatureStep(steps, materialId, flowGs, currentC, toC);
        }
        addOutput(materialId, flowGs);
        return;
      }

      if (!unstable && Math.abs(currentC - phaseC) > TEMPERATURE_EPSILON_C) {
        addTemperatureStep(steps, materialId, flowGs, currentC, phaseC);
      }
      const phaseOutputs = transitionOutputsAtFlow(transition, flowGs, phaseC);
      steps.push({
        kind: 'phase',
        materialId,
        materialName: nameOf(materialId),
        flowGs,
        triggerC: phaseC,
        direction: transitionDirection,
        outputs: phaseOutputs,
      });
      if (unstable && inputState) {
        warnings.push(`${nameOf(materialId)}在 ${Math.round(currentC * 100) / 100}°C 已超出稳定范围，节点入口将立即相变为 ${phaseOutputs.map((output) => output.materialName).join(' + ')}`);
      }
      const nextTrail = new Set(trail);
      nextTrail.add(trailKey);
      for (const output of phaseOutputs) {
        walk(output.materialId, output.flowGs, phaseC, depth + 1, nextTrail, false);
      }
    };

    walk(config.materialId, inputFlowGs, fromC, 0, new Set(), true);
  }

  const totalHeatReleasedKDTUPerS = steps.reduce((sum, step) => (
    step.kind === 'temperature' ? sum + step.heatReleasedKDTUPerS : sum
  ), 0);
  const outputs = [...outputByMaterial.values()];
  const primaryOutput = outputs[0] ?? {
    materialId: config.materialId,
    materialName: nameOf(config.materialId),
    flowGs: 0,
    temperatureC: toC,
  };

  return {
    inputMaterialId: config.materialId,
    inputMaterialName: nameOf(config.materialId),
    inputFlowGs,
    fromC,
    toC,
    direction,
    outputMaterialId: primaryOutput.materialId,
    outputMaterialName: primaryOutput.materialName,
    outputFlowGs: outputs.reduce((sum, output) => sum + output.flowGs, 0),
    outputs,
    steps,
    phaseChanged: steps.some((step) => step.kind === 'phase'),
    totalHeatReleasedKDTUPerS,
    heatProducedKDTUPerS: Math.max(0, totalHeatReleasedKDTUPerS),
    heatConsumedKDTUPerS: Math.max(0, -totalHeatReleasedKDTUPerS),
    warnings,
    errors,
  };
}

export interface TemperatureChangeHeatSolveConfig {
  /** Omitted means the legacy process, whose historical automatic-phase semantics are preserved. */
  processId?: string;
  materialId: string;
  flowGs: number;
  knownSide: TemperatureChangeKnownTemperatureSide;
  knownC: number;
  /** Signed heat released by the material: positive = release, negative = absorption. */
  heatReleasedKDTUPerS: number;
}

export interface TemperatureChangeHeatSolveResult {
  solvedC?: number;
  plan?: TemperatureChangePlan;
  error?: string;
}

/**
 * Invert the sensible heat path. Explicit Heating/Cooling nodes preserve the
 * selected material identity; omitting processId keeps the legacy automatic
 * phase behavior for old canvas files.
 */
export function solveTemperatureChangeFromHeat(
  config: TemperatureChangeHeatSolveConfig,
): TemperatureChangeHeatSolveResult {
  const flowGs = Math.max(0, config.flowGs);
  const knownC = config.knownC;
  const target = config.heatReleasedKDTUPerS;
  if (flowGs <= 1e-9) return { error: '物质流量为 0，无法根据热量反推温度' };
  if (!Number.isFinite(knownC) || !Number.isFinite(target)) return { error: '缺少可用温度或热量，无法反推温度' };

  const singlePhase = temperatureChangeProcessDirection(config.processId) !== 'legacy'
    && config.processId != null;
  const planAt = (unknownC: number): TemperatureChangePlan => temperatureChangePlan({
    materialId: config.materialId,
    flowGs,
    fromC: config.knownSide === 'input' ? knownC : unknownC,
    toC: config.knownSide === 'input' ? unknownC : knownC,
    phaseChangeMode: singlePhase ? 'single-phase' : 'auto',
  });
  const residualAt = (unknownC: number): { residual: number; plan: TemperatureChangePlan } => {
    const plan = planAt(unknownC);
    return { residual: plan.totalHeatReleasedKDTUPerS - target, plan };
  };
  const tolerance = Math.max(1e-8, Math.abs(target) * 1e-9);
  if (Math.abs(target) <= tolerance) {
    const plan = planAt(knownC);
    return { solvedC: knownC, plan };
  }

  // Solving the output: heating (negative target) moves upward, cooling moves
  // downward. Solving the input has the opposite temperature/heat relation.
  const sign = config.knownSide === 'input'
    ? (target > 0 ? -1 : 1)
    : (target > 0 ? 1 : -1);
  const minimumC = -KELVIN_OFFSET;
  const maximumC = Math.max(10_000, knownC + 10_000);
  let leftC = knownC;
  let left = residualAt(leftC);
  let rightC = knownC;
  let right = left;
  let stepC = 1;
  let bracketed = false;
  for (let i = 0; i < 64; i++) {
    rightC = clamp(knownC + sign * stepC, minimumC, maximumC);
    right = residualAt(rightC);
    if (Math.abs(right.residual) <= tolerance || left.residual * right.residual <= 0) {
      bracketed = true;
      break;
    }
    if (rightC === minimumC || rightC === maximumC) break;
    stepC *= 2;
  }
  if (!bracketed) return { error: '现有热量超出可反推的温度范围' };
  if (Math.abs(right.residual) <= tolerance) return { solvedC: rightC, plan: right.plan };

  let lowC = Math.min(leftC, rightC);
  let highC = Math.max(leftC, rightC);
  let low = residualAt(lowC);
  let bestC = Math.abs(low.residual) <= Math.abs(right.residual) ? lowC : rightC;
  let best = Math.abs(low.residual) <= Math.abs(right.residual) ? low : right;
  for (let i = 0; i < 96; i++) {
    const midC = (lowC + highC) / 2;
    const mid = residualAt(midC);
    if (Math.abs(mid.residual) < Math.abs(best.residual)) {
      bestC = midC;
      best = mid;
    }
    if (Math.abs(mid.residual) <= tolerance || highC - lowC <= 1e-9) break;
    if (low.residual * mid.residual <= 0) {
      highC = midC;
    } else {
      lowC = midC;
      low = mid;
    }
  }
  return { solvedC: bestC, plan: best.plan };
}

export interface AquatunerCoolantStats {
  coolantId: string;
  coolantName: string;
  specificHeatCapacity: number;
  thermalConductivity: number | null;
  freezeC: number | null;
  boilC: number | null;
  flowKgS: number;
  heatMovedKDTUPerS: number;
  powerW: number;
  dtuPerJ: number;
  powerPerKDTUPerS: number;
}

export function aquatunerCoolantStats(coolantId: string, flowKgS: number = AQUATUNER.maxLiquidFlowKgS): AquatunerCoolantStats {
  const m = thermalMaterial(coolantId);
  if (!m) throw new Error(`Unknown coolant material ${coolantId}`);
  const specificHeatCapacity = specificHeatCapacityOf(coolantId);
  const clampedFlowKgS = Math.max(0, flowKgS);
  const heatMovedKDTUPerS = specificHeatCapacity * AQUATUNER.temperatureDeltaC * clampedFlowKgS;
  const powerW = AQUATUNER.powerW * (clampedFlowKgS / AQUATUNER.maxLiquidFlowKgS);
  const fullPipeHeatKDTUPerS = specificHeatCapacity * AQUATUNER.temperatureDeltaC * AQUATUNER.maxLiquidFlowKgS;
  return {
    coolantId,
    coolantName: nameOf(coolantId),
    specificHeatCapacity,
    thermalConductivity: m.thermalConductivity ?? null,
    freezeC: kelvinToCelsius(m.lowTemp ?? null),
    boilC: kelvinToCelsius(m.highTemp ?? null),
    flowKgS: clampedFlowKgS,
    heatMovedKDTUPerS,
    powerW,
    dtuPerJ: safeDiv(fullPipeHeatKDTUPerS * 1000, AQUATUNER.powerW),
    powerPerKDTUPerS: safeDiv(AQUATUNER.powerW, fullPipeHeatKDTUPerS),
  };
}

export interface SteamTurbineConfig {
  steamTempC?: number;
  openInlets?: number;
  steamFlowKgS?: number;
}

export interface SteamTurbineStats {
  steamTempC: number;
  openInlets: number;
  steamFlowKgS: number;
  steamFlowGs: number;
  waterOutGs: number;
  heatAbsorbedKDTUPerS: number;
  powerW: number;
  turbineHeatKDTUPerS: number;
  netHeatDeletedKDTUPerS: number;
  active: boolean;
  powerCapped: boolean;
}

export function steamTurbineStats(config: SteamTurbineConfig = {}): SteamTurbineStats {
  const steamTempC = config.steamTempC ?? STEAM_TURBINE.idealSteamTempC;
  const openInlets = Math.round(clamp(config.openInlets ?? STEAM_TURBINE.maxInlets, 0, STEAM_TURBINE.maxInlets));
  const requestedSteamFlowKgS = Math.max(0, config.steamFlowKgS ?? openInlets * STEAM_TURBINE.steamFlowKgSPerInlet);
  const active = steamTempC >= STEAM_TURBINE.minActiveSteamTempC && requestedSteamFlowKgS > 0;
  // 游戏在入口蒸汽低于 125°C 时停机，不消耗蒸汽，也不产生水、热量或电力。
  // 对外暴露有效流量而不是铭牌容量，避免低温节点在计算图里继续进行物质转换。
  const steamFlowKgS = active ? requestedSteamFlowKgS : 0;
  const steamDeltaC = Math.max(0, steamTempC - STEAM_TURBINE.outputWaterTempC);
  const steamShc = specificHeatCapacityOf(STEAM_TURBINE.steamMaterialId);
  const heatAbsorbedKDTUPerS = active ? steamFlowKgS * steamShc * steamDeltaC : 0;
  const powerScaleByTemp = safeDiv(steamDeltaC, STEAM_TURBINE.idealSteamTempC - STEAM_TURBINE.outputWaterTempC);
  const powerScaleByMass = safeDiv(steamFlowKgS, STEAM_TURBINE.maxSteamFlowKgS);
  const rawPowerW = active ? STEAM_TURBINE.maxPowerW * powerScaleByTemp * powerScaleByMass : 0;
  // 单入口时每 tick 只能吸入 0.08 kg 蒸汽，低于一次转换所需的 0.1 kg；
  // 因此会隔 tick 工作，长期平均功率只能达到全机上限的一半。热量删除仍按
  // 0.4 kg/s 计算，不随这个电力封顶一起减半。
  const inletPowerCapW = openInlets === 1 ? STEAM_TURBINE.maxPowerW / 2 : STEAM_TURBINE.maxPowerW;
  const powerW = Math.min(inletPowerCapW, rawPowerW);
  const turbineHeatKDTUPerS = active
    ? heatAbsorbedKDTUPerS * STEAM_TURBINE.wasteHeatFraction + STEAM_TURBINE.selfHeatKDTUPerS
    : 0;

  return {
    steamTempC,
    openInlets,
    steamFlowKgS,
    steamFlowGs: steamFlowKgS * 1000,
    waterOutGs: steamFlowKgS * 1000,
    heatAbsorbedKDTUPerS,
    powerW,
    turbineHeatKDTUPerS,
    netHeatDeletedKDTUPerS: heatAbsorbedKDTUPerS - turbineHeatKDTUPerS,
    active,
    powerCapped: rawPowerW >= inletPowerCapW,
  };
}

export interface SteamTurbineAquatunerComboConfig extends SteamTurbineConfig {
  coolantId?: string;
}

export interface SteamTurbineAquatunerComboStats {
  coolant: AquatunerCoolantStats;
  turbine: SteamTurbineStats;
  coolingLoadKDTUPerS: number;
  requiredAquatunerUtilization: number;
  requiredCoolantFlowKgS: number;
  aquatunerPowerW: number;
  externalHeatKDTUPerS: number;
  grossPowerW: number;
  netPowerW: number;
  grossPowerPerExternalHeat: number;
  netPowerPerExternalHeat: number;
  netPowerPerTurbineHeat: number;
}

export function steamTurbineAquatunerComboStats(
  config: SteamTurbineAquatunerComboConfig = {},
): SteamTurbineAquatunerComboStats {
  const coolant = aquatunerCoolantStats(config.coolantId ?? 'SuperCoolant');
  const turbine = steamTurbineStats(config);
  const coolingLoadKDTUPerS = turbine.turbineHeatKDTUPerS;
  const requiredAquatunerUtilization = safeDiv(coolingLoadKDTUPerS, coolant.heatMovedKDTUPerS);
  const requiredCoolantFlowKgS = requiredAquatunerUtilization * AQUATUNER.maxLiquidFlowKgS;
  const aquatunerPowerW = coolingLoadKDTUPerS * coolant.powerPerKDTUPerS;
  const externalHeatKDTUPerS = turbine.netHeatDeletedKDTUPerS;
  const grossPowerW = turbine.powerW;
  const netPowerW = grossPowerW - aquatunerPowerW;

  return {
    coolant,
    turbine,
    coolingLoadKDTUPerS,
    requiredAquatunerUtilization,
    requiredCoolantFlowKgS,
    aquatunerPowerW,
    externalHeatKDTUPerS,
    grossPowerW,
    netPowerW,
    grossPowerPerExternalHeat: safeDiv(grossPowerW, externalHeatKDTUPerS),
    netPowerPerExternalHeat: safeDiv(netPowerW, externalHeatKDTUPerS),
    netPowerPerTurbineHeat: safeDiv(netPowerW, turbine.heatAbsorbedKDTUPerS),
  };
}

export function commonCoolantComboStats(config: SteamTurbineConfig = {}): SteamTurbineAquatunerComboStats[] {
  return COMMON_AQUATUNER_COOLANTS.map((coolantId) => steamTurbineAquatunerComboStats({ ...config, coolantId }));
}

export interface ElectricHeaterStats {
  id: string;
  mode: Required<LiquidTepidizerNodeConfig>['mode'];
  powerW: number;
  heatKDTUPerS: number;
  environmentHeatKDTUPerS: number;
  buildingHeatKDTUPerS: number;
  dtuPerJ: number;
  targetTempC: number;
  overheatTempC: number;
}

export const DEFAULT_LIQUID_TEPIDIZER_NODE_CONFIG: Required<LiquidTepidizerNodeConfig> = {
  mode: 'normal',
};

export function normalizeLiquidTepidizerNodeConfig(config: LiquidTepidizerNodeConfig = {}): Required<LiquidTepidizerNodeConfig> {
  return { mode: config.mode === 'turbo' ? 'turbo' : 'normal' };
}

export function liquidTepidizerStats(config: LiquidTepidizerNodeConfig = {}): ElectricHeaterStats {
  const cfg = normalizeLiquidTepidizerNodeConfig(config);
  const mode = LIQUID_TEPIDIZER.modes[cfg.mode];
  return {
    id: LIQUID_TEPIDIZER.id,
    mode: cfg.mode,
    powerW: mode.powerW,
    heatKDTUPerS: mode.heatKDTUPerS,
    environmentHeatKDTUPerS: mode.environmentHeatKDTUPerS,
    buildingHeatKDTUPerS: mode.buildingHeatKDTUPerS,
    dtuPerJ: safeDiv(mode.heatKDTUPerS * 1000, mode.powerW),
    targetTempC: LIQUID_TEPIDIZER.targetTempC,
    overheatTempC: LIQUID_TEPIDIZER.overheatTempC,
  };
}

export interface LiquidTepidizerNodePorts {
  inputs: ThermalNodePort[];
  outputs: ThermalNodePort[];
  meta: {
    config: Required<LiquidTepidizerNodeConfig>;
    heater: ElectricHeaterStats;
    powerW: number;
  };
}

export function liquidTepidizerNodePorts(config: LiquidTepidizerNodeConfig = {}): LiquidTepidizerNodePorts {
  const cfg = normalizeLiquidTepidizerNodeConfig(config);
  const heater = liquidTepidizerStats(cfg);
  return {
    inputs: [],
    outputs: [{ materialId: 'Heat', rate: heater.heatKDTUPerS }],
    meta: { config: cfg, heater, powerW: heater.powerW },
  };
}

export const DEFAULT_STEAM_TURBINE_NODE_CONFIG: Required<SteamTurbineNodeConfig> = {
  steamTempC: STEAM_TURBINE.idealSteamTempC,
  openInlets: STEAM_TURBINE.maxInlets,
  steamTempEditedAt: 0,
};

export interface ThermalNodePort {
  materialId: string;
  rate: number;
  itemMaterial?: ItemMaterialBinding;
  /** 热账关系已存在，但当前温度信息不足，数值留给热量方程求解。 */
  pending?: boolean;
}

export interface SteamTurbineNodePorts {
  inputs: ThermalNodePort[];
  outputs: ThermalNodePort[];
  meta: {
    config: Required<SteamTurbineNodeConfig>;
    turbine: SteamTurbineStats;
    heatInputKDTUPerS: number;
    powerInputW: number;
    powerOutputW: number;
  };
}

export function normalizeSteamTurbineNodeConfig(config: SteamTurbineNodeConfig = {}): Required<SteamTurbineNodeConfig> {
  return {
    steamTempC: Number.isFinite(config.steamTempC) ? clamp(config.steamTempC!, 0, 1000) : DEFAULT_STEAM_TURBINE_NODE_CONFIG.steamTempC,
    openInlets: Math.round(clamp(config.openInlets ?? DEFAULT_STEAM_TURBINE_NODE_CONFIG.openInlets, 1, STEAM_TURBINE.maxInlets)),
    steamTempEditedAt: Number.isFinite(config.steamTempEditedAt) ? Math.max(0, config.steamTempEditedAt!) : DEFAULT_STEAM_TURBINE_NODE_CONFIG.steamTempEditedAt,
  };
}

export function steamTurbineNodePorts(config: SteamTurbineNodeConfig = {}): SteamTurbineNodePorts {
  const cfg = normalizeSteamTurbineNodeConfig(config);
  const turbine = steamTurbineStats({ steamTempC: cfg.steamTempC, openInlets: cfg.openInlets });
  return {
    inputs: turbine.active ? [{ materialId: 'Steam', rate: turbine.steamFlowGs }] : [],
    outputs: turbine.active ? [
      { materialId: 'Water', rate: turbine.waterOutGs },
      ...(turbine.turbineHeatKDTUPerS > 0 ? [{ materialId: 'Heat', rate: turbine.turbineHeatKDTUPerS }] : []),
    ] : [],
    meta: {
      config: cfg,
      turbine,
      heatInputKDTUPerS: turbine.heatAbsorbedKDTUPerS,
      powerInputW: 0,
      powerOutputW: turbine.powerW,
    },
  };
}

export interface ThermalConditionerFluidStats {
  coolantId: string;
  coolantName: string;
  specificHeatCapacity: number;
  thermalConductivity: number | null;
  freezeC: number | null;
  boilC: number | null;
  phaseChangeTriggerC: number | null;
  flowKgS: number;
  inputTemperatureC: number;
  outputTemperatureC: number;
  effectiveTemperatureDeltaC: number;
  heatMovedKDTUPerS: number;
  fullPipeHeatKDTUPerS: number;
  activeFraction: number;
  powerW: number;
  nameplatePowerW: number;
  dtuPerJ: number;
  powerPerKDTUPerS: number;
  phaseChangeRisk: boolean;
}

export function defaultHeatTransferNodeConfig(
  entityId: string = AQUATUNER.id,
): Required<HeatTransferNodeConfig> {
  const spec = thermalConditionerSpec(entityId);
  return {
    coolantId: spec.defaultCoolantId,
    flowKgS: spec.maxFlowKgS,
    inputTemperatureC: spec.defaultInputTemperatureC,
    packetMode: 'full',
    heatMode: 'normal',
  };
}

export const DEFAULT_HEAT_TRANSFER_NODE_CONFIG: Required<HeatTransferNodeConfig> = Object.freeze(
  defaultHeatTransferNodeConfig(AQUATUNER.id),
);

export const DEFAULT_THERMO_REGULATOR_NODE_CONFIG: Required<HeatTransferNodeConfig> = Object.freeze(
  defaultHeatTransferNodeConfig(THERMO_REGULATOR.id),
);

export interface HeatTransferNodePorts {
  inputs: ThermalNodePort[];
  outputs: ThermalNodePort[];
  meta: {
    config: Required<HeatTransferNodeConfig>;
    spec: ThermalConditionerSpec;
    coolant: ThermalConditionerFluidStats;
    heatMovedKDTUPerS: number;
    powerW: number;
  };
}

export function normalizeHeatTransferNodeConfig(
  config: HeatTransferNodeConfig = {},
  entityId: string = AQUATUNER.id,
): Required<HeatTransferNodeConfig> {
  const spec = thermalConditionerSpec(entityId);
  const defaults = defaultHeatTransferNodeConfig(spec.entityId);
  const requestedMaterial = materialById.get(config.coolantId ?? '');
  const coolantId = requestedMaterial?.state === spec.phase
    && finite(requestedMaterial.specificHeatCapacity)
    && requestedMaterial.specificHeatCapacity! > 0
    && isPublicMaterialId(requestedMaterial.id)
    ? requestedMaterial.id
    : defaults.coolantId;
  return {
    coolantId,
    flowKgS: Number.isFinite(config.flowKgS)
      ? clamp(config.flowKgS!, 0, spec.maxFlowKgS)
      : defaults.flowKgS,
    inputTemperatureC: Number.isFinite(config.inputTemperatureC)
      ? clamp(config.inputTemperatureC!, spec.minimumOutputTemperatureK - KELVIN_OFFSET, 10000)
      : defaults.inputTemperatureC,
    packetMode: spec.entityId === THERMO_REGULATOR.id && config.packetMode === 'continuous'
      ? 'continuous'
      : defaults.packetMode,
    heatMode: config.heatMode === 'ignore' ? 'ignore' : defaults.heatMode,
  };
}

export function thermalConditionerFluidStats(
  entityId: string,
  config: HeatTransferNodeConfig = {},
): ThermalConditionerFluidStats {
  const spec = thermalConditionerSpec(entityId);
  const cfg = normalizeHeatTransferNodeConfig(config, spec.entityId);
  const material = thermalMaterial(cfg.coolantId);
  if (!material) throw new Error(`Unknown thermal conditioner fluid ${cfg.coolantId}`);
  const inputTemperatureK = cfg.inputTemperatureC + KELVIN_OFFSET;
  const outputTemperatureK = Math.max(
    spec.minimumOutputTemperatureK,
    inputTemperatureK - spec.temperatureDeltaC,
  );
  const outputTemperatureC = outputTemperatureK - KELVIN_OFFSET;
  const effectiveTemperatureDeltaC = Math.max(0, inputTemperatureK - outputTemperatureK);
  const specificHeatCapacity = specificHeatCapacityOf(cfg.coolantId);
  const heatMovedKDTUPerS = specificHeatCapacity * effectiveTemperatureDeltaC * cfg.flowKgS;
  const fullPipeHeatKDTUPerS = specificHeatCapacity * effectiveTemperatureDeltaC * spec.maxFlowKgS;
  const activeFraction = cfg.flowKgS <= 0
    ? 0
    : cfg.packetMode === 'continuous'
      ? 1
      : safeDiv(cfg.flowKgS, spec.maxFlowKgS);
  const powerW = spec.powerW * activeFraction;
  const lowPhaseC = kelvinToCelsius(material.lowTemp ?? null);
  const phaseChangeTriggerC = material.lowTempTransitionTarget && lowPhaseC != null
    ? phaseChangeTriggerTemperature(lowPhaseC, false)
    : null;
  return {
    coolantId: cfg.coolantId,
    coolantName: nameOf(cfg.coolantId),
    specificHeatCapacity,
    thermalConductivity: material.thermalConductivity ?? null,
    freezeC: lowPhaseC,
    boilC: kelvinToCelsius(material.highTemp ?? null),
    phaseChangeTriggerC,
    flowKgS: cfg.flowKgS,
    inputTemperatureC: cfg.inputTemperatureC,
    outputTemperatureC,
    effectiveTemperatureDeltaC,
    heatMovedKDTUPerS,
    fullPipeHeatKDTUPerS,
    activeFraction,
    powerW,
    nameplatePowerW: spec.powerW,
    dtuPerJ: safeDiv(heatMovedKDTUPerS * 1000, powerW),
    powerPerKDTUPerS: safeDiv(powerW, heatMovedKDTUPerS),
    phaseChangeRisk: phaseChangeTriggerC != null && outputTemperatureC < phaseChangeTriggerC - 1e-9,
  };
}

export function heatTransferNodePorts(
  config: HeatTransferNodeConfig = {},
  entityId: string = AQUATUNER.id,
): HeatTransferNodePorts {
  const spec = thermalConditionerSpec(entityId);
  const cfg = normalizeHeatTransferNodeConfig(config, spec.entityId);
  const coolant = thermalConditionerFluidStats(spec.entityId, cfg);
  const heatEnabled = cfg.heatMode !== 'ignore';
  return {
    inputs: heatEnabled
      ? [{ materialId: 'Heat', rate: coolant.heatMovedKDTUPerS }]
      : [],
    outputs: heatEnabled
      ? [{ materialId: 'Heat', rate: coolant.heatMovedKDTUPerS }]
      : [],
    meta: {
      config: cfg,
      spec,
      coolant,
      heatMovedKDTUPerS: coolant.heatMovedKDTUPerS,
      powerW: coolant.powerW,
    },
  };
}

export const DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG: Required<TemperatureChangeNodeConfig> = {
  materialId: 'Water',
  flowGs: 1,
  fromC: 95,
  fromCMode: 'manual',
  toC: 25,
  toCMode: 'manual',
  heatSide: 'output',
  heatMode: 'normal',
  fromTempEditedAt: 0,
  toTempEditedAt: 0,
};

export interface TemperatureChangeNodePorts {
  inputs: ThermalNodePort[];
  outputs: ThermalNodePort[];
  meta: {
    config: Required<TemperatureChangeNodeConfig>;
    plan: TemperatureChangePlan;
    heatInputKDTUPerS: number;
    heatOutputKDTUPerS: number;
  };
}

export function normalizeTemperatureChangeNodeConfig(config: TemperatureChangeNodeConfig = {}): Required<TemperatureChangeNodeConfig> {
  const materialId = config.materialId && canTemperatureChangeMaterial(config.materialId)
    ? config.materialId
    : DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG.materialId;
  const fromC = Number.isFinite(config.fromC)
    ? config.fromC!
    : DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG.fromC;
  const toC = Number.isFinite(config.toC)
    ? config.toC!
    : DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG.toC;
  const heatSide = config.heatSide === 'input' || config.heatSide === 'output'
    ? config.heatSide
    : toC >= fromC ? 'input' : 'output';
  const heatMode: Required<TemperatureChangeNodeConfig>['heatMode'] = config.heatMode === 'ignore'
    ? 'ignore'
    : 'normal';
  const requestedFromHeat = heatMode === 'normal' && config.fromCMode === 'fromHeat';
  const requestedToHeat = heatMode === 'normal' && config.toCMode === 'fromHeat';
  // 反推模式只能有一个未知端。旧配置若两端都标成 Heat，统一迁移为“已知输入、反推输出”。
  const fromCMode = requestedFromHeat && !requestedToHeat ? 'fromHeat' : 'manual';
  const toCMode = requestedToHeat || (requestedFromHeat && requestedToHeat) ? 'fromHeat' : 'manual';
  return {
    materialId,
    flowGs: Number.isFinite(config.flowGs)
      ? Math.max(0, config.flowGs!)
      : DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG.flowGs,
    fromC,
    fromCMode,
    toC,
    toCMode,
    heatSide,
    heatMode,
    fromTempEditedAt: Number.isFinite(config.fromTempEditedAt) ? Math.max(0, config.fromTempEditedAt!) : DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG.fromTempEditedAt,
    toTempEditedAt: Number.isFinite(config.toTempEditedAt) ? Math.max(0, config.toTempEditedAt!) : DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG.toTempEditedAt,
  };
}

export type TemperatureChangeTemperatureMode = 'fixed' | 'inverse';
export type TemperatureChangeKnownTemperatureSide = 'input' | 'output';

export function temperatureChangeTemperatureMode(config: TemperatureChangeNodeConfig = {}): TemperatureChangeTemperatureMode {
  const cfg = normalizeTemperatureChangeNodeConfig(config);
  return cfg.fromCMode === 'fromHeat' || cfg.toCMode === 'fromHeat' ? 'inverse' : 'fixed';
}

export function temperatureChangeKnownTemperatureSide(config: TemperatureChangeNodeConfig = {}): TemperatureChangeKnownTemperatureSide {
  return normalizeTemperatureChangeNodeConfig(config).fromCMode === 'fromHeat' ? 'output' : 'input';
}

/** 生成 UI 模式切换补丁；进入反推时清除未知端，避免旧固定温度继续锚定求解器。 */
export function temperatureChangeTemperatureModePatch(
  config: TemperatureChangeNodeConfig,
  mode: TemperatureChangeTemperatureMode,
): TemperatureChangeNodeConfig {
  return mode === 'inverse'
    ? {
        fromC: config.fromC,
        fromCMode: 'manual',
        toC: undefined,
        toCMode: 'fromHeat',
        heatMode: 'normal',
      }
    : {
        fromC: config.fromC,
        fromCMode: 'manual',
        toC: config.toC,
        toCMode: 'manual',
      };
}

/** 反推模式下选择唯一的已知端；另一端自动成为 Heat 反推结果。 */
export function temperatureChangeKnownTemperatureSidePatch(
  config: TemperatureChangeNodeConfig,
  knownSide: TemperatureChangeKnownTemperatureSide,
): TemperatureChangeNodeConfig {
  return knownSide === 'output'
    ? {
        fromC: undefined,
        fromCMode: 'fromHeat',
        toC: config.toC,
        toCMode: 'manual',
        heatMode: 'normal',
      }
    : {
        fromC: config.fromC,
        fromCMode: 'manual',
        toC: undefined,
        toCMode: 'fromHeat',
        heatMode: 'normal',
      };
}

export function temperatureChangeNodePorts(
  config: TemperatureChangeNodeConfig = DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG,
  processId: string = TEMPERATURE_CHANGE.processId,
): TemperatureChangeNodePorts {
  const normalized = normalizeTemperatureChangeNodeConfig(config);
  const processDirection = temperatureChangeProcessDirection(processId);
  const cfg = {
    ...normalized,
    heatSide: processDirection === 'heating'
      ? 'input' as const
      : processDirection === 'cooling'
        ? 'output' as const
        : normalized.heatSide,
  };
  // 温度变化是无限容量的 1:1 状态转换。端口速率只表达「每 1g/s 通过量」的线性系数；
  // 实际吞吐由求解器的 scale 决定，热量也随实际物质流量自动缩放。
  const unitFlowGs = 1;
  const heatEnabled = cfg.heatMode !== 'ignore';
  const hasTemperatures = heatEnabled && hasCompleteTemperatureChange(config);
  const singlePhase = temperatureChangeProcessDirection(processId) !== 'legacy';
  const directionMismatch = hasTemperatures
    && temperatureChangeDirectionMismatch(processId, cfg.fromC, cfg.toC);
  const plan = temperatureChangePlan({
    materialId: cfg.materialId,
    flowGs: unitFlowGs,
    fromC: cfg.fromC,
    toC: cfg.toC,
    phaseChangeMode: hasTemperatures && !singlePhase ? 'auto' : 'single-phase',
  });
  const heatMagnitudeKDTUPerS = Math.abs(plan.totalHeatReleasedKDTUPerS);
  const heatInputKDTUPerS = hasTemperatures && !directionMismatch
    ? processDirection === 'heating' ? heatMagnitudeKDTUPerS : processDirection === 'cooling' ? 0 : plan.heatConsumedKDTUPerS
    : 0;
  const heatOutputKDTUPerS = hasTemperatures && !directionMismatch
    ? processDirection === 'cooling' ? heatMagnitudeKDTUPerS : processDirection === 'heating' ? 0 : plan.heatProducedKDTUPerS
    : 0;
  const inputs: ThermalNodePort[] = [{ materialId: cfg.materialId, rate: unitFlowGs }];
  const outputs: ThermalNodePort[] = hasTemperatures && !singlePhase
    ? plan.outputs.map((output) => ({ materialId: output.materialId, rate: output.flowGs }))
    : [{ materialId: cfg.materialId, rate: unitFlowGs }];
  if (heatEnabled) {
    if (cfg.fromCMode === 'fromHeat' || cfg.toCMode === 'fromHeat') {
      // Even after a temperature is solved, this remains a solver-derived Heat
      // relation rather than a fixed recipe coefficient. Keep the edge pending so
      // the canvas displays the actual signed heat from the thermal solve.
      if (cfg.heatSide === 'input') inputs.push({ materialId: 'Heat', rate: hasTemperatures ? 1 : 0, pending: true });
      else outputs.push({ materialId: 'Heat', rate: hasTemperatures ? 1 : 0, pending: true });
    } else {
      if (!hasTemperatures || directionMismatch) {
        if (cfg.heatSide === 'input') inputs.push({ materialId: 'Heat', rate: 0, pending: true });
        else outputs.push({ materialId: 'Heat', rate: 0, pending: true });
      } else {
        if (heatInputKDTUPerS > 1e-9) inputs.push({ materialId: 'Heat', rate: heatInputKDTUPerS });
        if (heatOutputKDTUPerS > 1e-9) outputs.push({ materialId: 'Heat', rate: heatOutputKDTUPerS });
      }
    }
  }
  return {
    inputs,
    outputs,
    meta: {
      config: cfg,
      plan,
      heatInputKDTUPerS,
      heatOutputKDTUPerS,
    },
  };
}

export type TransitionNodeProcess = {
  id: string;
  inputs: ThermalNodePort[];
  outputs: ThermalNodePort[];
};

export interface TransitionNodePorts {
  inputs: ThermalNodePort[];
  outputs: ThermalNodePort[];
  meta: {
    config: Required<TransitionNodeConfig>;
    transition?: Transition;
    inputMaterialId: string;
    outputMaterialIds: string[];
    heatInputKDTUPerS: number;
    heatOutputKDTUPerS: number;
    direction: TemperatureChangeDirection;
    forced: boolean;
  };
}

/**
 * Immutable result consumed by both the canvas and the evidence-first
 * CalculationProvider.  Keeping the Provider on this record prevents its
 * explanation projection from becoming a second implementation of the
 * transition port algorithm.
 */
export type TransitionCalculationRecord = Readonly<{
  inputs: readonly Readonly<ThermalNodePort>[];
  outputs: readonly Readonly<ThermalNodePort>[];
  meta: Readonly<{
    config: Readonly<Required<TransitionNodeConfig>>;
    transition?: Readonly<Transition>;
    inputMaterialId: string;
    outputMaterialIds: readonly string[];
    heatInputKDTUPerS: number;
    heatOutputKDTUPerS: number;
    direction: TemperatureChangeDirection;
    forced: boolean;
  }>;
}>;

function transitionIdsFromProcessId(processId: string): { fromId: string; toId: string; forced: boolean; primaryElementId?: string } | undefined {
  const match = /^t(f?):([^>]+)>(.+)$/.exec(processId);
  if (!match) return undefined;
  const [toId, primaryElementId] = match[3].split('@', 2);
  return {
    forced: match[1] === 'f',
    fromId: match[2],
    toId,
    ...(primaryElementId ? { primaryElementId } : {}),
  };
}

export function transitionForProcessId(processId: string): Transition | undefined {
  const ids = transitionIdsFromProcessId(processId);
  if (!ids) return undefined;
  return transitionsTo(ids.fromId).find((transition) => transition.toId === ids.toId
    && (!ids.primaryElementId || transition.primaryElementId === ids.primaryElementId));
}

/** The material whose SHC/range drives a transition; item nodes use PrimaryElement. */
export function transitionThermalMaterialId(processId: string): string | undefined {
  const ids = transitionIdsFromProcessId(processId);
  if (!ids) return undefined;
  return transitionForProcessId(processId)?.primaryElementId ?? ids.fromId;
}

export function transitionTriggerTemperatureC(transition: Transition, fallbackC = 0): number {
  const phasePointC = kelvinToCelsius(transition.temp ?? null);
  if (phasePointC == null) return fallbackC;
  return phaseChangeTriggerTemperature(phasePointC, transition.over);
}

export function defaultTransitionTemperatureC(processId: string, fallbackC = 0): number {
  const transition = transitionForProcessId(processId);
  return transition ? transitionTriggerTemperatureC(transition, fallbackC) : fallbackC;
}

export function defaultTransitionNodeConfig(processId: string): Required<TransitionNodeConfig> {
  const phaseC = defaultTransitionTemperatureC(processId);
  return {
    fromC: phaseC,
    fromCMode: 'manual',
    phaseC,
    phaseCMode: 'manual',
    heatMode: defaultTransitionHeatMode(processId),
    fromTempEditedAt: 0,
    phaseTempEditedAt: 0,
  };
}

/** 新建相变节点默认只表达物质转换，需要时再由用户开启 Heat 核算。 */
export function defaultTransitionHeatMode(_processId: string): Required<TransitionNodeConfig>['heatMode'] {
  return 'ignore';
}

export function normalizeTransitionNodeConfig(processId: string, config: TransitionNodeConfig = {}): Required<TransitionNodeConfig> {
  const ids = transitionIdsFromProcessId(processId);
  const phaseDefault = defaultTransitionTemperatureC(processId);
  const phaseC = Number.isFinite(config.phaseC) ? config.phaseC! : phaseDefault;
  const rawFromC = Number.isFinite(config.fromC) ? config.fromC! : phaseC;
  const sourceThermalMaterialId = transitionThermalMaterialId(processId) ?? ids?.fromId;
  const fromC = sourceThermalMaterialId ? clampMaterialTemperatureC(sourceThermalMaterialId, rawFromC) ?? rawFromC : rawFromC;
  const heatMode: Required<TransitionNodeConfig>['heatMode'] = transitionForProcessId(processId)?.kind === 'sublimate'
    ? 'ignore'
    : config.heatMode === 'normal' || config.heatMode === 'ignore'
      ? config.heatMode
      // 旧画布没有 heatMode 字段时曾表示“核算热量”；继续按旧语义读取，
      // 新节点则由创建入口显式写入 defaultTransitionHeatMode(processId)。
      : 'normal';
  const requestedFromHeat = heatMode === 'normal' && config.fromCMode === 'fromHeat';
  const requestedPhaseHeat = heatMode === 'normal' && config.phaseCMode === 'fromHeat';
  // 相变与通用温度变化共用同一规则：反推模式只能有一个未知端。
  // 旧配置若两端同时待求，统一迁移为“已知输入、反推输出”。
  const fromCMode = requestedFromHeat && !requestedPhaseHeat ? 'fromHeat' : 'manual';
  const phaseCMode = requestedPhaseHeat || (requestedFromHeat && requestedPhaseHeat) ? 'fromHeat' : 'manual';
  return {
    fromC,
    fromCMode,
    phaseC,
    phaseCMode,
    // 升华不参与热量平衡。这里强制归一化，确保旧存档里曾经开启过 Heat
    // 的升华节点也会在重新水合时移除 Heat 端口。
    heatMode,
    fromTempEditedAt: Number.isFinite(config.fromTempEditedAt) ? Math.max(0, config.fromTempEditedAt!) : 0,
    phaseTempEditedAt: Number.isFinite(config.phaseTempEditedAt) ? Math.max(0, config.phaseTempEditedAt!) : 0,
  };
}

export type TransitionTemperatureMode = 'fixed' | 'inverse';
export type TransitionKnownTemperatureSide = 'input' | 'output';

export function transitionTemperatureMode(
  processId: string,
  config: TransitionNodeConfig = {},
): TransitionTemperatureMode {
  const cfg = normalizeTransitionNodeConfig(processId, config);
  return cfg.fromCMode === 'fromHeat' || cfg.phaseCMode === 'fromHeat' ? 'inverse' : 'fixed';
}

export function transitionKnownTemperatureSide(
  processId: string,
  config: TransitionNodeConfig = {},
): TransitionKnownTemperatureSide {
  return normalizeTransitionNodeConfig(processId, config).fromCMode === 'fromHeat' ? 'output' : 'input';
}

/** 相变的固定/反推模式切换与通用温度变化保持同一语义。 */
export function transitionTemperatureModePatch(
  config: TransitionNodeConfig,
  mode: TransitionTemperatureMode,
): TransitionNodeConfig {
  return mode === 'inverse'
    ? {
        fromC: config.fromC,
        fromCMode: 'manual',
        phaseC: undefined,
        phaseCMode: 'fromHeat',
        heatMode: 'normal',
      }
    : {
        fromC: config.fromC,
        fromCMode: 'manual',
        phaseC: config.phaseC,
        phaseCMode: 'manual',
      };
}

/** 反推模式下只保留一个已知温度，另一端交给 Heat 方程。 */
export function transitionKnownTemperatureSidePatch(
  config: TransitionNodeConfig,
  knownSide: TransitionKnownTemperatureSide,
): TransitionNodeConfig {
  return knownSide === 'output'
    ? {
        fromC: undefined,
        fromCMode: 'fromHeat',
        phaseC: config.phaseC,
        phaseCMode: 'manual',
        heatMode: 'normal',
      }
    : {
        fromC: config.fromC,
        fromCMode: 'manual',
        phaseC: undefined,
        phaseCMode: 'fromHeat',
        heatMode: 'normal',
      };
}

export function transitionNodePorts(proc: TransitionNodeProcess, config: TransitionNodeConfig = {}): TransitionNodePorts {
  const cfg = normalizeTransitionNodeConfig(proc.id, config);
  const inputMaterialId = proc.inputs[0]?.materialId ?? transitionIdsFromProcessId(proc.id)?.fromId ?? 'Water';
  const transition = transitionForProcessId(proc.id);
  const sourceThermalMaterialId = transitionThermalMaterialId(proc.id) ?? inputMaterialId;
  const hasTemperatures = hasCompleteEffectiveTransitionTemperature(proc.id, config);
  const heatEnabled = cfg.heatMode !== 'ignore';
  const pendingHeatSide: 'input' | 'output' = (transition?.over ?? true) ? 'input' : 'output';
  const heatReleasedKDTUPerS = heatEnabled && hasTemperatures && canTemperatureChangeMaterial(sourceThermalMaterialId)
    ? heatReleasedByTemperatureChangeKDTUPerS({
        materialId: sourceThermalMaterialId,
        flowGs: 1,
        fromC: cfg.fromC,
        toC: cfg.phaseC,
      })
    : 0;
  const heatInputKDTUPerS = Math.max(0, -heatReleasedKDTUPerS);
  const heatOutputKDTUPerS = Math.max(0, heatReleasedKDTUPerS);
  const inputs: ThermalNodePort[] = [{
    materialId: inputMaterialId,
    rate: 1,
    ...(proc.inputs[0]?.itemMaterial ? { itemMaterial: proc.inputs[0].itemMaterial } : {}),
  }];
  if (heatEnabled && !hasTemperatures && pendingHeatSide === 'input') inputs.push({ materialId: 'Heat', rate: 0, pending: true });
  if (heatInputKDTUPerS > 1e-9) inputs.push({ materialId: 'Heat', rate: heatInputKDTUPerS });
  const outputs: ThermalNodePort[] = proc.outputs.map((port) => ({ materialId: port.materialId, rate: port.rate }));
  if (heatEnabled && !hasTemperatures && pendingHeatSide === 'output') outputs.push({ materialId: 'Heat', rate: 0, pending: true });
  if (heatOutputKDTUPerS > 1e-9) outputs.push({ materialId: 'Heat', rate: heatOutputKDTUPerS });
  const direction: TemperatureChangeDirection = cfg.phaseC > cfg.fromC
    ? 'heating'
    : cfg.phaseC < cfg.fromC
      ? 'cooling'
      : 'stable';
  return {
    inputs,
    outputs,
    meta: {
      config: cfg,
      transition,
      inputMaterialId,
      outputMaterialIds: proc.outputs.map((port) => port.materialId),
      heatInputKDTUPerS,
      heatOutputKDTUPerS,
      direction,
      forced: transitionIdsFromProcessId(proc.id)?.forced ?? false,
    },
  };
}

/** One authoritative, immutable transition calculation snapshot. */
export function transitionCalculationRecord(
  proc: TransitionNodeProcess,
  config: TransitionNodeConfig = {},
): TransitionCalculationRecord {
  const ports = transitionNodePorts(proc, config);
  const freezePort = (port: ThermalNodePort): Readonly<ThermalNodePort> => Object.freeze({
    ...port,
    ...(port.itemMaterial ? { itemMaterial: Object.freeze({ ...port.itemMaterial }) } : {}),
  });
  const transition = ports.meta.transition
    ? Object.freeze({
        ...ports.meta.transition,
        ...(ports.meta.transition.outputRates
          ? { outputRates: Object.freeze(ports.meta.transition.outputRates.map((output) => Object.freeze({ ...output }))) }
          : {}),
      })
    : undefined;
  return Object.freeze({
    inputs: Object.freeze(ports.inputs.map(freezePort)),
    outputs: Object.freeze(ports.outputs.map(freezePort)),
    meta: Object.freeze({
      config: Object.freeze({ ...ports.meta.config }),
      ...(transition ? { transition } : {}),
      inputMaterialId: ports.meta.inputMaterialId,
      outputMaterialIds: Object.freeze([...ports.meta.outputMaterialIds]),
      heatInputKDTUPerS: ports.meta.heatInputKDTUPerS,
      heatOutputKDTUPerS: ports.meta.heatOutputKDTUPerS,
      direction: ports.meta.direction,
      forced: ports.meta.forced,
    }),
  });
}

export interface TemperatureAfterHeatReleasedConfig {
  materialId: string;
  flowGs: number;
  fromC: number;
  heatReleasedKDTUPerS: number;
  minC?: number;
}

export interface TemperatureAfterHeatAbsorbedConfig {
  materialId: string;
  flowGs: number;
  fromC: number;
  heatAbsorbedKDTUPerS: number;
  maxC?: number;
}

export interface TemperatureBeforeHeatReleasedConfig {
  materialId: string;
  flowGs: number;
  toC: number;
  heatReleasedKDTUPerS: number;
  maxC?: number;
}

export interface TemperatureBeforeHeatAbsorbedConfig {
  materialId: string;
  flowGs: number;
  toC: number;
  heatAbsorbedKDTUPerS: number;
  minC?: number;
}

function withExtraError(plan: TemperatureChangePlan, error: string): TemperatureChangePlan {
  return { ...plan, errors: [...plan.errors, error] };
}

function singlePhaseHeatPlan(config: TemperatureChangePlanConfig): TemperatureChangePlan {
  let plan = temperatureChangePlan({ ...config, phaseChangeMode: 'single-phase' });
  const range = materialTemperatureRangeC(config.materialId);
  if (range.minC != null && Math.min(config.fromC, config.toC) < range.minC - TEMPERATURE_EPSILON_C) {
    plan = withExtraError(plan, `Heat 反推温度低于 ${nameOf(config.materialId)}稳定下限 ${Math.round(range.minC * 100) / 100}°C；Heat 反推不支持跨相变`);
  }
  if (range.maxC != null && Math.max(config.fromC, config.toC) > range.maxC + TEMPERATURE_EPSILON_C) {
    plan = withExtraError(plan, `Heat 反推温度高于 ${nameOf(config.materialId)}稳定上限 ${Math.round(range.maxC * 100) / 100}°C；Heat 反推不支持跨相变`);
  }
  return plan;
}

export function temperatureAfterReleasingHeatKDTUPerS(config: TemperatureAfterHeatReleasedConfig): TemperatureChangePlan {
  const targetHeat = Math.max(0, config.heatReleasedKDTUPerS);
  if (targetHeat <= 1e-9 || config.flowGs <= 0) {
    return singlePhaseHeatPlan({ materialId: config.materialId, flowGs: config.flowGs, fromC: config.fromC, toC: config.fromC });
  }
  const capacity = (config.flowGs / 1000) * specificHeatCapacityOf(config.materialId);
  const toC = config.fromC - safeDiv(targetHeat, capacity);
  let plan = singlePhaseHeatPlan({ materialId: config.materialId, flowGs: config.flowGs, fromC: config.fromC, toC });
  if (config.minC != null && toC < config.minC - TEMPERATURE_EPSILON_C) {
    plan = withExtraError(plan, `Heat 反推温度 ${Math.round(toC * 100) / 100}°C 低于允许下限 ${config.minC}°C`);
  }
  return plan;
}

export function temperatureAfterAbsorbingHeatKDTUPerS(config: TemperatureAfterHeatAbsorbedConfig): TemperatureChangePlan {
  const targetHeat = Math.max(0, config.heatAbsorbedKDTUPerS);
  if (targetHeat <= 1e-9 || config.flowGs <= 0) {
    return singlePhaseHeatPlan({ materialId: config.materialId, flowGs: config.flowGs, fromC: config.fromC, toC: config.fromC });
  }
  const capacity = (config.flowGs / 1000) * specificHeatCapacityOf(config.materialId);
  const toC = config.fromC + safeDiv(targetHeat, capacity);
  let plan = singlePhaseHeatPlan({ materialId: config.materialId, flowGs: config.flowGs, fromC: config.fromC, toC });
  if (config.maxC != null && toC > config.maxC + TEMPERATURE_EPSILON_C) {
    plan = withExtraError(plan, `Heat 反推温度 ${Math.round(toC * 100) / 100}°C 高于允许上限 ${config.maxC}°C`);
  }
  return plan;
}

export function temperatureBeforeReleasingHeatKDTUPerS(config: TemperatureBeforeHeatReleasedConfig): TemperatureChangePlan {
  const targetHeat = Math.max(0, config.heatReleasedKDTUPerS);
  if (targetHeat <= 1e-9 || config.flowGs <= 0) {
    return singlePhaseHeatPlan({ materialId: config.materialId, flowGs: config.flowGs, fromC: config.toC, toC: config.toC });
  }
  const capacity = (config.flowGs / 1000) * specificHeatCapacityOf(config.materialId);
  const fromC = config.toC + safeDiv(targetHeat, capacity);
  let plan = singlePhaseHeatPlan({ materialId: config.materialId, flowGs: config.flowGs, fromC, toC: config.toC });
  if (config.maxC != null && fromC > config.maxC + TEMPERATURE_EPSILON_C) {
    plan = withExtraError(plan, `Heat 反推温度 ${Math.round(fromC * 100) / 100}°C 高于允许上限 ${config.maxC}°C`);
  }
  return plan;
}

export function temperatureBeforeAbsorbingHeatKDTUPerS(config: TemperatureBeforeHeatAbsorbedConfig): TemperatureChangePlan {
  const targetHeat = Math.max(0, config.heatAbsorbedKDTUPerS);
  if (targetHeat <= 1e-9 || config.flowGs <= 0) {
    return singlePhaseHeatPlan({ materialId: config.materialId, flowGs: config.flowGs, fromC: config.toC, toC: config.toC });
  }
  const capacity = (config.flowGs / 1000) * specificHeatCapacityOf(config.materialId);
  const fromC = config.toC - safeDiv(targetHeat, capacity);
  let plan = singlePhaseHeatPlan({ materialId: config.materialId, flowGs: config.flowGs, fromC, toC: config.toC });
  if (config.minC != null && fromC < config.minC - TEMPERATURE_EPSILON_C) {
    plan = withExtraError(plan, `Heat 反推温度 ${Math.round(fromC * 100) / 100}°C 低于允许下限 ${config.minC}°C`);
  }
  return plan;
}
