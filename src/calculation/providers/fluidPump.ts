import { nameOf } from '../../data/database';
import { fluidPumpSpecForProcessId } from '../../data/fluidPumpModel';
import { quantity } from '../../explain/core';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculationProvider,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderScenario,
} from '../runtime';
import type { CatalogProviderConfig } from './processConfig';
import { playerFlowUnitId, projectPlayerFlowValue, solverFlowUnitId } from './playerFlow';

export const FLUID_PUMP_CALCULATION_PROVIDER_ID = 'fluid-pump';
export const FLUID_PUMP_CALCULATION_PROVIDER_VERSION = 1;

const SOURCE_GAME = 'fluid-pump.source.game-data';

function isCatalogConfig(value: unknown): value is CatalogProviderConfig {
  if (!value || typeof value !== 'object') return false;
  const process = (value as { process?: unknown }).process;
  return !!process && typeof process === 'object'
    && Array.isArray((process as { inputs?: unknown }).inputs)
    && Array.isArray((process as { outputs?: unknown }).outputs);
}

function assertReviewedPumpConfig(config: CatalogProviderConfig) {
  const spec = fluidPumpSpecForProcessId(config.process.identity.processId);
  if (!spec || spec.entityId !== config.process.identity.entityId) {
    throw new Error(`Fluid Pump Provider rejected process ${config.process.identity.processId}`);
  }
  const input = config.process.inputs[0];
  const output = config.process.outputs[0];
  if (config.process.inputs.length !== 1
    || config.process.outputs.length !== 1
    || input?.materialId !== spec.materialId
    || output?.materialId !== spec.materialId
    || input.rate !== spec.throughputGs
    || output.rate !== spec.throughputGs) {
    throw new Error(`Fluid Pump Provider ports drifted from ${spec.processId}`);
  }
  return spec;
}

function evaluateFluidPump(
  context: ProcessCalculationContext<CatalogProviderConfig>,
): ProcessCalculationBundle {
  const spec = assertReviewedPumpConfig(context.config);
  const session = new CalculationSession(FLUID_PUMP_CALCULATION_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '游戏反编译数据', kind: 'game-data' });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: FLUID_PUMP_CALCULATION_PROVIDER_ID,
    providerVersion: FLUID_PUMP_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: FLUID_PUMP_CALCULATION_PROVIDER_ID,
      providerVersion: FLUID_PUMP_CALCULATION_PROVIDER_VERSION,
      process: context.config.process,
      activeRecipeIds: context.activeRecipeIds,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: context.config,
    session,
  });

  const flowUnitId = solverFlowUnitId(spec.materialId);
  const throughputKey = 'fluid-pump.throughput';
  session.registerMetric({
    id: throughputKey,
    label: `${nameOf(spec.entityId)}满负荷输送速度`,
    unitId: flowUnitId,
    kind: 'fact',
  });
  const throughput = session.direct(
    throughputKey,
    quantity(spec.throughputGs, session.semantics.units.get(flowUnitId)),
    SOURCE_GAME,
  );
  builder.metric(throughput);

  const powerKey = 'fluid-pump.nameplate-power';
  session.registerMetric({
    id: powerKey,
    label: `${nameOf(spec.entityId)}运行时耗电功率`,
    unitId: 'watt/process',
    kind: 'fact',
  });
  builder.metric(session.direct(
    powerKey,
    quantity(spec.powerW, session.semantics.units.get('watt/process')),
    SOURCE_GAME,
  ));

  const makePort = (direction: 'input' | 'output') => {
    const playerValue = projectPlayerFlowValue({
      session,
      key: `fluid-pump.${direction}.player`,
      label: `${nameOf(spec.materialId)}每台${direction === 'input' ? '抽取' : '送出'}量`,
      materialId: spec.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient: throughput,
    });
    builder.metric(playerValue);
    return createExplainedPort({
      portKey: `${spec.processId}/${direction}/${spec.materialId}/material/0`,
      direction,
      materialId: spec.materialId,
      role: 'material',
      playerValue,
      solverCoefficient: throughput,
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(spec.materialId, context.identity.unitLabel),
        digits: 2,
      },
      session,
    });
  };
  const ports = [makePort('input'), makePort('output')];
  ports.forEach((port) => builder.visiblePort(port));
  builder.recipe(spec.processId, `${nameOf(spec.entityId)}（${nameOf(spec.materialId)}）`, ports);
  return builder.build();
}

export const fluidPumpCalculationProvider: CalculationProvider<CatalogProviderConfig> = Object.freeze({
  id: FLUID_PUMP_CALCULATION_PROVIDER_ID,
  version: FLUID_PUMP_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '气液泵输送',
    owner: 'calculation-provider/fluid-pump',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize(rawConfig: unknown) {
    if (!isCatalogConfig(rawConfig)) throw new Error('Fluid Pump Provider requires a catalog process snapshot');
    assertReviewedPumpConfig(rawConfig);
    return rawConfig;
  },
  evaluate: evaluateFluidPump,
  scenarios(_identity: ProcessIdentity, baseConfig?: unknown) {
    if (!isCatalogConfig(baseConfig)) return Object.freeze([]);
    assertReviewedPumpConfig(baseConfig);
    const scenarios: ProviderScenario<CatalogProviderConfig>[] = [Object.freeze({
      scenarioId: 'catalog-default',
      label: '满负荷输送',
      config: baseConfig,
    })];
    return Object.freeze(scenarios);
  },
});
