import { U60_RECREATION, u60RecreationByProcessId } from '../../data/u60Recreation';
import { nameOf } from '../../data/database';
import { facilityUseMaterialId } from '../../data/virtualResources';
import {
  DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER,
  HOT_TUB_BLEACH_KG_PER_SECOND,
  duplicantFacilityByProcessId,
  duplicantFacilityCalculatedUsesPerCycle,
  duplicantFacilityPorts,
  duplicantFacilityUseStats,
  normalizeDuplicantFacilityUsesPerCycle,
  normalizeHotTubOccupancy,
  processById,
  type DuplicantFacilityDef,
  type DuplicantFacilityUseStats,
  type ProcPort,
  type Process,
} from '../../data/processes';
import {
  add,
  derived,
  divide,
  fact,
  input,
  multiply,
  quantity,
  quantitiesNear,
  type CalculationBinding,
} from '../../explain/core';
import type { DuplicantFacilityRuntimeConfig, MinionModel } from '../../types';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationProvider,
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

export const DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID = 'duplicant-facility';
export const DUPLICANT_FACILITY_CALCULATION_PROVIDER_VERSION = 7;

export type NormalizedDuplicantFacilityRuntimeConfig = Readonly<{
  lit: boolean;
  spaceRacerTurbo?: true;
  occupancy: number;
  useMode: 'calculated' | 'manual';
  usesPerCycle: number;
  minionModel: MinionModel;
}>;

export type DuplicantFacilityCalculationProviderConfig = Readonly<{
  processId: string;
  facility: NormalizedDuplicantFacilityRuntimeConfig;
}>;

const SOURCE_GAME = 'duplicant-facility.source.game-data';
const SOURCE_SETTING = 'duplicant-facility.source.current-setting';
const SOURCE_USE_RULE = 'duplicant-facility.source.use-frequency-rule';
const SOURCE_LIGHT_RULE = 'duplicant-facility.source.light-speed-rule';
const SOURCE_STEADY_RULE = 'duplicant-facility.source.steady-state-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function processIdFromConfig(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.processId === 'string') return raw.processId;
  const process = isRecord(raw.process) ? raw.process : undefined;
  const identity = process && isRecord(process.identity) ? process.identity : undefined;
  return identity && typeof identity.processId === 'string' ? identity.processId : undefined;
}

function normalizeRuntime(
  processId: string,
  raw: unknown,
): NormalizedDuplicantFacilityRuntimeConfig {
  const input = isRecord(raw) ? raw : {};
  const def = duplicantFacilityByProcessId.get(processId);
  if (!def) {
    return Object.freeze({ lit: false, occupancy: 1, useMode: 'calculated', usesPerCycle: 1, minionModel: 'standard' });
  }
  const minionModel = input.minionModel === 'bionic' ? 'bionic' : 'standard';
  const calculated = duplicantFacilityCalculatedUsesPerCycle(def.kind, minionModel);
  const useMode = def.kind !== 'waste' && input.useMode === 'manual' ? 'manual' : 'calculated';
  const usesPerCycle = useMode === 'manual'
    ? normalizeDuplicantFacilityUsesPerCycle(
        typeof input.usesPerCycle === 'number' ? input.usesPerCycle : undefined,
        calculated,
      )
    : calculated;
  return Object.freeze({
    lit: input.lit === true && u60RecreationByProcessId(processId)?.acceptsLight !== false,
    ...(processId === U60_RECREATION.spaceRacer.processId && input.spaceRacerTurbo === true ? { spaceRacerTurbo: true } : {}),
    occupancy: def.kind === 'hotTub'
      ? normalizeHotTubOccupancy(typeof input.occupancy === 'number' ? input.occupancy : undefined)
      : 1,
    useMode,
    usesPerCycle,
    minionModel,
  });
}

export function normalizeDuplicantFacilityProviderConfig(
  raw: unknown,
): DuplicantFacilityCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Duplicant-facility Provider requires a process configuration');
  const processId = processIdFromConfig(raw);
  const process = processId ? processById.get(processId) : undefined;
  if (!process || process.calculation.providerId !== DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID) {
    throw new Error(`Duplicant-facility Provider cannot resolve catalog process: ${processId ?? '(missing)'}`);
  }
  const nodeData = isRecord(raw.nodeData) ? raw.nodeData : undefined;
  const requested = isRecord(raw.facility)
    ? raw.facility
    : isRecord(raw.duplicantFacility)
      ? raw.duplicantFacility
      : nodeData && isRecord(nodeData.duplicantFacility)
        ? nodeData.duplicantFacility
        : {};
  return Object.freeze({ processId: process.id, facility: normalizeRuntime(process.id, requested) });
}

function registerSemantics(session: CalculationSession): void {
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前设施设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_USE_RULE, label: '设施使用频率规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_LIGHT_RULE, label: '明亮工作区速度规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_STEADY_RULE, label: '设施长期稳态规则', kind: 'model-rule' });
}

function fixedCoefficient(
  session: CalculationSession,
  port: ProcPort,
  index: number,
  direction: 'input' | 'output',
  sourceId: typeof SOURCE_GAME | typeof SOURCE_STEADY_RULE = SOURCE_GAME,
): CalculatedQuantity {
  const metricId = `duplicant-facility.fixed.${direction}.${index}.solver-rate`;
  const unitId = solverFlowUnitId(port.materialId);
  session.registerMetric({
    id: metricId,
    label: `${nameOf(port.materialId)}${direction === 'input' ? '固定输入量' : '固定产出量'}`,
    unitId,
    kind: 'fact',
  });
  return session.direct(metricId, quantity(port.rate, session.semantics.units.get(unitId)), sourceId);
}

type HotTubCoefficient = Readonly<{
  coefficient: CalculatedQuantity;
  supportingMetrics: readonly CalculatedQuantity[];
}>;

function hotTubCoefficient(
  session: CalculationSession,
  port: ProcPort,
  stats: DuplicantFacilityUseStats,
  config: NormalizedDuplicantFacilityRuntimeConfig,
): HotTubCoefficient {
  const speedMetric = 'duplicant-facility.hot-tub.work-speed';
  const baseSpeedMetric = 'duplicant-facility.hot-tub.base-speed';
  const lightBonusMetric = 'duplicant-facility.hot-tub.light-bonus';
  session.registerMetric({ id: baseSpeedMetric, label: '基础使用速度', unitId: 'scalar', kind: 'fact' });
  session.registerMetric({ id: lightBonusMetric, label: '明亮工作区使用速度加成', unitId: 'scalar', kind: 'setting' });
  session.registerMetric({ id: speedMetric, label: '当前使用速度', unitId: 'scalar', kind: 'derived' });
  session.formulas.register({
    id: 'formula.duplicant-facility.hot-tub.work-speed',
    metricId: speedMetric,
    expression: add(input(baseSpeedMetric), input(lightBonusMetric)),
    outputUnitId: 'scalar',
    ruleSourceId: SOURCE_LIGHT_RULE,
  });
  const speedTrace = session.engine.evaluateFormula('formula.duplicant-facility.hot-tub.work-speed', {
    values: {
      [baseSpeedMetric]: fact(baseSpeedMetric, quantity(1, session.semantics.units.get('scalar')), SOURCE_LIGHT_RULE),
      [lightBonusMetric]: fact(
        lightBonusMetric,
        quantity(config.lit ? DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER - 1 : 0, session.semantics.units.get('scalar')),
        SOURCE_SETTING,
      ),
    },
  });
  const speed = session.fromTrace(speedTrace);
  if (speed.exact.kind !== 'quantity' || Math.abs(speed.exact.value - stats.workSpeed) > 1e-9) {
    throw new Error('Hot-tub light-speed formula no longer matches duplicantFacilityUseStats');
  }

  const activeRateMetric = 'duplicant-facility.hot-tub.active-bleach-rate';
  const baseSecondsMetric = 'duplicant-facility.hot-tub.base-use-seconds';
  const cycleMetric = 'duplicant-facility.hot-tub.cycle-duration';
  const occupancyMetric = 'duplicant-facility.hot-tub.occupancy';
  const resultMetric = 'duplicant-facility.hot-tub.solver-rate';
  const unitId = solverFlowUnitId(port.materialId);
  session.registerMetric({ id: activeRateMetric, label: '浴缸运行期间的漂白石消耗速率', unitId, kind: 'fact' });
  session.registerMetric({ id: baseSecondsMetric, label: '每次使用的基础运行时长', unitId: 'second', kind: 'fact' });
  session.registerMetric({ id: cycleMetric, label: '每周期时长', unitId: 'cycle', kind: 'fact' });
  session.registerMetric({ id: occupancyMetric, label: '平均同时使用人数', unitId: 'scalar', kind: 'setting' });
  session.registerMetric({ id: resultMetric, label: '每人次分摊的漂白石消耗量', unitId, kind: 'result' });
  session.formulas.register({
    id: 'formula.duplicant-facility.hot-tub.solver-rate',
    metricId: resultMetric,
    expression: divide(
      multiply(
        input(activeRateMetric),
        divide(input(baseSecondsMetric), input(speedMetric)),
      ),
      multiply(input(cycleMetric), input(occupancyMetric)),
    ),
    outputUnitId: unitId,
    ruleSourceId: SOURCE_STEADY_RULE,
  });
  const bindings: Record<string, CalculationBinding> = {
    [activeRateMetric]: fact(
      activeRateMetric,
      quantity(HOT_TUB_BLEACH_KG_PER_SECOND * 1000, session.semantics.units.get(unitId)),
      SOURCE_GAME,
    ),
    [baseSecondsMetric]: fact(
      baseSecondsMetric,
      quantity(stats.baseUseSeconds, session.semantics.units.get('second')),
      SOURCE_GAME,
    ),
    [cycleMetric]: fact(cycleMetric, quantity(1, session.semantics.units.get('cycle')), SOURCE_GAME),
    [speedMetric]: derived(speedTrace),
    [occupancyMetric]: fact(
      occupancyMetric,
      quantity(stats.occupancy, session.semantics.units.get('scalar')),
      SOURCE_SETTING,
    ),
  };
  const coefficient = session.fromTrace(session.engine.evaluateFormula(
    'formula.duplicant-facility.hot-tub.solver-rate',
    { values: bindings },
  ));
  return Object.freeze({ coefficient, supportingMetrics: Object.freeze([speed]) });
}

function assertPortParity(
  process: Process,
  port: ProcPort,
  calculated: CalculatedQuantity,
  session: CalculationSession,
): void {
  const expected = quantity(port.rate, session.semantics.units.get(solverFlowUnitId(port.materialId)));
  if (calculated.exact.kind !== 'quantity' || !quantitiesNear(calculated.exact, expected)) {
    throw new Error(`Duplicant-facility Provider no longer matches ${process.id}/${port.materialId}`);
  }
}

function evaluateDuplicantFacilityProvider(
  context: ProcessCalculationContext<DuplicantFacilityCalculationProviderConfig>,
): ProcessCalculationBundle {
  const process = processById.get(context.config.processId);
  if (!process || process.calculation.providerId !== DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID) {
    throw new Error(`Duplicant facility disappeared from the catalog: ${context.config.processId}`);
  }
  if (context.identity.processId !== process.id || context.identity.entityId !== process.entityId) {
    throw new Error('Duplicant-facility Provider identity does not match the selected process');
  }
  const def = duplicantFacilityByProcessId.get(process.id);
  const stats = duplicantFacilityUseStats(process.id, context.config.facility);
  const effective = def
    ? duplicantFacilityPorts(process.id, context.config.facility)
    : { inputs: process.inputs, outputs: process.outputs };
  const session = new CalculationSession(DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID,
    providerVersion: DUPLICANT_FACILITY_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID,
      providerVersion: DUPLICANT_FACILITY_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  const canonical = def
    ? duplicantFacilityPorts(process.id, { spaceRacerTurbo: context.config.facility.spaceRacerTurbo })
    : { inputs: process.inputs, outputs: process.outputs };
  const baseRows = def
    ? [
        ...canonical.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
        ...canonical.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
      ]
    : [
        ...process.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
        ...process.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
      ];
  const effectiveRows = [
    ...effective.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...effective.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  const explainedPorts = effectiveRows.map(({ port, index, direction }, rowIndex) => {
    const base = baseRows[rowIndex];
    if (!base || base.direction !== direction || base.index !== index || base.port.materialId !== port.materialId) {
      throw new Error(`Duplicant-facility port ordering changed for ${process.id}`);
    }
    let supportingMetrics: readonly CalculatedQuantity[] = [];
    const useMaterialId = facilityUseMaterialId(process.id, context.config.facility.spaceRacerTurbo);
    const isUseInput = direction === 'input' && port.materialId === useMaterialId;
    const solverCoefficient = !def
      ? fixedCoefficient(session, port, index, direction)
      : def.kind === 'hotTub' && direction === 'input' && port.materialId === 'BleachStone'
        ? (() => {
            if (!stats) throw new Error('Hot-tub calculation requires authoritative use stats');
            const hot = hotTubCoefficient(session, base.port, stats, context.config.facility);
            supportingMetrics = hot.supportingMetrics;
            return hot.coefficient;
          })()
        : fixedCoefficient(
            session,
            port,
            index,
            direction,
            isUseInput ? SOURCE_STEADY_RULE : SOURCE_GAME,
          );
    assertPortParity(process, port, solverCoefficient, session);
    builder.metric(solverCoefficient);
    supportingMetrics.forEach((metric) => builder.metric(metric));
    const playerValue = projectPlayerFlowValue({
      session,
      key: `duplicant-facility.port.${direction}.${index}.player`,
      label: `${nameOf(port.materialId)}${direction === 'input' ? '每周期消耗量' : '每周期产出量'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      scaleBasis: context.identity.scaleBasis,
      solverCoefficient,
    });
    builder.metric(playerValue);
    const explained = createExplainedPort({
      portKey: `${process.id}/${direction}/${port.materialId}/material/${index}`,
      direction,
      materialId: port.materialId,
      ...(port.itemMaterial ? { itemMaterial: port.itemMaterial } : {}),
      role: 'material',
      playerValue,
      solverCoefficient,
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel, context.identity.scaleBasis),
      },
      session,
    });
    builder.visiblePort(explained);
    return explained;
  });
  builder.recipe(process.id, process.name, explainedPorts);
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  processId: string,
  facility: DuplicantFacilityRuntimeConfig,
): ProviderScenario<DuplicantFacilityCalculationProviderConfig> {
  return Object.freeze({
    scenarioId,
    label,
    config: Object.freeze({ processId, facility: normalizeRuntime(processId, facility) }),
  });
}

function runtimeKey(config: NormalizedDuplicantFacilityRuntimeConfig): string {
  return `${config.minionModel}/${config.useMode}/${config.usesPerCycle}/${config.lit ? 1 : 0}/${config.occupancy}/${config.spaceRacerTurbo ? 1 : 0}`;
}

function providerScenarios(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<DuplicantFacilityCalculationProviderConfig>[] {
  const process = processById.get(identity.processId);
  if (!process || process.calculation.providerId !== DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID) return Object.freeze([]);
  let current = normalizeRuntime(process.id, {});
  if (baseConfig != null) {
    try {
      current = normalizeDuplicantFacilityProviderConfig(baseConfig).facility;
    } catch {
      current = normalizeRuntime(process.id, {});
    }
  }
  const def = duplicantFacilityByProcessId.get(process.id);
  if (!def) return Object.freeze([scenario('fixed-use', '固定单次账本', process.id, current)]);
  if (def.kind === 'waste') return Object.freeze([scenario('calculated', '每人每周期固定使用一次', process.id, current)]);
  const candidates = [
    scenario('current', '当前设施设置', process.id, current),
    scenario('calculated-standard', '标准复制人按模型频率使用', process.id, { minionModel: 'standard', useMode: 'calculated', lit: false, occupancy: 1 }),
    scenario('manual-fractional', '手动设置 0.4 人次/周期·人', process.id, {
      useMode: 'manual',
      usesPerCycle: 0.4,
      lit: false,
      occupancy: 1,
    }),
  ];
  if (def.kind === 'spaceRacer' || (def.kind !== 'hotTub' && def.kind !== 'shower' && !u60RecreationByProcessId(process.id))) {
    candidates.push(scenario('calculated-bionic', '仿生人按模型频率使用', process.id, {
      minionModel: 'bionic',
      useMode: 'calculated',
      lit: false,
      occupancy: 1,
    }));
  }
  if (def.kind === 'drink' || def.kind === 'sauna' || def.kind === 'hotTub' || def.kind === 'sandpit') {
    candidates.push(scenario('lit', '明亮工作区', process.id, {
      useMode: 'calculated',
      lit: true,
      occupancy: 1,
    }));
  }
  if (def.kind === 'hotTub') {
    candidates.push(
      scenario('shared-four', '明亮工作区、四人同时使用', process.id, {
        useMode: 'calculated',
        lit: true,
        occupancy: 4,
      }),
      scenario('manual-shared-four', '手动 0.25 人次、四人同时使用', process.id, {
        useMode: 'manual',
        usesPerCycle: 0.25,
        lit: true,
        occupancy: 4,
      }),
    );
  }
  if (def.kind === 'spaceRacer') {
    candidates.push(scenario('turbo', '涡轮模式', process.id, { ...current, spaceRacerTurbo: true }));
  }
  const seen = new Set<string>();
  return Object.freeze(candidates.filter((item) => {
    const key = runtimeKey(item.config.facility);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }));
}

export const duplicantFacilityCalculationProvider: CalculationProvider<DuplicantFacilityCalculationProviderConfig> = Object.freeze({
  id: DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID,
  version: DUPLICANT_FACILITY_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '人物卫生与娱乐设施',
    owner: 'calculation-provider/duplicant-facility',
    maturity: 'native' as const,
    evidencePolicy: Object.freeze({ mode: 'native-only' as const }),
  }),
  normalize: normalizeDuplicantFacilityProviderConfig,
  evaluate: evaluateDuplicantFacilityProvider,
  capabilities(identity: ProcessIdentity, baseConfig?: unknown) {
    const process = processById.get(identity.processId);
    const useMaterialId = process ? facilityUseMaterialId(process.id) : undefined;
    if (!process
      || process.calculation.providerId !== DUPLICANT_FACILITY_CALCULATION_PROVIDER_ID
      || !useMaterialId) {
      return Object.freeze([]);
    }
    let current = normalizeRuntime(process.id, {});
    if (baseConfig != null) {
      try {
        current = normalizeDuplicantFacilityProviderConfig(baseConfig).facility;
      } catch {
        current = normalizeRuntime(process.id, {});
      }
    }
    const modes = process.id === U60_RECREATION.spaceRacer.processId
      ? [{ ...current, spaceRacerTurbo: undefined }, { ...current, spaceRacerTurbo: true as const }]
      : [current];
    return Object.freeze(modes.flatMap((facility) => {
      const materialId = facilityUseMaterialId(process.id, facility.spaceRacerTurbo)!;
      const inputIndex = duplicantFacilityPorts(process.id, facility).inputs.findIndex((port) => port.materialId === materialId);
      if (inputIndex < 0) return [];
      return [Object.freeze({
        capabilityId: facility.spaceRacerTurbo ? 'facility-use-input:turbo' : 'facility-use-input',
        label: nameOf(materialId),
        visibility: 'recommended',
        config: Object.freeze({ processId: process.id, facility }),
        expose: Object.freeze([
          Object.freeze({
            direction: 'input' as const,
            materialId,
            portKey: `${process.id}/input/${materialId}/material/${inputIndex}`,
          }),
        ]),
      } satisfies ProviderCapability<DuplicantFacilityCalculationProviderConfig>)];
    }));
  },
  scenarios: providerScenarios,
});

export function calculateDuplicantFacilityBundleForCheck(
  process: Process,
  facility: DuplicantFacilityRuntimeConfig,
): ProcessCalculationBundle {
  const config = normalizeDuplicantFacilityProviderConfig({ processId: process.id, facility });
  return evaluateDuplicantFacilityProvider({
    identity: Object.freeze({
      processId: process.id,
      kind: process.kind,
      entityId: process.entityId,
      entityName: process.entityName,
      unitLabel: process.unitLabel,
      ...(process.scaleBasis ? { scaleBasis: process.scaleBasis } : {}),
    }),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [process.id],
  });
}
