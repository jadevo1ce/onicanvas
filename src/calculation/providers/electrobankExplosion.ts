import { nameOf } from '../../data/database';
import {
  ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT,
  ELECTROBANK_EXPLOSION_PROCESS_SPECS,
  electrobankExplosionProcessSpec,
  type ElectrobankExplosionProcessSpec,
} from '../../data/electrobankModel';
import { physicalKgForCatalogAmount } from '../../data/itemUnitModel';
import {
  derived,
  fact,
  input,
  multiply,
  quantity,
  quantitiesNear,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculationProvider,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_ID = 'electrobank-explosion';
export const ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_VERSION = 2;

type ElectrobankExplosionProviderConfig = Readonly<{
  spec: ElectrobankExplosionProcessSpec;
}>;

const SOURCE_GAME = 'electrobank-explosion.source.game-data';
const SOURCE_RULE = 'electrobank-explosion.source.simplified-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function processIdFromRaw(raw: unknown): string | undefined {
  if (isRecord(raw) && isRecord(raw.spec) && typeof raw.spec.processId === 'string') return raw.spec.processId;
  if (!isRecord(raw) || !isRecord(raw.process) || !isRecord(raw.process.identity)) return undefined;
  return typeof raw.process.identity.processId === 'string' ? raw.process.identity.processId : undefined;
}

function normalizeExplosionConfig(raw: unknown): ElectrobankExplosionProviderConfig {
  const spec = electrobankExplosionProcessSpec(processIdFromRaw(raw) ?? '');
  if (!spec) throw new Error('Electrobank Explosion Provider requires an explosion process');
  return Object.freeze({ spec });
}

function registerUnits(session: CalculationSession): void {
  const register = (id: string, symbol: string, dimension: Record<string, number>, scale: number) => {
    if (!session.semantics.units.has(id)) session.semantics.units.register({ id, symbol, dimension, scale });
  };
  register('electrobank-explosion/event/second/process', '次/s·单位过程', { event: 1, time: -1, instance: -1 }, 600);
  register('electrobank-explosion/g/event', 'g/次', { mass: 1, event: -1 }, 0.001);
  // Heat 的求解基准是 kDTU/s；1 kDTU/次 × 1 次/周期 = 1/600 kDTU/s。
  register('electrobank-explosion/kDTU/event', 'kDTU/次', { heat: 1, event: -1 }, 1 / 600);
}

function evaluateExplosion(
  context: ProcessCalculationContext<ElectrobankExplosionProviderConfig>,
): ProcessCalculationBundle {
  const spec = context.config.spec;
  if (context.identity.processId !== spec.processId || context.identity.entityId !== spec.entityId) {
    throw new Error('Electrobank Explosion Provider identity does not match normalized process');
  }

  const session = new CalculationSession(ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_ID);
  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏物品数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_RULE, label: '简化爆炸规则', kind: 'model-rule' });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_ID,
    providerVersion: ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_ID,
      providerVersion: ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_VERSION,
      spec,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: context.config,
    session,
  });

  const bindings: Record<string, CalculationBinding> = {};
  const direct = (id: string, label: string, unitId: string, value: number, sourceId = SOURCE_RULE) => {
    session.registerMetric({ id, label, unitId, kind: 'fact' });
    const calculated = session.direct(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    bindings[id] = fact(id, calculated.exact, sourceId);
    return id;
  };
  const formula = (id: string, label: string, unitId: string, expression: Expression) => {
    session.registerMetric({ id, label, unitId, kind: 'result' });
    const formulaId = `formula.${id}`;
    session.formulas.register({ id: formulaId, metricId: id, expression, outputUnitId: unitId, ruleSourceId: SOURCE_RULE });
    const trace = session.engine.evaluateFormula(formulaId, { values: bindings });
    const calculated = session.fromTrace(trace);
    bindings[id] = derived(trace);
    builder.metric(calculated);
    return calculated;
  };

  const eventRate = direct(
    'electrobank-explosion.event-rate',
    '爆炸事件频率',
    'electrobank-explosion/event/second/process',
    spec.eventsPerCycle / 600,
  );
  const portRows = [
    {
      direction: 'input' as const,
      materialId: spec.inputMaterialId,
      expectedRate: spec.inputRateGs,
      amountPerEvent: physicalKgForCatalogAmount(spec.inputMaterialId, 1) * 1000,
      amountUnitId: 'electrobank-explosion/g/event',
      amountLabel: `每次爆炸消耗的${nameOf(spec.inputMaterialId)}质量`,
      solverUnitId: 'g/second/process',
    },
    ...spec.outputs.map((output) => output.materialId === 'Heat'
      ? {
        direction: 'output' as const,
        materialId: output.materialId,
        expectedRate: output.rate,
        amountPerEvent: spec.heatKDTUPerEvent,
        amountUnitId: 'electrobank-explosion/kDTU/event',
        amountLabel: '每次爆炸释放热量',
        solverUnitId: 'kDTU/second/process',
      }
      : {
        direction: 'output' as const,
        materialId: output.materialId,
        expectedRate: output.rate,
        amountPerEvent: output.materialId === 'Fallout'
          ? ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT * 1000
          : physicalKgForCatalogAmount(output.materialId, 1) * 1000,
        amountUnitId: 'electrobank-explosion/g/event',
        amountLabel: `每次爆炸产出的${nameOf(output.materialId)}质量`,
        solverUnitId: 'g/second/process',
      }),
  ];

  const ports = portRows.map((row, index) => {
    const prefix = `electrobank-explosion.${row.direction}.${row.materialId}.${index}`;
    const amount = direct(
      `${prefix}.amount-per-event`,
      row.amountLabel,
      row.amountUnitId,
      row.amountPerEvent,
      row.materialId === 'Heat' || row.materialId === 'Fallout' ? SOURCE_RULE : SOURCE_GAME,
    );
    const solverCoefficient = formula(
      `${prefix}.solver-rate`,
      `${nameOf(row.materialId)}平均流量`,
      row.solverUnitId,
      multiply(input(eventRate), input(amount)),
    );
    const expected = quantity(row.expectedRate, session.semantics.units.get(row.solverUnitId));
    if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
      throw new Error(`Electrobank Explosion Provider no longer matches ${spec.processId} ${row.materialId}`);
    }
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${prefix}.player-rate`,
      label: `${nameOf(row.materialId)}每周期${row.direction === 'input' ? '消耗量' : '产出量'}`,
      materialId: row.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    builder.metric(playerValue);
    const port = createExplainedPort({
      portKey: `${spec.processId}/${row.direction}/${row.materialId}/explosion/${index}`,
      direction: row.direction,
      materialId: row.materialId,
      role: row.materialId === 'Heat' ? 'heat' : 'material',
      playerValue,
      solverCoefficient,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(row.materialId, context.identity.unitLabel), digits: 2 },
      session,
    });
    builder.visiblePort(port);
    return port;
  });

  builder.recipe(spec.processId, spec.name, ports);
  return builder.build();
}

export const electrobankExplosionCalculationProvider: CalculationProvider<ElectrobankExplosionProviderConfig> = Object.freeze({
  id: ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_ID,
  version: ELECTROBANK_EXPLOSION_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '移动电源爆炸',
    owner: 'calculation-provider/electrobank-explosion',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeExplosionConfig,
  evaluate: evaluateExplosion,
  scenarios(identity: ProcessIdentity, baseConfig?: unknown) {
    if (!electrobankExplosionProcessSpec(identity.processId)) return Object.freeze([]);
    const config = normalizeExplosionConfig(baseConfig);
    return Object.freeze([
      Object.freeze({ scenarioId: 'simplified-default', label: '每周期一次爆炸', config }),
    ]);
  },
});

export const ELECTROBANK_EXPLOSION_PROVIDER_PROCESS_IDS = Object.freeze(
  ELECTROBANK_EXPLOSION_PROCESS_SPECS.map((spec) => spec.processId),
);
