import type { CritterConfig } from '../../types';
import {
  DEFAULT_CRITTER_CONFIG,
  FEEDER_MATERIAL,
  MILKABLE,
  computeHappiness,
  critterCalculationRecord,
  critterFoodIds,
  critterFoods,
  critterShearSpec,
  isBeeHive,
  isChameleon,
  isCrabWood,
  isMilkable,
  isMooRepro,
  isPacuCleaner,
  isPuft,
  isPuftPrince,
  isRanchable,
  isSnail,
  normalizeCritterFeeding,
  normalizeCritterSpecialConfig,
  type CritterPorts,
} from '../../data/critterModel';
import { eggMassKg } from '../../data/itemUnitModel';
import { critters, nameOf } from '../../data/database';
import {
  GRUBGRUB_TENDING_ID,
  MOSQUITO_BITE_ID,
  SWEETLE_TENDING_ID,
} from '../../data/virtualResources';
import {
  add,
  derived,
  fact,
  input,
  maximum,
  nearest,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationProvider,
  type ExplainedPort,
  type ProviderCapability,
  type ProcessIdentity,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
} from '../runtime';
import { buildCritterEcologyEvidence } from './critterEcology';
import { buildCritterSpecialEvidence } from './critterSpecialEvidence';
import {
  buildCritterReproductionEvidence,
  legacyEggFlow,
  type CritterEggFlowCalculation,
  type CritterEggFlowRole,
  type CritterReproductionCalculation,
} from './critterReproduction';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const CRITTER_CALCULATION_PROVIDER_ID = 'critter';
// v17 retains the visit count and living share before unit conversion.
export const CRITTER_CALCULATION_PROVIDER_VERSION = 17;

const CRITTER_EGG_IDS = new Set(
  critters.flatMap((critter) => critter.eggId ? [critter.eggId] : []),
);

type CritterRecipeSpec = Readonly<{
  recipeKey: string;
  label: string;
  ports: readonly ExplainedPort[];
  priority?: number;
}>;

function semanticPortKey(port: Pick<ExplainedPort, 'direction' | 'materialId' | 'role'>): string {
  return `${port.direction}/${port.materialId}/${port.role}`;
}

function nativeBinding(session: CalculationSession, quantity: CalculatedQuantity): CalculationBinding {
  const evidence = session.evidence(quantity.evidenceKey);
  if (evidence.kind === 'formula') return derived(evidence.trace);
  if (evidence.kind === 'direct') return fact(evidence.metricId, evidence.exact, evidence.sourceId);
  throw new Error(`Critter recipe projection requires native evidence for ${quantity.key}`);
}

function combineRecipeQuantities(args: Readonly<{
  session: CalculationSession;
  builder: ProcessCalculationBundleBuilder;
  key: string;
  label: string;
  quantities: readonly CalculatedQuantity[];
  operation: 'sum' | 'maximum';
}>): CalculatedQuantity {
  if (args.quantities.length === 0) throw new Error(`Cannot combine an empty critter recipe quantity: ${args.key}`);
  if (args.quantities.length === 1) return args.quantities[0];
  const first = args.quantities[0].exact;
  if (first.kind !== 'quantity') throw new Error(`Critter recipe quantity is unknown: ${args.key}`);
  const values: Record<string, CalculationBinding> = {};
  for (const quantity of args.quantities) values[quantity.key] = nativeBinding(args.session, quantity);
  const operands = args.quantities.map((quantity) => input(quantity.key));
  const expression: Expression = args.operation === 'sum' ? add(...operands) : maximum(...operands);
  args.session.registerMetric({ id: args.key, label: args.label, unitId: first.unit.id, kind: 'result' });
  args.session.formulas.register({
    id: `formula.${args.key}`,
    metricId: args.key,
    expression,
    outputUnitId: first.unit.id,
    displayRounding: nearest(9, '求解系数保留 9 位小数'),
    ruleSourceId: 'critter.ecology.source.model-rule',
  });
  const result = args.session.fromTrace(args.session.engine.evaluateFormula(`formula.${args.key}`, { values }));
  args.builder.metric(result);
  return result;
}

function visibleRecipePorts(args: Readonly<{
  session: CalculationSession;
  builder: ProcessCalculationBundleBuilder;
  recipes: readonly CritterRecipeSpec[];
  legacyVisible: readonly ExplainedPort[];
  unitLabel: string;
}>): readonly ExplainedPort[] {
  const semanticKeys = new Set(args.recipes.flatMap((recipe) => recipe.ports.map(semanticPortKey)));
  const visible: ExplainedPort[] = [];
  for (const semanticKey of semanticKeys) {
    const perRecipe = args.recipes.flatMap((recipe, recipeIndex) => {
      const matching = recipe.ports.filter((port) => semanticPortKey(port) === semanticKey);
      if (matching.length === 0) return [];
      const coefficient = combineRecipeQuantities({
        session: args.session,
        builder: args.builder,
        key: `critter.recipe.${recipeIndex}.${semanticKey.replace(/[^a-zA-Z0-9_.-]+/g, '-')}.solver`,
        label: `${recipe.label}的${nameOf(matching[0].materialId)}系数`,
        quantities: matching.map((port) => port.solverCoefficient),
        operation: 'sum',
      });
      return [Object.freeze({ recipeKey: recipe.recipeKey, coefficient, exemplar: matching[0] })];
    });
    if (perRecipe.length === 0) continue;
    const exemplar = perRecipe[0].exemplar;
    // Keep the canvas edge's established representative coefficient while the
    // contributors expose every alternative recipe coefficient independently.
    // Solved totals never use this representative; the LP consumes recipes.
    const representative = args.legacyVisible.find((port) => semanticPortKey(port) === semanticKey)?.solverCoefficient
      ?? combineRecipeQuantities({
        session: args.session,
        builder: args.builder,
        key: `critter.visible.${semanticKey.replace(/[^a-zA-Z0-9_.-]+/g, '-')}.solver`,
        label: `${nameOf(exemplar.materialId)}所选食物路径中的最大系数`,
        quantities: perRecipe.map((item) => item.coefficient),
        operation: 'maximum',
      });
    const player = projectPlayerFlowValue({
      session: args.session,
      key: `critter.visible.${semanticKey.replace(/[^a-zA-Z0-9_.-]+/g, '-')}.player`,
      label: `${nameOf(exemplar.materialId)}每${args.unitLabel}${exemplar.direction === 'input' ? '消耗' : '产出'}`,
      materialId: exemplar.materialId,
      unitLabel: args.unitLabel,
      solverCoefficient: representative,
    });
    args.builder.metric(player);
    visible.push(createExplainedPort({
      portKey: `critter/${semanticKey}`,
      direction: exemplar.direction,
      materialId: exemplar.materialId,
      role: exemplar.role,
      playerValue: player,
      solverCoefficient: representative,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(exemplar.materialId, args.unitLabel) },
      contributors: perRecipe.map((item) => Object.freeze({
        recipeKey: item.recipeKey,
        solverCoefficient: item.coefficient,
      })),
      session: args.session,
    }));
  }
  return Object.freeze(visible);
}

export type CritterCalculationProviderConfig = Readonly<{
  critterId: string;
  critter: CritterConfig;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeReplenish(value: unknown): CritterConfig['replenish'] {
  return value === 'baby' || value === 'egg' || value === 'adult' ? value : DEFAULT_CRITTER_CONFIG.replenish;
}

function normalizeCritterConfig(critterId: string, raw: unknown): CritterConfig {
  const input = isRecord(raw) ? raw : {};
  const {
    biteBreedBoost: ignoredLegacyBiteBreedBoost,
    biteHappyDelta: ignoredLegacyBiteHappyDelta,
    ...runtimeInput
  } = input;
  void ignoredLegacyBiteBreedBoost;
  void ignoredLegacyBiteHappyDelta;
  const happyMods = isRecord(input.happyMods)
    ? { ...(DEFAULT_CRITTER_CONFIG.happyMods ?? {}), ...input.happyMods }
    : DEFAULT_CRITTER_CONFIG.happyMods;
  const normalized: CritterConfig = {
    ...DEFAULT_CRITTER_CONFIG,
    ...runtimeInput,
    tame: typeof input.tame === 'boolean' ? input.tame : DEFAULT_CRITTER_CONFIG.tame,
    fed: typeof input.fed === 'boolean' ? input.fed : DEFAULT_CRITTER_CONFIG.fed,
    happiness: finiteNumber(input.happiness, DEFAULT_CRITTER_CONFIG.happiness),
    replenish: normalizeReplenish(input.replenish),
    ...(happyMods ? { happyMods } : {}),
  } as CritterConfig;
  return normalizeCritterFeeding(normalizeCritterSpecialConfig(critterId, normalized));
}

export function normalizeCritterProviderConfig(raw: unknown): CritterCalculationProviderConfig {
  if (!isRecord(raw) || typeof raw.critterId !== 'string' || !raw.critterId.trim()) {
    throw new Error('Critter Provider config requires critterId');
  }
  return Object.freeze({
    critterId: raw.critterId,
    critter: Object.freeze(normalizeCritterConfig(raw.critterId, raw.critter)),
  });
}

function knownEggIds(calculation: CritterReproductionCalculation): ReadonlySet<string> {
  return new Set([
    ...(calculation.input.eggId ? [calculation.input.eggId] : []),
    ...(calculation.input.eggChances ?? []).map((chance) => chance.egg),
    // Puft 的邻接模型会输出另一个物种的蛋，不能只看静态 chance 表。
    ...(calculation.specialCase === 'puft' ? ['PuftEgg', 'PuftAlphaEgg'] : []),
  ]);
}

function legacySpecialEggFlows(
  calculation: CritterReproductionCalculation,
  legacy: CritterPorts,
): readonly CritterEggFlowCalculation[] {
  const eggs = knownEggIds(calculation);
  const flows: CritterEggFlowCalculation[] = [];
  const add = (direction: 'input' | 'output', materialId: string, rate: number, role: CritterEggFlowRole) => {
    const mass = eggMassKg(materialId);
    if (!eggs.has(materialId) || mass == null || mass <= 0) return;
    flows.push(legacyEggFlow({ eggId: materialId, direction, role, solverRateGsPerCritter: rate }));
  };
  for (const port of legacy.inputs) {
    add('input', port.materialId, port.rate, calculation.input.config.eggSelfLoop === false ? 'self-replacement' : 'self-net');
  }
  for (const port of legacy.outputs) {
    const role: CritterEggFlowRole = port.materialId === calculation.input.eggId
      ? calculation.input.config.eggSelfLoop === false ? 'self-gross' : 'self-net'
      : 'morph';
    add('output', port.materialId, port.rate, role);
  }
  return Object.freeze(flows);
}

function assertOrdinaryPortParity(calculation: CritterReproductionCalculation, legacy: CritterPorts): void {
  const eggs = knownEggIds(calculation);
  const oldRates = new Map<string, number>();
  for (const [direction, ports] of [['input', legacy.inputs], ['output', legacy.outputs]] as const) {
    for (const port of ports) {
      if (!eggs.has(port.materialId)) continue;
      const key = `${direction}/${port.materialId}`;
      oldRates.set(key, (oldRates.get(key) ?? 0) + port.rate);
    }
  }
  const newRates = new Map<string, number>();
  for (const flow of calculation.eggFlows) {
    const key = `${flow.direction}/${flow.eggId}`;
    newRates.set(key, (newRates.get(key) ?? 0) + flow.solverRateGsPerCritter);
  }
  const keys = new Set([...oldRates.keys(), ...newRates.keys()]);
  for (const key of keys) {
    const oldRate = oldRates.get(key) ?? 0;
    const newRate = newRates.get(key) ?? 0;
    const scale = Math.max(1, Math.abs(oldRate), Math.abs(newRate));
    if (Math.abs(oldRate - newRate) > 1e-9 * scale) {
      throw new Error(`Critter reproduction shadow mismatch ${calculation.input.critterId}/${key}: ${oldRate} != ${newRate}`);
    }
  }
}

function critterCapabilityConfig(
  critterId: string,
  config: CritterConfig,
): CritterCalculationProviderConfig {
  return Object.freeze({
    critterId,
    critter: Object.freeze(normalizeCritterSpecialConfig(critterId, config)),
  });
}

/**
 * Egg material discovery must place a real ranch configuration, not the
 * advanced "external egg loop" view of an arbitrary catalog configuration.
 *
 * Normal ranches are tame, fed and groomed. Glum ranches are tame, unfed and
 * ungroomed. Both keep their own replacement eggs inside the ranch so the
 * published egg port is the actual net surplus/deficit.
 */
function eggRanchCapabilityConfig(
  critterId: string,
  requested: CritterConfig,
  mode: 'normal' | 'glum',
  overrides: Partial<CritterConfig> = {},
): CritterCalculationProviderConfig {
  const normal = mode === 'normal';
  const config: CritterConfig = {
    ...requested,
    tame: true,
    fed: normal,
    happiness: 0,
    replenish: 'adult',
    incubator: false,
    feeder: undefined,
    milked: false,
    considerMorphs: false,
    deathProduct: 'meat',
    eggSelfLoop: true,
    cullAtCycles: undefined,
    receiveBites: false,
    happyMods: { groomed: normal },
    ...overrides,
  };
  config.happiness = computeHappiness(config, critterId);
  return critterCapabilityConfig(critterId, config);
}

function eggCapabilitySelectors(
  ports: CritterPorts,
  direction: 'input' | 'output',
): ProviderCapability<CritterCalculationProviderConfig>['expose'] {
  const selected = direction === 'input' ? ports.inputs : ports.outputs;
  return Object.freeze(selected
    .filter((port) => CRITTER_EGG_IDS.has(port.materialId))
    .map((port) => Object.freeze({ direction, materialId: port.materialId })));
}

/**
 * Capabilities publish only ports introduced by the selected operation. The
 * full witness bundle remains attached to the placement intent, but unrelated
 * food/death outputs must not become discovery anchors for that operation.
 */
function addedCapabilityPorts(
  baseline: CritterPorts,
  witness: CritterPorts,
): ProviderCapability<CritterCalculationProviderConfig>['expose'] {
  const baselineKeys = new Set([
    ...baseline.inputs.map((port) => `input:${port.materialId}`),
    ...baseline.outputs.map((port) => `output:${port.materialId}`),
  ]);
  const seen = new Set<string>();
  const exposed: Array<Readonly<{ direction: 'input' | 'output'; materialId: string }>> = [];
  const add = (direction: 'input' | 'output', materialId: string) => {
    const key = `${direction}:${materialId}`;
    if (baselineKeys.has(key) || seen.has(key)) return;
    seen.add(key);
    exposed.push(Object.freeze({ direction, materialId }));
  };
  witness.inputs.forEach((port) => add('input', port.materialId));
  witness.outputs.forEach((port) => add('output', port.materialId));
  return Object.freeze(exposed);
}

function feederCapability(
  critterId: string,
  requested: CritterConfig,
  feeder: 'milk' | 'ink',
): ProviderCapability<CritterCalculationProviderConfig> | undefined {
  if (isBeeHive(critterId) || critterId === 'Glom') return undefined;
  const next: CritterConfig = {
    ...requested,
    feeder,
  };
  if (next.happinessMode !== 'cycle') next.happiness = computeHappiness(next, critterId);
  const config = critterCapabilityConfig(critterId, next);
  const materialId = FEEDER_MATERIAL[feeder];
  if (!critterCalculationRecord(critterId, config.critter).ports.inputs.some((port) => port.materialId === materialId)) {
    return undefined;
  }
  return Object.freeze({
    capabilityId: `feeder:${feeder}`,
    label: feeder === 'milk' ? '直饮器（咸乳）' : '直饮器（墨汁）',
    visibility: 'advanced',
    existingTarget: true,
    config,
    expose: Object.freeze([{ direction: 'input' as const, materialId }]),
  });
}

function milkingCapability(
  critterId: string,
  requested: CritterConfig,
  mode: 'new' | 'existing',
): ProviderCapability<CritterCalculationProviderConfig> | undefined {
  const milk = MILKABLE[critterId];
  if (!milk) return undefined;
  const next: CritterConfig = mode === 'new'
    ? {
        ...requested,
        tame: true,
        fed: true,
        happinessMode: undefined,
        milked: true,
        happyMods: { ...(requested.happyMods ?? {}), groomed: true },
      }
    : { ...requested, milked: true };
  next.happiness = computeHappiness(next, critterId);
  const config = critterCapabilityConfig(critterId, next);
  if (!critterCalculationRecord(critterId, config.critter).ports.outputs.some((port) => port.materialId === milk.element)) {
    return undefined;
  }
  return Object.freeze({
    capabilityId: 'milking',
    label: `挤奶（${nameOf(milk.element)}）`,
    visibility: 'advanced',
    existingTarget: true,
    config,
    expose: Object.freeze([{ direction: 'output' as const, materialId: milk.element }]),
  });
}

function evaluateCritterProvider(
  context: ProcessCalculationContext<CritterCalculationProviderConfig>,
): ProcessCalculationBundle {
  const config = context.config;
  if (context.identity.entityId !== config.critterId) {
    throw new Error(`Critter Provider identity mismatch: ${context.identity.entityId} != ${config.critterId}`);
  }
  const record = critterCalculationRecord(config.critterId, config.critter);
  const calculation = record.reproduction;
  if (calculation.specialCase === 'ordinary') assertOrdinaryPortParity(calculation, record.ports);

  const session = new CalculationSession(CRITTER_CALCULATION_PROVIDER_ID);
  const legacyFlows = calculation.specialCase === 'ordinary' ? [] : legacySpecialEggFlows(calculation, record.ports);
  const reproduction = calculation.specialCase === 'ordinary'
    ? buildCritterReproductionEvidence(session, calculation)
    : buildCritterSpecialEvidence({
      session,
      record,
      legacyEggFlows: legacyFlows,
      unitLabel: context.identity.unitLabel,
    });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: CRITTER_CALCULATION_PROVIDER_ID,
    providerVersion: CRITTER_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: CRITTER_CALCULATION_PROVIDER_ID,
      providerVersion: CRITTER_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: config,
    session,
  });
  const ecology = buildCritterEcologyEvidence({
    session,
    critterId: config.critterId,
    config: config.critter,
    unitLabel: context.identity.unitLabel,
    coveredPorts: reproduction.ports,
    legacy: record.ports,
    turnover: record.turnover,
  });
  reproduction.metrics.forEach((metric) => builder.metric(metric));
  ecology.metrics.forEach((metric) => builder.metric(metric));
  const allPorts = Object.freeze([...reproduction.ports, ...ecology.ports]);
  const explainedForSource = (
    source: Readonly<{ materialId: string; rate: number }>,
    direction: 'input' | 'output',
  ): ExplainedPort => {
    const ecologyPort = ecology.recipePortBySource.get(source);
    if (ecologyPort) return ecologyPort;
    const candidates = reproduction.ports.filter((port) => (
      port.direction === direction && port.materialId === source.materialId
    ));
    if (candidates.length !== 1) {
      throw new Error(`Critter recipe source is not uniquely explained: ${direction}/${source.materialId}`);
    }
    return candidates[0];
  };
  const recipeSpecs: readonly CritterRecipeSpec[] = record.ports.meta.multiFood
    ? Object.freeze(record.ports.meta.foodPorts.map((food, foodIndex, foods) => {
      const recipeKey = `critter/food/${food.foodId}`;
      const sourcePorts = [
        ...record.ports.meta.sharedInputs.map((port) => ({ port, direction: 'input' as const })),
        { port: food.inPort, direction: 'input' as const },
        ...record.ports.meta.sharedOutputs.map((port) => ({ port, direction: 'output' as const })),
        ...(food.outPort ? [{ port: food.outPort, direction: 'output' as const }] : []),
        ...(food.extraOutputs ?? []).map((port) => ({ port, direction: 'output' as const })),
      ];
      return Object.freeze({
        recipeKey,
        label: `${context.identity.entityName} · 食用${nameOf(food.foodId)}`,
        ports: Object.freeze(sourcePorts.map(({ port, direction }) => explainedForSource(port, direction))),
        priority: 9 - foodIndex,
      });
    }))
    : Object.freeze([Object.freeze({
      recipeKey: 'critter-current-config',
      label: context.identity.entityName,
      ports: allPorts,
    })]);
  recipeSpecs.forEach((recipe) => builder.recipe(
    recipe.recipeKey,
    recipe.label,
    recipe.ports,
    { priority: recipe.priority },
  ));
  const visiblePorts = record.ports.meta.multiFood
    ? visibleRecipePorts({
      session,
      builder,
      recipes: recipeSpecs,
      legacyVisible: allPorts,
      unitLabel: context.identity.unitLabel,
    })
    : allPorts;
  visiblePorts.forEach((port) => builder.visiblePort(port));

  if (calculation.specialCase === 'no-egg') {
    builder.diagnostic({
      level: 'info',
      code: 'critter-reproduction-not-applicable',
      message: '该过程没有普通蛋繁殖端口。',
    });
  }
  return builder.build(reproduction.conditions);
}

export const critterCalculationProvider: CalculationProvider<CritterCalculationProviderConfig> = Object.freeze({
  id: CRITTER_CALCULATION_PROVIDER_ID,
  version: CRITTER_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '小动物生态',
    owner: 'calculation-provider/critter',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeCritterProviderConfig,
  evaluate: evaluateCritterProvider,
  capabilities(identity: ProcessIdentity, baseConfig?: unknown) {
    const critterId = identity.entityId;
    const eggId = critters.find((critter) => critter.id === critterId)?.eggId;
    const requested = isRecord(baseConfig) && typeof baseConfig.critterId === 'string'
      ? normalizeCritterProviderConfig(baseConfig).critter
      : DEFAULT_CRITTER_CONFIG;
    const capabilities: ProviderCapability<CritterCalculationProviderConfig>[] = [];

    const milkFeeder = feederCapability(critterId, requested, 'milk');
    if (milkFeeder) capabilities.push(milkFeeder);
    const inkFeeder = feederCapability(critterId, requested, 'ink');
    if (inkFeeder) capabilities.push(inkFeeder);
    const milking = milkingCapability(critterId, requested, 'new');
    if (milking) capabilities.push(milking);

    const tendingMaterial = critterId === 'DivergentBeetle'
      ? SWEETLE_TENDING_ID
      : critterId === 'DivergentWorm'
        ? GRUBGRUB_TENDING_ID
        : undefined;
    if (tendingMaterial) {
      const tendingBaseline = critterCapabilityConfig(critterId, {
        ...requested,
        provideTending: false,
      });
      const tending = critterCapabilityConfig(critterId, {
        ...requested,
        provideTending: true,
      });
      const expose = addedCapabilityPorts(
        critterCalculationRecord(critterId, tendingBaseline.critter).ports,
        critterCalculationRecord(critterId, tending.critter).ports,
      );
      if (expose.some((selector) => selector.direction === 'output' && selector.materialId === tendingMaterial)) {
        capabilities.push(Object.freeze({
          capabilityId: 'provide-plant-tending',
          label: '提供植物照料',
          visibility: 'advanced',
          config: tending,
          expose,
        }));
      }
    }

    if (critterId === 'Mosquito') {
      const biteBaseline = critterCapabilityConfig(critterId, {
        ...requested,
        provideBites: false,
      });
      const bite = critterCapabilityConfig(critterId, {
        ...requested,
        provideBites: true,
      });
      const expose = addedCapabilityPorts(
        critterCalculationRecord(critterId, biteBaseline.critter).ports,
        critterCalculationRecord(critterId, bite.critter).ports,
      );
      if (expose.some((selector) => selector.direction === 'output' && selector.materialId === MOSQUITO_BITE_ID)) {
        capabilities.push(Object.freeze({
          capabilityId: 'provide-mosquito-bites',
          label: '提供蚋虱叮咬',
          visibility: 'advanced',
          config: bite,
          expose,
        }));
      }
    } else {
      const alreadyIncludesBitePenalty = requested.receiveBites === true;
      const receiveBaseline = critterCapabilityConfig(critterId, {
        ...requested,
        receiveBites: false,
      });
      const receiveBites = critterCapabilityConfig(critterId, {
        ...requested,
        receiveBites: true,
        happiness: alreadyIncludesBitePenalty ? requested.happiness : requested.happiness - 1,
      });
      const expose = addedCapabilityPorts(
        critterCalculationRecord(critterId, receiveBaseline.critter).ports,
        critterCalculationRecord(critterId, receiveBites.critter).ports,
      );
      if (expose.some((selector) => selector.direction === 'input' && selector.materialId === MOSQUITO_BITE_ID)) {
        capabilities.push(Object.freeze({
          capabilityId: 'receive-mosquito-bites',
          label: '接受蚋虱叮咬',
          visibility: 'advanced',
          config: receiveBites,
          expose,
        }));
      }
    }

    if (eggId && isRanchable(critterId)) {
      const normalRanch = eggRanchCapabilityConfig(critterId, requested, 'normal', {
        ...(isPuft(critterId) && !isPuftPrince(critterId) ? { princeNearby: true } : {}),
      });
      const normalEggOutputs = eggCapabilitySelectors(
        critterCalculationRecord(critterId, normalRanch.critter).ports,
        'output',
      );
      if (normalEggOutputs.length > 0) {
        capabilities.push(Object.freeze({
          capabilityId: 'normal-ranch-egg-output',
          label: '正常养殖',
          visibility: 'recommended',
          config: normalRanch,
          expose: normalEggOutputs,
        }));
      }

      // Without a nearby prince, a normally ranched non-prince Puft produces
      // prince eggs instead of its own species egg.
      if (isPuft(critterId) && !isPuftPrince(critterId)) {
        const princeEggRanch = eggRanchCapabilityConfig(critterId, requested, 'normal', {
          princeNearby: false,
        });
        const princeEggOutputs = eggCapabilitySelectors(
          critterCalculationRecord(critterId, princeEggRanch.critter).ports,
          'output',
        );
        if (princeEggOutputs.length > 0) {
          capabilities.push(Object.freeze({
            capabilityId: 'normal-ranch-puft-alpha-egg-output',
            label: '正常养殖 · 无贵族邻近',
            visibility: 'recommended',
            config: princeEggRanch,
            expose: princeEggOutputs,
          }));
        }
      }

      const glumRanch = eggRanchCapabilityConfig(critterId, requested, 'glum', {
        ...(isPuft(critterId) && !isPuftPrince(critterId) ? { princeNearby: true } : {}),
      });
      const glumEggInputs = eggCapabilitySelectors(
        critterCalculationRecord(critterId, glumRanch.critter).ports,
        'input',
      );
      if (glumEggInputs.length > 0) {
        capabilities.push(Object.freeze({
          capabilityId: 'glum-ranch-egg-input',
          label: '郁闷养殖',
          visibility: 'recommended',
          config: glumRanch,
          expose: glumEggInputs,
        }));
      }
    }

    const liveBaseline = critterCapabilityConfig(critterId, {
      ...requested,
      deathProduct: 'meat',
    });
    const liveHarvest = critterCapabilityConfig(critterId, {
      ...requested,
      deathProduct: 'live',
    });
    const liveExpose = addedCapabilityPorts(
      critterCalculationRecord(critterId, liveBaseline.critter).ports,
      critterCalculationRecord(critterId, liveHarvest.critter).ports,
    ).filter((selector) => selector.direction === 'output');
    if (liveExpose.length > 0) {
      capabilities.push(Object.freeze({
        capabilityId: 'live-harvest',
        label: '活体取出',
        visibility: 'advanced',
        config: liveHarvest,
        expose: Object.freeze(liveExpose),
      }));
    }

    const morphPrerequisites: Partial<CritterConfig> = {
      tame: true,
      fed: true,
      happiness: 4,
      ...(isMooRepro(critterId) ? { spaceAccess: true } : {}),
    };
    const morphBaseline = critterCapabilityConfig(critterId, {
      ...requested,
      ...morphPrerequisites,
      considerMorphs: false,
    });
    const considerMorphs = critterCapabilityConfig(critterId, {
      ...requested,
      ...morphPrerequisites,
      considerMorphs: true,
    });
    const morphExpose = addedCapabilityPorts(
      critterCalculationRecord(critterId, morphBaseline.critter).ports,
      critterCalculationRecord(critterId, considerMorphs.critter).ports,
    ).filter((selector) => selector.direction === 'output');
    if (morphExpose.length > 0) {
      capabilities.push(Object.freeze({
        capabilityId: 'consider-morphs',
        label: '考虑变种',
        visibility: 'advanced',
        config: considerMorphs,
        expose: Object.freeze(morphExpose),
      }));
    }

    if (isPacuCleaner(critterId)) {
      const purificationBaseline = critterCapabilityConfig(critterId, {
        ...requested,
        pacuCleanerPurificationEnabled: false,
      });
      const purification = critterCapabilityConfig(critterId, {
        ...requested,
        pacuCleanerPurificationEnabled: true,
      });
      const expose = addedCapabilityPorts(
        critterCalculationRecord(critterId, purificationBaseline.critter).ports,
        critterCalculationRecord(critterId, purification.critter).ports,
      );
      if (expose.length > 0) {
        capabilities.push(Object.freeze({
          capabilityId: 'pacu-cleaner-purification',
          label: '大嘴鱼净化',
          visibility: 'advanced',
          config: purification,
          expose,
        }));
      }
    }

    if (isBeeHive(critterId)) {
      const uranium = critterCapabilityConfig(critterId, {
        ...requested,
        beeHiveMode: 'uranium',
      });
      for (const output of ['baby', 'adult'] as const) {
        const live = critterCapabilityConfig(critterId, {
          ...requested,
          beeHiveMode: 'live',
          beeHiveOutput: output,
        });
        const expose = addedCapabilityPorts(
          critterCalculationRecord(critterId, uranium.critter).ports,
          critterCalculationRecord(critterId, live.critter).ports,
        ).filter((selector) => selector.direction === 'output');
        if (expose.length === 0) continue;
        capabilities.push(Object.freeze({
          capabilityId: `bee-hive-live-${output}`,
          label: output === 'baby' ? '蜂巢活体 · 幼虫' : '蜂巢活体 · 成蜂',
          visibility: 'advanced',
          config: live,
          expose: Object.freeze(expose),
        }));
      }
    }
    return Object.freeze(capabilities);
  },
  resolveCapabilityTarget(identity: ProcessIdentity, capabilityId: string, baseConfig?: unknown) {
    const critterId = identity.entityId;
    const current = normalizeCritterProviderConfig(baseConfig).critter;
    if (capabilityId === 'feeder:milk' || capabilityId === 'feeder:ink') {
      if (isBeeHive(critterId) || critterId === 'Glom') {
        return Object.freeze({ kind: 'incompatible' as const, reason: '这个实体不能使用小动物直饮器' });
      }
      const feeder = capabilityId === 'feeder:milk' ? 'milk' : 'ink';
      if (current.feeder && current.feeder !== feeder) {
        return Object.freeze({
          kind: 'conflict' as const,
          reason: `已经配置${current.feeder === 'milk' ? '咸乳' : '墨汁'}直饮器，请先在驱动详情中关闭或修改`,
        });
      }
      const capability = feederCapability(critterId, current, feeder);
      if (!capability) return Object.freeze({ kind: 'incompatible' as const, reason: '当前配置无法生成直饮器输入端口' });
      return Object.freeze({ kind: current.feeder === feeder ? 'already-active' as const : 'available' as const, capability });
    }
    if (capabilityId === 'milking') {
      const milk = MILKABLE[critterId];
      if (!milk) return Object.freeze({ kind: 'incompatible' as const, reason: '这个物种不能挤奶' });
      const capability = milkingCapability(critterId, current, 'existing');
      if (!capability) {
        const reason = milk.mode === 'fertility' && (!current.tame || current.happiness < 1)
          ? '当前海马需要驯化且幸福度不低于 1，才能产生卵浆端口'
          : !current.fed
            ? '当前小动物未喂食，不能产生挤奶端口'
            : '当前配置不能产生有效挤奶产物，请先调整动物状态';
        return Object.freeze({ kind: 'conflict' as const, reason });
      }
      return Object.freeze({ kind: current.milked ? 'already-active' as const : 'available' as const, capability });
    }
    return Object.freeze({ kind: 'incompatible' as const, reason: '这个小动物 Provider 不支持所选能力' });
  },
  scenarios(identity: ProcessIdentity, baseConfig?: unknown) {
    const critterId = identity.entityId;
    const requested = isRecord(baseConfig) && typeof baseConfig.critterId === 'string'
      ? normalizeCritterProviderConfig(baseConfig).critter
      : DEFAULT_CRITTER_CONFIG;
    const base = normalizeCritterSpecialConfig(critterId, { ...requested });
    const scenarios: Array<Readonly<{
      scenarioId: string;
      label: string;
      config: CritterCalculationProviderConfig;
    }>> = [];
    const add = (scenarioId: string, label: string, overrides: Partial<CritterConfig>) => {
      scenarios.push(Object.freeze({
        scenarioId,
        label,
        config: Object.freeze({
          critterId,
          critter: Object.freeze(normalizeCritterSpecialConfig(critterId, { ...base, ...overrides })),
        }),
      }));
    };
    add('current', '当前设置', {});
    add('tame-happy-fed', '驯化 · 快乐 · 喂食', { tame: true, fed: true, happiness: 4 });
    add('tame-happy-boundary', '驯化 · 快乐边界', { tame: true, fed: true, happiness: 1 });
    add('tame-glum-boundary', '驯化 · 郁闷边界', { tame: true, fed: true, happiness: -1 });
    add('tame-miserable-boundary', '驯化 · 痛苦边界', { tame: true, fed: true, happiness: -10 });
    add('wild-fed', '野生 · 喂食', { tame: false, fed: true, happiness: 0 });
    add('tame-unfed', '驯化 · 未喂食', { tame: true, fed: false, happiness: 12 });
    add('baby-replenish', '补充幼崽', { replenish: 'baby' });
    add('egg-replenish-incubator', '补充蛋 · 孵化器', { replenish: 'egg', incubator: true });
    add('external-egg-loop', '本体蛋外部循环', { eggSelfLoop: false });
    add('morphs', '考虑变种', { considerMorphs: true });
    add('early-cull', '提前处死', { cullAtCycles: 10, deathProduct: 'meat' });
    add('live-harvest', '活体取出', { deathProduct: 'live' });
    const milkFeederScenario = { ...base, happinessMode: undefined, feeder: 'milk' as const };
    milkFeederScenario.happiness = computeHappiness(milkFeederScenario, critterId);
    add('feeder-milk', '咸乳直饮器', milkFeederScenario);
    const inkFeederScenario = { ...base, happinessMode: undefined, feeder: 'ink' as const };
    inkFeederScenario.happiness = computeHappiness(inkFeederScenario, critterId);
    add('feeder-ink', '墨汁直饮器', inkFeederScenario);

    const foodIds = critterFoods(critterId).map((item) => item.id);
    if (foodIds.length >= 2) {
      add('multi-food', '多食物并行', { foodIds: foodIds.slice(0, 2) });
    }
    const shear = critterShearSpec(critterId);
    if (shear) {
      add('shearing', '满足修剪条件', {
        shear: true,
        fed: true,
        happiness: 4,
        ...(shear.requiredFood ? { foodIds: [shear.requiredFood] } : {}),
      });
      add('shearing-off', '关闭修剪', { shear: false });
    }
    if (isMilkable(critterId)) {
      add('milking', '启用挤奶', { milked: true, fed: true, tame: true, happiness: 5 });
    }
    if (critterId === 'SeaHorse') {
      add('seahorse-fertility-reserve', '海马繁殖力全部用于保种', {
        milked: true,
        fed: true,
        tame: true,
        happiness: 1,
        cullAtCycles: 4,
      });
      add('seahorse-elderly-window', '海马老年产蛋窗口', {
        milked: true,
        fed: true,
        tame: true,
        happiness: 5,
        replenish: 'adult',
      });
    }
    if (isSnail(critterId)) add('dryland', '干地缓螺', { habitat: 'dryland', fed: true, happiness: 4 });
    if (isCrabWood(critterId)) add('oakshell-ethanol-cell', '木壳蟹位于乙醇格', { crabWoodMoltCell: 'ethanol', fed: true, happiness: 4 });
    if (isChameleon(critterId)) add('chlorine-blocked', '氯气排放受阻', { chameleonChlorineEnabled: false });
    if (isPacuCleaner(critterId)) add('purification', '启用污水净化', { pacuCleanerPurificationEnabled: true });
    if (isMooRepro(critterId)) {
      add('moo-no-space', '海牛无太空视野', { spaceAccess: false });
      add('moo-morphs', '海牛考虑变种', { spaceAccess: true, considerMorphs: true });
    }
    if (isPuft(critterId)) {
      add('puft-prince-nearby', '飞鱼邻近贵族', { princeNearby: true });
      add('puft-prince-absent', '飞鱼贵族空窗', { princeNearby: false });
    }
    if (isBeeHive(critterId)) {
      add('bee-hive-uranium', '蜂巢转换铀矿', { beeHiveMode: 'uranium' });
      add('bee-hive-live-baby', '蜂巢输出幼虫', { beeHiveMode: 'live', beeHiveOutput: 'baby' });
      add('bee-hive-live-adult', '蜂巢输出成蜂', { beeHiveMode: 'live', beeHiveOutput: 'adult' });
    }
    // Explicit food selections in the catalog must remain represented even
    // when a special scenario above replaces the chosen diet.
    const requestedFoodIds = critterFoodIds(base);
    if (requestedFoodIds.length > 0) add('catalog-food', '目录食物分支', { foodIds: requestedFoodIds });
    return Object.freeze(scenarios);
  },
});
