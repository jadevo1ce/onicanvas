import type {
  GeothermalHeatPumpInputConfig,
  GeothermalHeatPumpNodeConfig,
  MaterialCategory,
} from '../types';
import { isPublicMaterialId } from './materialAvailability';
import materialsRaw from './oni/materials.json';
import {
  phaseChangeTriggerTemperature,
  unstablePhaseChangeDirection,
} from './phaseChange';

type RawMaterial = {
  id: string;
  name: string;
  nameEn: string;
  category: string;
  specificHeatCapacity?: number | null;
  lowTemp?: number | null;
  lowTempTransitionTarget?: string | null;
  lowTempTransitionOreId?: string | null;
  lowTempTransitionOreMassConversion?: number | null;
  highTemp?: number | null;
  highTempTransitionTarget?: string | null;
  highTempTransitionOreId?: string | null;
  highTempTransitionOreMassConversion?: number | null;
};

export const GEOTHERMAL_HEAT_PUMP_ID = 'GeothermalControllerEntity';
export const GEOTHERMAL_HEAT_PUMP_PROCESS_ID = 'b:GeothermalControllerEntity#batch';
export const GEOTHERMAL_VENT_ID = 'GeothermalVentEntity';

export const GEOTHERMAL_BATCH_CAPACITY_KG = 12_000;
export const GEOTHERMAL_PASSTHROUGH_RATIO = 0.92;
export const GEOTHERMAL_INPUT_PIPE_LIMIT_KG_S = 30;
export const GEOTHERMAL_CONTROLLER_VENTING_SECONDS = 16;
export const GEOTHERMAL_VENT_EMISSION_KG_S = 15;
export const GEOTHERMAL_VENT_PRESSURE_LIMIT_KG = 120;
export const GEOTHERMAL_TARGET_OUTPUT_TEMP_C = 1_376.85;
export const GEOTHERMAL_TEMP_DELTA_C = 150;
export const GEOTHERMAL_FILL_SECONDS =
  GEOTHERMAL_BATCH_CAPACITY_KG / GEOTHERMAL_INPUT_PIPE_LIMIT_KG_S;
export const GEOTHERMAL_MIN_CYCLE_SECONDS =
  GEOTHERMAL_FILL_SECONDS + GEOTHERMAL_CONTROLLER_VENTING_SECONDS;

const KELVIN_OFFSET = 273.15;
const EPSILON = 1e-9;
const materialById = new Map(
  (materialsRaw as RawMaterial[]).map((material) => [material.id, material]),
);

export const GEOTHERMAL_LIQUID_INPUT_OPTIONS = Object.freeze(
  (materialsRaw as RawMaterial[])
    .filter((material) => material.category === 'liquid' && isPublicMaterialId(material.id))
    .map((material) => Object.freeze({
      id: material.id,
      name: material.name,
      nameEn: material.nameEn,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
);

export const DEFAULT_GEOTHERMAL_HEAT_PUMP_NODE_CONFIG: Required<
  GeothermalHeatPumpNodeConfig
> = {
  ventCount: 3,
  inputMode: 'single',
  inputs: [{ materialId: 'Water', share: 1, temperatureC: 95 }],
};

type ImpurityRule = Readonly<{
  minK: number;
  maxK: number;
  materialId: string;
  massKg: number;
}>;

/** Current GeothermalControllerConfig impurity table, evaluated inclusively. */
export const GEOTHERMAL_IMPURITY_RULES: readonly ImpurityRule[] = Object.freeze([
  { minK: 0, maxK: 9_999, materialId: 'IgneousRock', massKg: 50 },
  { minK: 0, maxK: 9_999, materialId: 'Granite', massKg: 50 },
  { minK: 0, maxK: 9_999, materialId: 'Obsidian', massKg: 50 },
  { minK: 0, maxK: 9_999, materialId: 'SaltWater', massKg: 320 },
  { minK: 0, maxK: 9_999, materialId: 'DirtyWater', massKg: 400 },
  { minK: 330, maxK: 9_999, materialId: 'Rust', massKg: 125 },
  { minK: 540, maxK: 9_999, materialId: 'MoltenLead', massKg: 65 },
  { minK: 700, maxK: 9_999, materialId: 'SulfurGas', massKg: 30 },
  { minK: 800, maxK: 9_999, materialId: 'SourGas', massKg: 200 },
  { minK: 850, maxK: 9_999, materialId: 'IronOre', massKg: 50 },
  { minK: 1_200, maxK: 9_999, materialId: 'MoltenAluminum', massKg: 100 },
  { minK: 1_300, maxK: 9_999, materialId: 'MoltenCopper', massKg: 100 },
  { minK: 1_400, maxK: 9_999, materialId: 'MoltenGold', massKg: 100 },
  { minK: 1_800, maxK: 9_999, materialId: 'Magma', massKg: 75 },
  { minK: 1_800, maxK: 9_999, materialId: 'Hydrogen', massKg: 50 },
  { minK: 1_900, maxK: 9_999, materialId: 'MoltenIron', massKg: 250 },
  { minK: 2_000, maxK: 9_999, materialId: 'Wolframite', massKg: 275 },
  { minK: 2_500, maxK: 9_999, materialId: 'Fullerene', massKg: 3 },
  { minK: 2_500, maxK: 9_999, materialId: 'Niobium', massKg: 5 },
]);

export type NormalizedGeothermalInput = Required<GeothermalHeatPumpInputConfig>;

export type NormalizedGeothermalHeatPumpConfig = {
  ventCount: 1 | 2 | 3;
  inputMode: 'single' | 'mixture';
  inputs: NormalizedGeothermalInput[];
};

export type GeothermalMaterialAmount = {
  materialId: string;
  massKg: number;
  rate: number;
  temperatureC: number;
  category: MaterialCategory;
};

export type GeothermalHeatPumpModel = {
  inputs: GeothermalMaterialAmount[];
  outputs: GeothermalMaterialAmount[];
  meta: {
    config: NormalizedGeothermalHeatPumpConfig;
    inputTemperatureC: number;
    outputTemperatureC: number;
    inputTemperatureK: number;
    outputTemperatureK: number;
    impurityTierTemperatureK: number;
    rawImpurityMassKg: number;
    deletedInputMassKg: number;
    totalOutputMassKg: number;
    batchPeriodSeconds: number;
    inputRateKgS: number;
    ventCount: 1 | 2 | 3;
    throughputMethod: 'exact-single-vent' | 'deterministic-random-weight-estimate';
    hasSolidOutput: boolean;
  };
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function geothermalInputTemperatureBounds(materialId: string): { min: number; max: number } {
  const material = materialById.get(materialId);
  return {
    min: material?.lowTempTransitionTarget && Number.isFinite(material.lowTemp)
      ? phaseChangeTriggerTemperature(Number(material.lowTemp), false) - KELVIN_OFFSET
      : -273.15,
    max: material?.highTempTransitionTarget && Number.isFinite(material.highTemp)
      ? phaseChangeTriggerTemperature(Number(material.highTemp), true) - KELVIN_OFFSET
      : 9_999,
  };
}

function normalizeInput(
  raw: GeothermalHeatPumpInputConfig | undefined,
  fallbackMaterialId: string,
): NormalizedGeothermalInput {
  const requestedId = typeof raw?.materialId === 'string' ? raw.materialId : fallbackMaterialId;
  const material = materialById.get(requestedId);
  const materialId = material?.category === 'liquid' && isPublicMaterialId(requestedId)
    ? requestedId
    : fallbackMaterialId;
  const bounds = geothermalInputTemperatureBounds(materialId);
  const fallbackTemperature = materialId === 'Water' ? 95 : clamp(25, bounds.min, bounds.max);
  return {
    materialId,
    share: Number.isFinite(raw?.share) && Number(raw?.share) > 0 ? Number(raw?.share) : 1,
    temperatureC: Number.isFinite(raw?.temperatureC)
      ? clamp(Number(raw?.temperatureC), bounds.min, bounds.max)
      : fallbackTemperature,
  };
}

export function normalizeGeothermalHeatPumpNodeConfig(
  config: GeothermalHeatPumpNodeConfig = {},
): NormalizedGeothermalHeatPumpConfig {
  const inputMode = config.inputMode === 'mixture' ? 'mixture' : 'single';
  const requestedInputs = Array.isArray(config.inputs) ? config.inputs : [];
  const uniqueInputs: NormalizedGeothermalInput[] = [];
  const seen = new Set<string>();
  for (const raw of requestedInputs) {
    const input = normalizeInput(raw, 'Water');
    if (seen.has(input.materialId)) continue;
    seen.add(input.materialId);
    uniqueInputs.push(input);
    if (uniqueInputs.length >= (inputMode === 'mixture' ? 3 : 1)) break;
  }
  if (!uniqueInputs.length) {
    uniqueInputs.push({ materialId: 'Water', share: 1, temperatureC: 95 });
  }
  if (inputMode === 'single') {
    uniqueInputs[0].share = 1;
  } else {
    const totalShare = uniqueInputs.reduce((sum, input) => sum + input.share, 0);
    for (const input of uniqueInputs) input.share /= totalShare || 1;
  }
  return {
    ventCount: config.ventCount === 1 || config.ventCount === 2 ? config.ventCount : 3,
    inputMode,
    inputs: uniqueInputs,
  };
}

export function geothermalOutputTemperatureC(inputTemperatureC: number): number {
  if (inputTemperatureC < GEOTHERMAL_TARGET_OUTPUT_TEMP_C - GEOTHERMAL_TEMP_DELTA_C) {
    return inputTemperatureC + GEOTHERMAL_TEMP_DELTA_C;
  }
  if (inputTemperatureC > GEOTHERMAL_TARGET_OUTPUT_TEMP_C + GEOTHERMAL_TEMP_DELTA_C) {
    return inputTemperatureC - GEOTHERMAL_TEMP_DELTA_C;
  }
  return GEOTHERMAL_TARGET_OUTPUT_TEMP_C;
}

function phaseAdjustedParts(
  materialId: string,
  massKg: number,
  temperatureK: number,
  depth = 0,
): { materialId: string; massKg: number }[] {
  if (massKg <= EPSILON || depth > 12) return [];
  const material = materialById.get(materialId);
  if (!material) return [{ materialId, massKg }];

  let target: string | null | undefined;
  let oreId: string | null | undefined;
  let oreFraction = 0;
  const direction = unstablePhaseChangeDirection(material, temperatureK);
  if (direction === 'low') {
    target = material.lowTempTransitionTarget;
    oreId = material.lowTempTransitionOreId;
    oreFraction = clamp(Number(material.lowTempTransitionOreMassConversion) || 0, 0, 1);
  } else if (direction === 'high') {
    target = material.highTempTransitionTarget;
    oreId = material.highTempTransitionOreId;
    oreFraction = clamp(Number(material.highTempTransitionOreMassConversion) || 0, 0, 1);
  }
  if (!target || target === materialId) return [{ materialId, massKg }];

  return [
    ...phaseAdjustedParts(target, massKg * (1 - oreFraction), temperatureK, depth + 1),
    ...(oreId && oreFraction > EPSILON
      ? phaseAdjustedParts(oreId, massKg * oreFraction, temperatureK, depth + 1)
      : []),
  ];
}

function deterministicUnit(sample: number, dimension: number, vent: number): number {
  let value = (
    Math.imul(sample + 1, 0x9e3779b1)
    ^ Math.imul(dimension + 11, 0x85ebca6b)
    ^ Math.imul(vent + 101, 0xc2b2ae35)
  ) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d) >>> 0;
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b) >>> 0;
  value ^= value >>> 16;
  return (value + 0.5) / 0x1_0000_0000;
}

function estimateBatchPeriodSeconds(
  outputMassesKg: readonly number[],
  ventCount: 1 | 2 | 3,
): number {
  if (ventCount === 1) {
    const drain = outputMassesKg.reduce((sum, mass) => sum + mass, 0)
      / GEOTHERMAL_VENT_EMISSION_KG_S;
    return Math.max(GEOTHERMAL_MIN_CYCLE_SECONDS, drain);
  }
  const samples = 512;
  let cycleTotal = 0;
  for (let sample = 0; sample < samples; sample += 1) {
    const ventMasses = Array.from({ length: ventCount }, () => 0);
    outputMassesKg.forEach((massKg, dimension) => {
      const weights = ventMasses.map((_, vent) =>
        43 + 14 * deterministicUnit(sample, dimension, vent));
      const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
      weights.forEach((weight, vent) => {
        ventMasses[vent] += massKg * weight / totalWeight;
      });
    });
    const drain = Math.max(...ventMasses) / GEOTHERMAL_VENT_EMISSION_KG_S;
    cycleTotal += Math.max(GEOTHERMAL_MIN_CYCLE_SECONDS, drain);
  }
  return cycleTotal / samples;
}

/**
 * Exact material ledger for one 12 t batch, projected to steady rates.
 *
 * Game-exact: weighted inlet temperature, output-temperature clamp, impurity
 * thresholds, recursive phase transitions and total batch masses.
 * Planning estimate: 1–2 vent long-run period. The game draws a fresh 43–57
 * random split per material; this model averages 512 deterministic samples and
 * treats solid comet cadence as the vent's nominal 15 kg/s drain.
 */
export function geothermalHeatPumpNodeModel(
  config: GeothermalHeatPumpNodeConfig = {},
): GeothermalHeatPumpModel {
  const cfg = normalizeGeothermalHeatPumpNodeConfig(config);
  const weightedDenominator = cfg.inputs.reduce((sum, input) => {
    const shc = Number(materialById.get(input.materialId)?.specificHeatCapacity) || 1;
    return sum + input.share * shc;
  }, 0);
  const inputTemperatureC = cfg.inputs.reduce((sum, input) => {
    const shc = Number(materialById.get(input.materialId)?.specificHeatCapacity) || 1;
    return sum + input.share * shc * input.temperatureC;
  }, 0) / weightedDenominator;
  const inputTemperatureK = inputTemperatureC + KELVIN_OFFSET;
  const outputTemperatureC = geothermalOutputTemperatureC(inputTemperatureC);
  const outputTemperatureK = outputTemperatureC + KELVIN_OFFSET;

  const rawOutputs = new Map<string, number>();
  const addRaw = (materialId: string, massKg: number) =>
    rawOutputs.set(materialId, (rawOutputs.get(materialId) ?? 0) + massKg);
  for (const input of cfg.inputs) {
    addRaw(
      input.materialId,
      GEOTHERMAL_BATCH_CAPACITY_KG * input.share * GEOTHERMAL_PASSTHROUGH_RATIO,
    );
  }
  const activeImpurities = GEOTHERMAL_IMPURITY_RULES.filter(
    (rule) => inputTemperatureK >= rule.minK && inputTemperatureK <= rule.maxK,
  );
  for (const impurity of activeImpurities) addRaw(impurity.materialId, impurity.massKg);

  const finalOutputs = new Map<string, number>();
  for (const [materialId, massKg] of rawOutputs) {
    for (const part of phaseAdjustedParts(materialId, massKg, outputTemperatureK)) {
      finalOutputs.set(part.materialId, (finalOutputs.get(part.materialId) ?? 0) + part.massKg);
    }
  }
  const sortedOutputs = [...finalOutputs.entries()]
    .filter(([, massKg]) => massKg > EPSILON)
    .sort(([a], [b]) => a.localeCompare(b));
  const batchPeriodSeconds = estimateBatchPeriodSeconds(
    sortedOutputs.map(([, massKg]) => massKg),
    cfg.ventCount,
  );
  const inputs = cfg.inputs.map((input) => {
    const material = materialById.get(input.materialId);
    const massKg = GEOTHERMAL_BATCH_CAPACITY_KG * input.share;
    return {
      materialId: input.materialId,
      massKg,
      rate: massKg * 1000 / batchPeriodSeconds,
      temperatureC: input.temperatureC,
      category: (material?.category ?? 'other') as MaterialCategory,
    };
  });
  const outputs = sortedOutputs.map(([materialId, massKg]) => {
    const material = materialById.get(materialId);
    return {
      materialId,
      massKg,
      rate: massKg * 1000 / batchPeriodSeconds,
      temperatureC: outputTemperatureC,
      category: (material?.category ?? 'other') as MaterialCategory,
    };
  });
  const rawImpurityMassKg = activeImpurities.reduce((sum, rule) => sum + rule.massKg, 0);
  const totalOutputMassKg = outputs.reduce((sum, output) => sum + output.massKg, 0);
  return {
    inputs,
    outputs,
    meta: {
      config: cfg,
      inputTemperatureC,
      outputTemperatureC,
      inputTemperatureK,
      outputTemperatureK,
      impurityTierTemperatureK: activeImpurities.reduce(
        (max, rule) => Math.max(max, rule.minK),
        0,
      ),
      rawImpurityMassKg,
      deletedInputMassKg: GEOTHERMAL_BATCH_CAPACITY_KG * (1 - GEOTHERMAL_PASSTHROUGH_RATIO),
      totalOutputMassKg,
      batchPeriodSeconds,
      inputRateKgS: GEOTHERMAL_BATCH_CAPACITY_KG / batchPeriodSeconds,
      ventCount: cfg.ventCount,
      throughputMethod: cfg.ventCount === 1
        ? 'exact-single-vent'
        : 'deterministic-random-weight-estimate',
      hasSolidOutput: outputs.some((output) => output.category === 'solid'),
    },
  };
}

export const geothermalHeatPumpNodePorts = geothermalHeatPumpNodeModel;
