import { nameOf } from '../../data/database';
import {
  DEFAULT_RESEARCH_REACTOR_NODE_CONFIG,
  RESEARCH_REACTOR_COOLANT_BATCH_KG,
  RESEARCH_REACTOR_COOLANT_CAPACITY_KG,
  RESEARCH_REACTOR_COOLANT_OUTPUT_TEMP_C,
  RESEARCH_REACTOR_DIRECT_HEAT_KDTU_S,
  RESEARCH_REACTOR_FUEL_CAPACITY_KG,
  RESEARCH_REACTOR_ID,
  RESEARCH_REACTOR_MAX_VENT_PRESSURE_KG,
  RESEARCH_REACTOR_MELTDOWN_TEMP_C,
  RESEARCH_REACTOR_REACTION_MASS_TARGET_KG,
  RESEARCH_REACTOR_WASTE_DUMP_KG,
  normalizeResearchReactorNodeConfig,
  researchReactorNodePorts,
} from '../../data/researchReactorModel';
import { quantity, quantitiesNear } from '../../explain/core';
import type { ResearchReactorNodeConfig } from '../../types';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculationProvider,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderCapability,
  type ProviderScenario,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const RESEARCH_REACTOR_CALCULATION_PROVIDER_ID = 'research-reactor';
export const RESEARCH_REACTOR_CALCULATION_PROVIDER_VERSION = 1;

type ResearchReactorProviderConfig = Readonly<{
  researchReactor: Required<ResearchReactorNodeConfig>;
}>;

const SOURCE_GAME = 'research-reactor.source.decompiled-game-data';
const SOURCE_SETTING = 'research-reactor.source.current-setting';
const SOURCE_RULE = 'research-reactor.source.coolant-ledger';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawConfig(raw: Record<string, unknown>): ResearchReactorNodeConfig {
  if (isRecord(raw.researchReactor)) return raw.researchReactor;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.researchReactor)) {
    return raw.nodeData.researchReactor;
  }
  return {};
}

function normalizeConfig(raw: unknown): ResearchReactorProviderConfig {
  if (!isRecord(raw)) throw new Error('Research Reactor Provider requires an object config');
  return Object.freeze({
    researchReactor: Object.freeze(normalizeResearchReactorNodeConfig(rawConfig(raw))),
  });
}

function evaluateResearchReactor(
  context: ProcessCalculationContext<ResearchReactorProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== RESEARCH_REACTOR_ID) {
    throw new Error('Research Reactor Provider identity does not match NuclearReactor');
  }
  const model = researchReactorNodePorts(context.config.researchReactor);
  const session = new CalculationSession(RESEARCH_REACTOR_CALCULATION_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '当前游戏反编译数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前反应堆模式', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '水冷却剂稳态热量账', kind: 'model-rule' });

  const builder = new ProcessCalculationBundleBuilder({
    providerId: RESEARCH_REACTOR_CALCULATION_PROVIDER_ID,
    providerVersion: RESEARCH_REACTOR_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: RESEARCH_REACTOR_CALCULATION_PROVIDER_ID,
      providerVersion: RESEARCH_REACTOR_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: context.config,
    session,
  });

  const metric = (
    id: string,
    label: string,
    unitId: string,
    value: number,
    sourceId = SOURCE_GAME,
  ) => {
    session.registerMetric({
      id,
      label,
      unitId,
      kind: sourceId === SOURCE_SETTING ? 'setting' : sourceId === SOURCE_RULE ? 'result' : 'fact',
    });
    const calculated = session.direct(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    builder.metric(calculated);
    return calculated;
  };

  metric('research-reactor.fuel-capacity', '燃料仓容量', 'kg', RESEARCH_REACTOR_FUEL_CAPACITY_KG);
  metric('research-reactor.active-fuel-target', '反应堆芯目标燃料', 'kg', RESEARCH_REACTOR_REACTION_MASS_TARGET_KG);
  metric('research-reactor.direct-heat', '满堆芯直接反应热', 'kDTU/second/process', RESEARCH_REACTOR_DIRECT_HEAT_KDTU_S);
  metric('research-reactor.coolant-batch', '内部冷却剂批量', 'kg', RESEARCH_REACTOR_COOLANT_BATCH_KG);
  metric('research-reactor.coolant-capacity', '冷却剂储量上限', 'kg', RESEARCH_REACTOR_COOLANT_CAPACITY_KG);
  metric('research-reactor.waste-dump', '核废料单次排放量', 'kg', RESEARCH_REACTOR_WASTE_DUMP_KG);
  metric('research-reactor.vent-pressure', '排放口压力上限', 'kg', RESEARCH_REACTOR_MAX_VENT_PRESSURE_KG);
  metric('research-reactor.meltdown-temperature', '熔毁温度', 'celsius', RESEARCH_REACTOR_MELTDOWN_TEMP_C);
  metric(
    'research-reactor.mode-marker',
    '当前输出模式',
    'scalar',
    model.meta.config.mode === 'coolant' ? 1 : 0,
    SOURCE_SETTING,
  );
  if (model.meta.config.mode === 'coolant') {
    metric(
      'research-reactor.coolant-input-temperature',
      '入口水温',
      'celsius',
      model.meta.config.coolantInputTempC,
      SOURCE_SETTING,
    );
    metric(
      'research-reactor.coolant-output-temperature',
      '排放蒸汽温度',
      'celsius',
      RESEARCH_REACTOR_COOLANT_OUTPUT_TEMP_C,
    );
  }

  const sourcePorts = [
    ...model.inputs.map((port, index) => ({ direction: 'input' as const, port, index })),
    ...model.outputs.map((port, index) => ({ direction: 'output' as const, port, index })),
  ];
  const explained = sourcePorts.map(({ direction, port, index }) => {
    const unitId = port.materialId === 'Heat' ? 'kDTU/second/process' : 'g/second/process';
    const sourceId = (port.materialId === 'Water' || port.materialId === 'Steam')
      ? SOURCE_RULE
      : SOURCE_GAME;
    const key = `research-reactor.port.${direction}.${port.materialId}.${index}`;
    const solverCoefficient = metric(
      `${key}.solver`,
      `${nameOf(port.materialId)}${direction === 'input' ? '消耗' : '产出'}系数`,
      unitId,
      port.rate,
      sourceId,
    );
    const expected = quantity(port.rate, session.semantics.units.get(unitId));
    if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
      throw new Error('Research Reactor Provider no longer matches researchReactorNodePorts');
    }
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${key}.player`,
      label: `${nameOf(port.materialId)}每台${direction === 'input' ? '消耗' : '产出'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    builder.metric(playerValue);
    const result = createExplainedPort({
      portKey: `research-reactor/${direction}/${port.materialId}/${index}`,
      direction,
      materialId: port.materialId,
      ...(port.materialId === 'Heat' ? { role: 'heat' as const } : {}),
      playerValue,
      solverCoefficient,
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel),
        digits: 3,
      },
      session,
    });
    builder.visiblePort(result);
    return result;
  });

  builder.recipe(
    context.identity.processId,
    model.meta.config.mode === 'heat' ? '直接热量模式' : '水冷却剂模式',
    explained,
  );
  return builder.build();
}

export const researchReactorCalculationProvider: CalculationProvider<ResearchReactorProviderConfig> = Object.freeze({
  id: RESEARCH_REACTOR_CALCULATION_PROVIDER_ID,
  version: RESEARCH_REACTOR_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '研究性反应堆',
    owner: 'calculation-provider/research-reactor',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeConfig,
  evaluate: evaluateResearchReactor,
  capabilities(identity: ProcessIdentity, baseConfig?: unknown) {
    if (identity.entityId !== RESEARCH_REACTOR_ID) return Object.freeze([]);
    let current = DEFAULT_RESEARCH_REACTOR_NODE_CONFIG;
    if (isRecord(baseConfig)) {
      current = normalizeConfig(baseConfig).researchReactor;
    }
    const config: ResearchReactorProviderConfig = Object.freeze({
      researchReactor: Object.freeze(normalizeResearchReactorNodeConfig({
        ...current,
        mode: 'coolant',
      })),
    });
    const capability: ProviderCapability<ResearchReactorProviderConfig> = Object.freeze({
      capabilityId: 'water-coolant',
      label: '水冷却剂模式',
      visibility: 'recommended',
      config,
      expose: Object.freeze([
        Object.freeze({ direction: 'input' as const, materialId: 'Water' }),
        Object.freeze({ direction: 'output' as const, materialId: 'Steam' }),
      ]),
    });
    return Object.freeze([capability]);
  },
  scenarios(_identity: ProcessIdentity, baseConfig?: unknown) {
    const base = normalizeConfig(baseConfig);
    const scenarios: ProviderScenario<ResearchReactorProviderConfig>[] = [
      Object.freeze({
        scenarioId: 'direct-heat',
        label: '直接热量',
        config: Object.freeze({
          researchReactor: Object.freeze({ ...DEFAULT_RESEARCH_REACTOR_NODE_CONFIG, mode: 'heat' as const }),
        }),
      }),
      Object.freeze({
        scenarioId: 'water-coolant',
        label: '水冷却剂',
        config: Object.freeze({
          researchReactor: Object.freeze({
            mode: 'coolant' as const,
            coolantInputTempC: base.researchReactor.coolantInputTempC,
          }),
        }),
      }),
    ];
    return Object.freeze(scenarios);
  },
});
