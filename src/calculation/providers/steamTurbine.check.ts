import { STEAM_TURBINE, steamTurbineNodePorts } from '../../data/heatModel';
import { generatorTuneStats, tunedGeneratorPowerW } from '../../data/generatorTuneModel';
import { processById } from '../../data/processes';
import type { ProcessNodeData } from '../../types';
import { resolveEdgeExplanation } from '../../explain/runtime';
import { useStore } from '../../store';
import type { MaterialNodeData } from '../../types';
import type { ExplainedPort, ProcessCalculationContext } from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import {
  builtInCalculationProviders,
  builtInCalculationRuntime,
} from './registry';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function numberOf(port: ExplainedPort): number | undefined {
  return port.solverCoefficient.exact.kind === 'quantity' ? port.solverCoefficient.exact.value : undefined;
}

function near(left: number | undefined, right: number): boolean {
  if (left == null) return false;
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

const turbineProcess = processById.get('b:SteamTurbine2#thermal');
if (!turbineProcess) throw new Error('Steam Turbine process is missing');
const provider = builtInCalculationProviders.get('steam-turbine');
check('蒸汽涡轮使用 native-only Provider', provider.manifest.maturity === 'native'
  && provider.manifest.evidencePolicy.mode === 'native-only');

const scenarios = provider.scenarios(processIdentity(turbineProcess), catalogProviderConfig(turbineProcess));
check('场景覆盖停机阈值、五口、单口与调校', [
  'below-threshold',
  'threshold',
  'ideal-five-inlets',
  'hot-one-inlet',
  'tuned',
].every((scenarioId) => scenarios.some((scenario) => scenario.scenarioId === scenarioId)));

for (const scenario of scenarios) {
  const context: ProcessCalculationContext<unknown> = Object.freeze({
    identity: processIdentity(turbineProcess),
    config: scenario.config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [turbineProcess.id],
  });
  const bundle = builtInCalculationRuntime.evaluate('steam-turbine', context);
  const normalized = bundle.normalizedConfig as {
    steamTurbine: Parameters<typeof steamTurbineNodePorts>[0];
    generatorTune: Parameters<typeof generatorTuneStats>[0];
  };
  const legacy = steamTurbineNodePorts(normalized.steamTurbine);
  const expected = [
    ...legacy.inputs.map((port) => ({ direction: 'input' as const, ...port })),
    ...legacy.outputs.map((port) => ({ direction: 'output' as const, ...port })),
  ];
  const materialPorts = bundle.visiblePorts.filter((port) => port.role !== 'maintenance');
  check(`${scenario.scenarioId} 逐端口对拍热力模型`, expected.length === materialPorts.length
    && expected.every((port) => materialPorts.some((candidate) => (
      candidate.direction === port.direction
      && candidate.materialId === port.materialId
      && near(numberOf(candidate), port.rate)
    ))), { expected, actual: materialPorts.map((port) => ({
      direction: port.direction,
      materialId: port.materialId,
      rate: numberOf(port),
    })) });
  check(`${scenario.scenarioId} 所有公开端口均有完整原生证据`, bundle.visiblePorts.every((port) => {
    const player = bundle.evidence.evidence(port.playerValue.evidenceKey);
    const solver = bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
    return player.kind === 'formula'
      && player.coverage.level === 'full'
      && player.coverage.mode === 'native'
      && solver.kind === 'formula'
      && solver.coverage.level === 'full'
      && solver.coverage.mode === 'native'
      && !!bundle.evidence.projectFormula(player.key);
  }));
  const basePower = bundle.metrics['steam-turbine.base-power'];
  const generatedPower = bundle.metrics['steam-turbine.generated-power'];
  check(`${scenario.scenarioId} 基础功率对拍热力模型`, basePower?.exact.kind === 'quantity'
    && near(basePower.exact.value, legacy.meta.powerOutputW), basePower?.exact);
  check(`${scenario.scenarioId} 长期功率对拍调校模型`, generatedPower?.exact.kind === 'quantity'
    && near(
      generatedPower.exact.value,
      tunedGeneratorPowerW(legacy.meta.powerOutputW, normalized.generatorTune),
    ), generatedPower?.exact);
  check(`${scenario.scenarioId} Bundle 不含 unexplained`, bundle.evidence.allEvidence()
    .every((evidence) => evidence.kind !== 'unexplained'));
}

const cold = scenarios.find((scenario) => scenario.scenarioId === 'below-threshold');
if (!cold) throw new Error('Missing cold scenario');
const coldBundle = builtInCalculationRuntime.evaluate('steam-turbine', {
  identity: processIdentity(turbineProcess),
  config: cold.config,
  gameDataVersion: 'builtin',
  activeRecipeIds: [turbineProcess.id],
});
check('低于 125°C 时没有伪造物质或热量边', coldBundle.visiblePorts.length === 0);

const hotOne = scenarios.find((scenario) => scenario.scenarioId === 'hot-one-inlet');
if (!hotOne) throw new Error('Missing single-inlet scenario');
const hotOneBundle = builtInCalculationRuntime.evaluate('steam-turbine', {
  identity: processIdentity(turbineProcess),
  config: hotOne.config,
  gameDataVersion: 'builtin',
  activeRecipeIds: [turbineProcess.id],
});
const hotOnePower = hotOneBundle.metrics['steam-turbine.base-power'];
check('单进气口功率封顶 425W，但热量仍按 0.4kg/s 计算',
  hotOnePower?.exact.kind === 'quantity'
  && near(hotOnePower.exact.value, STEAM_TURBINE.maxPowerW / 2)
  && near(numberOf(hotOneBundle.visiblePorts.find((port) => port.materialId === 'Steam')!), 400)
  && near(numberOf(hotOneBundle.visiblePorts.find((port) => port.materialId === 'Heat')!), 91.759));

const tuned = scenarios.find((scenario) => scenario.scenarioId === 'tuned');
if (!tuned) throw new Error('Missing tuned scenario');
const tunedBundle = builtInCalculationRuntime.evaluate('steam-turbine', {
  identity: processIdentity(turbineProcess),
  config: tuned.config,
  gameDataVersion: 'builtin',
  activeRecipeIds: [turbineProcess.id],
});
const maintenance = tunedBundle.visiblePorts.find((port) => port.role === 'maintenance');
const tuneStats = generatorTuneStats({ enabled: true, tunerMachinery: 10, installerLit: true });
check('调校维护端口来自同一 Bundle 的完整公式链', maintenance?.materialId === 'PowerStationTools'
  && near(numberOf(maintenance), tuneStats.chipRateGs)
  && maintenance.playerValue.evidenceKey.includes('player-rate'));

// Store/UI integration: selecting a Steam edge must resolve the Provider, not
// the old explanation matcher or an edge label.
const state = () => useStore.getState();
state().resetCanvas();
const nodeId = state().addProcessNode(turbineProcess.id, { x: 0, y: 0 });
state().setSteamTurbineConfig(nodeId, { steamTempC: 200, openInlets: 5 });
const materialIdOf = (id: string) => {
  const data = state().nodes.find((node) => node.id === id)?.data;
  return data?.kind === 'material' ? (data as MaterialNodeData).materialId : undefined;
};
const heatEdge = state().edges.find((edge) => edge.source === nodeId && materialIdOf(edge.target) === 'Heat');
if (!heatEdge) throw new Error('Steam Turbine heat edge is missing');
const explanation = resolveEdgeExplanation({
  nodes: state().nodes,
  edges: state().edges,
  solveTrace: state().solveTrace,
  ref: { edgeId: heatEdge.id },
});
check('画布热量边解析为统一 Provider 原生公式', explanation.status === 'resolved'
  && explanation.coverage.level === 'full'
  && explanation.coverage.mode === 'native'
  && explanation.evidence.kind === 'formula'
  && explanation.evidence.provenance === 'native'
  && explanation.evidence.document.steps.some((step) => step.title === '涡轮向环境释放热量'));
const processData = state().nodes.find((node) => node.id === nodeId)?.data as ProcessNodeData | undefined;
check('Store 保存的端口速率与 Provider 公式一致', processData?.steamTurbine?.steamTempC === 200
  && near((heatEdge.data as { rate?: number } | undefined)?.rate, 91.759));

if (failures > 0) process.exit(1);
console.log('\n蒸汽涡轮统一 Provider 检查全部通过 ✅');
