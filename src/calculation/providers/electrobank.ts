import { nameOf } from '../../data/database';
import {
  ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT,
  ELECTROBANK_CAPACITY_J,
  ELECTROBANK_CHARGE_RATE_W,
  ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT,
  ELECTROBANK_PROCESS_SPECS,
  electrobankProcessOutputs,
  electrobankProcessSpec,
  type ElectrobankDischargerProcessSpec,
  type ElectrobankProcessSpec,
} from '../../data/electrobankModel';
import { physicalKgForCatalogAmount } from '../../data/itemUnitModel';
import {
  add,
  derived,
  divide,
  fact,
  input,
  multiply,
  quantity,
  quantitiesNear,
  subtract,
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

export const ELECTROBANK_CALCULATION_PROVIDER_ID = 'electrobank';
export const ELECTROBANK_CALCULATION_PROVIDER_VERSION = 1;

type ElectrobankProviderConfig = Readonly<{
  spec: ElectrobankProcessSpec;
}>;

const SOURCE_GAME = 'electrobank.source.game-data';
const SOURCE_DECOMPILED = 'electrobank.source.decompiled-mechanism';
const SOURCE_RULE = 'electrobank.source.energy-rule';
const SOURCE_ATOMIC_RULE = 'electrobank.source.atomic-steady-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function processIdFromRaw(raw: unknown): string | undefined {
  if (isRecord(raw) && isRecord(raw.spec) && typeof raw.spec.processId === 'string') return raw.spec.processId;
  if (!isRecord(raw) || !isRecord(raw.process) || !isRecord(raw.process.identity)) return undefined;
  return typeof raw.process.identity.processId === 'string' ? raw.process.identity.processId : undefined;
}

function normalizeElectrobankConfig(raw: unknown): ElectrobankProviderConfig {
  const spec = electrobankProcessSpec(processIdFromRaw(raw) ?? '');
  if (!spec) throw new Error('Electrobank Provider requires a registered electrobank process');
  return Object.freeze({ spec });
}

function isAtomicDischarger(spec: ElectrobankProcessSpec): spec is ElectrobankDischargerProcessSpec & {
  batteryKind: 'atomic';
  atomic: NonNullable<ElectrobankDischargerProcessSpec['atomic']>;
} {
  return 'batteryKind' in spec && spec.batteryKind === 'atomic' && spec.atomic != null;
}

function registerUnits(session: CalculationSession): void {
  const register = (id: string, symbol: string, dimension: Record<string, number>, scale: number) => {
    if (!session.semantics.units.has(id)) session.semantics.units.register({ id, symbol, dimension, scale });
  };
  register('electrobank/joule/second/process', 'J/s·台', { energy: 1, time: -1, instance: -1 }, 600);
  register('electrobank/joule/event', 'J/个', { energy: 1, event: -1 }, 1);
  register('electrobank/joule/process', 'J/台', { energy: 1, instance: -1 }, 1);
  register('electrobank/event/process', '个/台', { event: 1, instance: -1 }, 1);
  register('electrobank/event/second/process', '个/s·台', { event: 1, time: -1, instance: -1 }, 600);
  register('electrobank/g/event', 'g/个', { mass: 1, event: -1 }, 0.001);
  register('electrobank/kDTU/event', 'kDTU/个', { heat: 1, event: -1 }, 1 / 600);
}

function evaluateElectrobank(
  context: ProcessCalculationContext<ElectrobankProviderConfig>,
): ProcessCalculationBundle {
  const spec = context.config.spec;
  if (context.identity.processId !== spec.processId || context.identity.entityId !== spec.entityId) {
    throw new Error('Electrobank Provider identity does not match normalized process');
  }
  const session = new CalculationSession(ELECTROBANK_CALCULATION_PROVIDER_ID);
  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_DECOMPILED, label: '反编译移动电源机制', kind: 'game-data' });
  session.registerSource({ id: SOURCE_RULE, label: '移动电源能量守恒', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_ATOMIC_RULE, label: '原子能移动电源稳态口径', kind: 'model-rule' });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: ELECTROBANK_CALCULATION_PROVIDER_ID,
    providerVersion: ELECTROBANK_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: ELECTROBANK_CALCULATION_PROVIDER_ID,
      providerVersion: ELECTROBANK_CALCULATION_PROVIDER_VERSION,
      spec,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: context.config,
    session,
  });

  const bindings: Record<string, CalculationBinding> = {};
  const direct = (id: string, label: string, unitId: string, value: number, sourceId = SOURCE_GAME) => {
    session.registerMetric({ id, label, unitId, kind: 'fact' });
    const calculated = session.direct(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    bindings[id] = fact(id, calculated.exact, sourceId);
    return id;
  };
  const formula = (
    id: string,
    label: string,
    unitId: string,
    expression: Expression,
    sourceId = SOURCE_RULE,
  ) => {
    session.registerMetric({ id, label, unitId, kind: 'result' });
    const formulaId = `formula.${id}`;
    session.formulas.register({ id: formulaId, metricId: id, expression, outputUnitId: unitId, ruleSourceId: sourceId });
    const trace = session.engine.evaluateFormula(formulaId, { values: bindings });
    const calculated = session.fromTrace(trace);
    bindings[id] = derived(trace);
    builder.metric(calculated);
    return calculated;
  };

  let eventRate;
  if (isAtomicDischarger(spec)) {
    const oneReplacement = direct(
      'electrobank.atomic.replacement-event',
      '每台放电器使用的原子能移动电源',
      'electrobank/event/process',
      1,
      SOURCE_DECOMPILED,
    );
    const lifetime = direct(
      'electrobank.atomic.lifetime',
      '原子能移动电源寿命',
      'second',
      spec.atomic.lifetimeSeconds,
      SOURCE_DECOMPILED,
    );
    eventRate = formula(
      'electrobank.event-rate',
      '原子能移动电源更换频率',
      'electrobank/event/second/process',
      divide(input(oneReplacement), input(lifetime)),
      SOURCE_ATOMIC_RULE,
    );

    const stablePower = direct(
      'electrobank.atomic.stable-power',
      '长期稳定发电功率',
      'electrobank/joule/second/process',
      spec.powerGeneratedW,
      SOURCE_ATOMIC_RULE,
    );
    const nameplatePower = direct(
      'electrobank.atomic.nameplate-power',
      '放电器铭牌功率',
      'electrobank/joule/second/process',
      spec.nameplatePowerGeneratedW,
      SOURCE_GAME,
    );
    const initialEnergy = direct(
      'electrobank.atomic.initial-energy',
      '原子能移动电源初始电量',
      'electrobank/joule/process',
      spec.atomic.initialChargeJ,
      SOURCE_GAME,
    );
    const selfChargePower = direct(
      'electrobank.atomic.self-charge-power',
      '原子能移动电源自充功率',
      'electrobank/joule/second/process',
      spec.atomic.selfChargeW,
      SOURCE_DECOMPILED,
    );
    const netDraw = formula(
      'electrobank.atomic.burst-net-draw',
      '初始缓冲净放电功率',
      'electrobank/joule/second/process',
      subtract(input(nameplatePower), input(selfChargePower)),
      SOURCE_ATOMIC_RULE,
    );
    if (spec.atomic.burstNetDrawW > 0) {
      formula(
        'electrobank.atomic.burst-duration',
        '铭牌功率持续时间',
        'second',
        divide(input(initialEnergy), input(netDraw.key)),
        SOURCE_ATOMIC_RULE,
      );
    }
    const lifetimeEnergy = formula(
      'electrobank.atomic.lifetime-energy',
      '生命周期理论总电量',
      'electrobank/joule/process',
      add(input(initialEnergy), multiply(input(selfChargePower), input(lifetime))),
      SOURCE_ATOMIC_RULE,
    );
    formula(
      'electrobank.atomic.lifetime-average-power',
      '生命周期理论平均功率',
      'electrobank/joule/second/process',
      divide(input(lifetimeEnergy.key), input(lifetime)),
      SOURCE_ATOMIC_RULE,
    );
    // 稳态功率是公开事实指标；把它挂入 Bundle，防止只出现在 trace 依赖里而无法审查。
    const stableEvidence = session.evidence(stablePower);
    if (stableEvidence.kind !== 'direct') throw new Error('Atomic stable power must remain a direct model fact');
  } else {
    const transferPowerW = spec.entityId === 'ElectrobankCharger'
      ? ELECTROBANK_CHARGE_RATE_W
      : spec.powerGeneratedW;
    const power = direct(
      'electrobank.transfer-power',
      spec.entityId === 'ElectrobankCharger' ? '实际充电功率' : '放电功率',
      'electrobank/joule/second/process',
      transferPowerW,
    );
    const capacity = direct(
      'electrobank.capacity',
      '每个移动电源容量',
      'electrobank/joule/event',
      ELECTROBANK_CAPACITY_J,
    );
    eventRate = formula(
      'electrobank.event-rate',
      '移动电源充放电频率',
      'electrobank/event/second/process',
      divide(input(power), input(capacity)),
    );
  }

  const rows = [
    { direction: 'input' as const, materialId: spec.inputMaterialId, expectedRate: spec.inputRateGs },
    ...electrobankProcessOutputs(spec).map((output) => ({
      direction: 'output' as const,
      materialId: output.materialId,
      expectedRate: output.rate,
    })),
  ];

  const ports = rows.map((row, index) => {
    const prefix = `electrobank.${row.direction}.${row.materialId}.${index}`;
    const isHeat = row.materialId === 'Heat';
    const amountUnitId = isHeat ? 'electrobank/kDTU/event' : 'electrobank/g/event';
    const amountPerEvent = isHeat
      ? ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT
      : row.materialId === 'Fallout'
        ? ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT * 1000
        : physicalKgForCatalogAmount(row.materialId, 1) * 1000;
    const amount = direct(
      `${prefix}.amount-per-event`,
      isHeat ? '每次到期爆炸释放热量' : `每个${nameOf(row.materialId)}的质量`,
      amountUnitId,
      amountPerEvent,
      isAtomicDischarger(spec) && (isHeat || row.materialId === 'Fallout') ? SOURCE_ATOMIC_RULE : SOURCE_GAME,
    );
    const solverUnitId = isHeat ? 'kDTU/second/process' : 'g/second/process';
    const solverCoefficient = formula(
      `${prefix}.solver-rate`,
      `${nameOf(row.materialId)}${row.direction === 'input' ? '消耗' : '产出'}流量`,
      solverUnitId,
      multiply(input(eventRate.key), input(amount)),
      isAtomicDischarger(spec) ? SOURCE_ATOMIC_RULE : SOURCE_RULE,
    );
    const expected = quantity(row.expectedRate, session.semantics.units.get(solverUnitId));
    if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
      throw new Error(`Electrobank Provider no longer matches ${spec.processId} ${row.materialId}`);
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
      portKey: `${spec.processId}/${row.direction}/${row.materialId}/electrobank/${index}`,
      direction: row.direction,
      materialId: row.materialId,
      role: isHeat ? 'heat' : 'material',
      playerValue,
      solverCoefficient,
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(row.materialId, context.identity.unitLabel),
        digits: row.materialId === 'SelfChargingElectrobank' ? 4 : 2,
      },
      session,
    });
    builder.visiblePort(port);
    return port;
  });
  builder.recipe(spec.processId, spec.name, ports);
  return builder.build();
}

export const electrobankCalculationProvider: CalculationProvider<ElectrobankProviderConfig> = Object.freeze({
  id: ELECTROBANK_CALCULATION_PROVIDER_ID,
  version: ELECTROBANK_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '移动电源充放电',
    owner: 'calculation-provider/electrobank',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeElectrobankConfig,
  evaluate: evaluateElectrobank,
  scenarios(identity: ProcessIdentity, baseConfig?: unknown) {
    if (!electrobankProcessSpec(identity.processId)) return Object.freeze([]);
    const config = normalizeElectrobankConfig(baseConfig);
    return Object.freeze([
      Object.freeze({ scenarioId: 'catalog-default', label: '当前移动电源机制', config }),
    ]);
  },
});

export const ELECTROBANK_PROVIDER_PROCESS_IDS = Object.freeze(
  ELECTROBANK_PROCESS_SPECS.map((spec) => spec.processId),
);
