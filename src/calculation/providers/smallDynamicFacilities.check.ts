// 小型动态设施 Provider 回归：node --import tsx src/calculation/providers/smallDynamicFacilities.check.ts
import {
  flowDisplayValue,
  nameOf,
} from '../../data/database';
import {
  ALGAE_HABITAT_ID,
  ALGAE_HABITAT_PROCESS_ID,
  algaeHabitatPorts,
} from '../../data/algaeHabitatModel';
import {
  FARM_STATION_ENTITY_ID,
  FARM_STATION_PROCESS_ID,
  farmStationPorts,
} from '../../data/farmStationModel';
import {
  POWER_CONTROL_STATION_ENTITY_ID,
  POWER_CONTROL_STATION_REFINED_METAL_IDS,
  POWER_STATION_TOOLS_MATERIAL_ID,
  powerControlStationProcessId,
  powerControlStationStats,
} from '../../data/generatorTuneModel';
import {
  HIGH_ENERGY_PARTICLE_ID,
  RADBOLT_GENERATOR_ID,
  RADBOLT_GENERATOR_PROCESS_ID,
  radboltGeneratorPorts,
} from '../../data/radboltModel';
import { convertQuantity } from '../../explain/core';
import {
  CalculationProviderRegistry,
  type CalculationProvider,
  type ExplainedPort,
  type ProcessCalculationBundle,
  type ProcessIdentity,
  type ProviderScenario,
} from '../runtime';
import {
  algaeHabitatCalculationProvider,
  type AlgaeHabitatCalculationProviderConfig,
} from './algaeHabitat';
import {
  farmStationCalculationProvider,
  type FarmStationCalculationProviderConfig,
} from './farmStation';
import { playerFlowUnitId } from './playerFlow';
import {
  powerControlStationCalculationProvider,
  type PowerControlStationCalculationProviderConfig,
} from './powerControlStation';
import {
  radboltGeneratorCalculationProvider,
  type RadboltGeneratorCalculationProviderConfig,
} from './radboltGenerator';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

function identity(processId: string, entityId: string, entityName = nameOf(entityId)): ProcessIdentity {
  return Object.freeze({ processId, kind: 'building', entityId, entityName, unitLabel: '台' });
}

const registry = new CalculationProviderRegistry();
registry.register(farmStationCalculationProvider);
registry.register(powerControlStationCalculationProvider);
registry.register(radboltGeneratorCalculationProvider);
registry.register(algaeHabitatCalculationProvider);

check('四个 Provider 均声明 native/native-only 所有权契约', registry.all().every((provider) => (
  provider.manifest.maturity === 'native'
  && provider.manifest.evidencePolicy.mode === 'native-only'
  && provider.manifest.owner === `calculation-provider/${provider.id}`
)));

type ExpectedPort = Readonly<{
  direction: 'input' | 'output';
  materialId: string;
  rate: number;
}>;

function solverRate(port: ExplainedPort): number {
  const value = port.solverCoefficient.exact;
  if (value.kind !== 'quantity') throw new Error(`Unexpected unknown solver coefficient: ${port.portKey}`);
  return convertQuantity(value, {
    id: 'g/second/process',
    symbol: 'g/s·单位过程',
    dimension: { mass: 1, time: -1, instance: -1 },
    scale: 0.6,
  }).value;
}

function playerDisplay(port: ExplainedPort): number {
  const value = port.playerValue.display;
  if (value.kind !== 'quantity') throw new Error(`Unexpected unknown player value: ${port.portKey}`);
  return value.value;
}

function parityIssues(bundle: ProcessCalculationBundle, expected: readonly ExpectedPort[]): readonly string[] {
  const issues: string[] = [];
  if (bundle.visiblePorts.length !== expected.length) {
    issues.push(`port-count:${bundle.visiblePorts.length}!=${expected.length}`);
  }
  expected.forEach((row, index) => {
    const actual = bundle.visiblePorts[index];
    if (!actual) return;
    if (actual.direction !== row.direction || actual.materialId !== row.materialId) {
      issues.push(`port:${actual.direction}/${actual.materialId}!=${row.direction}/${row.materialId}`);
    }
    if (!near(solverRate(actual), row.rate)) issues.push(`solver:${solverRate(actual)}!=${row.rate}`);
    const expectedDisplay = flowDisplayValue(row.materialId, row.rate);
    if (!near(playerDisplay(actual), expectedDisplay)) {
      issues.push(`player:${playerDisplay(actual)}!=${expectedDisplay}`);
    }
    if (actual.display.unitId !== playerFlowUnitId(row.materialId, '台')) {
      issues.push(`player-unit:${actual.display.unitId}`);
    }
  });
  return issues;
}

function evaluateScenarios<Config>(
  provider: CalculationProvider<Config>,
  processIdentity: ProcessIdentity,
  scenarios: readonly ProviderScenario<Config>[],
  expected: (config: Config) => readonly ExpectedPort[],
): Readonly<{ runs: number; bundles: readonly ProcessCalculationBundle[]; issues: readonly string[] }> {
  const bundles: ProcessCalculationBundle[] = [];
  const issues: string[] = [];
  for (const scenario of scenarios) {
    try {
      const bundle = registry.evaluate(provider.id, {
        identity: processIdentity,
        config: scenario.config,
        gameDataVersion: 'builtin-test',
        activeRecipeIds: [processIdentity.processId],
      });
      bundles.push(bundle);
      issues.push(...parityIssues(bundle, expected(scenario.config)).map((issue) => `${scenario.scenarioId}/${issue}`));
    } catch (error) {
      issues.push(`${scenario.scenarioId}/error:${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return Object.freeze({ runs: scenarios.length, bundles: Object.freeze(bundles), issues: Object.freeze(issues) });
}

const farmIdentity = identity(FARM_STATION_PROCESS_ID, FARM_STATION_ENTITY_ID);
const farmScenarios = farmStationCalculationProvider.scenarios(farmIdentity, { farmStation: {} });
const farmRuns = evaluateScenarios(
  farmStationCalculationProvider,
  farmIdentity,
  farmScenarios,
  (config: FarmStationCalculationProviderConfig) => {
    const ports = farmStationPorts(config.farmStation);
    return [
      ...ports.inputs.map((port) => ({ ...port, direction: 'input' as const })),
      ...ports.outputs.map((port) => ({ ...port, direction: 'output' as const })),
    ];
  },
);
check('农业站所有机械/光照场景逐端口对拍', farmRuns.runs === 5 && farmRuns.issues.length === 0, farmRuns.issues);
check('农业站输入输出均为公式，玩家值与 solver 系数分离', farmRuns.bundles.every((bundle) => (
  bundle.visiblePorts.length === 2
  && bundle.visiblePorts.every((port) => (
    bundle.evidence.evidence(port.solverCoefficient.evidenceKey).kind === 'formula'
    && bundle.evidence.evidence(port.playerValue.evidenceKey).kind === 'formula'
    && port.playerValue.evidenceKey !== port.solverCoefficient.evidenceKey
  ))
)));

const powerIssues: string[] = [];
const powerBundles: ProcessCalculationBundle[] = [];
let powerRuns = 0;
for (const materialId of POWER_CONTROL_STATION_REFINED_METAL_IDS) {
  const processIdentity = identity(powerControlStationProcessId(materialId), POWER_CONTROL_STATION_ENTITY_ID);
  const baseConfig = {
    process: { inputs: [{ materialId }] },
    nodeData: { powerControlStation: { materialId } },
  };
  const scenarios = powerControlStationCalculationProvider.scenarios(processIdentity, baseConfig);
  const result = evaluateScenarios(
    powerControlStationCalculationProvider,
    processIdentity,
    scenarios,
    (config: PowerControlStationCalculationProviderConfig) => {
      const stats = powerControlStationStats(config.powerControlStation);
      return [
        { direction: 'input' as const, materialId: stats.materialId, rate: stats.inputRateGs },
        { direction: 'output' as const, materialId: POWER_STATION_TOOLS_MATERIAL_ID, rate: stats.outputRateGs },
      ];
    },
  );
  powerRuns += result.runs;
  powerBundles.push(...result.bundles);
  powerIssues.push(...result.issues.map((issue) => `${materialId}/${issue}`));
}
check('15 种精炼金属 × 5 个电控站场景逐端口对拍',
  powerRuns === POWER_CONTROL_STATION_REFINED_METAL_IDS.length * 5 && powerIssues.length === 0,
  powerIssues.slice(0, 12));
check('电控站微芯片端口保留当前配方主要元素', powerBundles.every((bundle) => {
  const input = bundle.visiblePorts.find((port) => port.direction === 'input');
  const output = bundle.visiblePorts.find((port) => port.direction === 'output');
  return !!input && output?.itemMaterial?.source === 'recipe'
    && output.itemMaterial.primaryElementId === input.materialId;
}));

const radboltIdentity = identity(RADBOLT_GENERATOR_PROCESS_ID, RADBOLT_GENERATOR_ID);
const radboltScenarios = radboltGeneratorCalculationProvider.scenarios(radboltIdentity, { radboltGenerator: {} });
const radboltRuns = evaluateScenarios(
  radboltGeneratorCalculationProvider,
  radboltIdentity,
  radboltScenarios,
  (config: RadboltGeneratorCalculationProviderConfig) => {
    const ports = radboltGeneratorPorts(config.radboltGenerator);
    return ports.outputs.map((port) => ({ ...port, direction: 'output' as const }));
  },
);
check('辐射发生器零值、最低耗电、常见与超高辐射场景逐端口对拍',
  radboltRuns.runs === 6 && radboltRuns.issues.length === 0,
  radboltRuns.issues);
check('辐射发生器完整链路包含 rads÷10、粒子质量换算与动态耗电', radboltRuns.bundles.every((bundle) => {
  const port = bundle.visiblePorts[0];
  const document = bundle.evidence.projectFormula(port?.playerValue.evidenceKey ?? '');
  const titles = document?.steps.map((step) => step.title).join('|') ?? '';
  const power = bundle.metrics['radbolt-generator.power'];
  return port?.materialId === HIGH_ENERGY_PARTICLE_ID
    && titles.includes('每周期收集的辐射粒子')
    && titles.includes('辐射粒子内部质量系数')
    && bundle.evidence.evidence(power.evidenceKey).kind === 'formula';
}));

const algaeIdentity = identity(ALGAE_HABITAT_PROCESS_ID, ALGAE_HABITAT_ID);
const algaeScenarios = algaeHabitatCalculationProvider.scenarios(algaeIdentity, { algaeHabitat: {} });
const algaeRuns = evaluateScenarios(
  algaeHabitatCalculationProvider,
  algaeIdentity,
  algaeScenarios,
  (config: AlgaeHabitatCalculationProviderConfig) => {
    const ports = algaeHabitatPorts(config.algaeHabitat);
    return [
      ...ports.inputs.map((port) => ({ ...port, direction: 'input' as const })),
      ...ports.outputs.map((port) => ({ ...port, direction: 'output' as const })),
    ];
  },
);
check('藻类箱四种光照/环境 CO₂ 组合及当前设置逐端口对拍',
  algaeRuns.runs === 5 && algaeRuns.issues.length === 0,
  algaeRuns.issues);
check('藻类箱只有氧气 solver 为动态公式，其余固定流率保持 direct', algaeRuns.bundles.every((bundle) => (
  bundle.visiblePorts.every((port) => {
    const kind = bundle.evidence.evidence(port.solverCoefficient.evidenceKey).kind;
    return port.materialId === 'Oxygen' ? kind === 'formula' : kind === 'direct';
  })
)));

const allBundles = [...farmRuns.bundles, ...powerBundles, ...radboltRuns.bundles, ...algaeRuns.bundles];
check('所有设施 bundle 完整覆盖端口且没有 unexplained 债务', allBundles.length === 91 && allBundles.every((bundle) => (
  bundle.visiblePorts.length > 0
  && bundle.evidence.allEvidence().every((evidence) => evidence.kind !== 'unexplained')
)));
check('玩家文档不暴露内部 metric ID', allBundles.every((bundle) => bundle.visiblePorts.every((port) => {
  const document = bundle.evidence.projectFormula(port.playerValue.evidenceKey);
  const text = [
    document?.title,
    ...(document?.steps.map((step) => step.title) ?? []),
    ...(document?.facts.map((item) => item.label) ?? []),
  ].filter(Boolean).join('|');
  return !text.includes('farm-station.')
    && !text.includes('power-control-station.')
    && !text.includes('radbolt-generator.')
    && !text.includes('algae-habitat.');
})));

if (failures > 0) process.exit(1);
console.log(`\n小型动态设施 Provider 检查全部通过 ✅（91 个场景，${allBundles.reduce((sum, bundle) => sum + bundle.visiblePorts.length, 0)} 个端口实例）`);
