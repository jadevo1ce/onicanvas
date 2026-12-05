// Run: node --import tsx src/calculation/providers/temperatureChange.check.ts
import type { Edge, Node } from '@xyflow/react';
import {
  TEMPERATURE_CHANGE,
  TEMPERATURE_COOLING,
  TEMPERATURE_HEATING,
  temperatureChangeNodePorts,
} from '../../data/heatModel';
import { processById } from '../../data/processes';
import { useStore } from '../../store';
import type { AppNodeData, MaterialNodeData } from '../../types';
import { resolveGraphPortEvidence } from '../integration/graphEvidence';
import type { ExplainedPort, ProcessCalculationBundle } from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import { temperatureChangeCalculationProvider } from './temperatureChange';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const catalogProcess = processById.get(TEMPERATURE_CHANGE.processId);
if (!catalogProcess) throw new Error('Missing Temperature Change process');

function evaluate(temperatureChange: Parameters<typeof temperatureChangeNodePorts>[0]): ProcessCalculationBundle {
  const raw = catalogProviderConfig(catalogProcess!, { temperatureChange });
  return temperatureChangeCalculationProvider.evaluate({
    identity: processIdentity(catalogProcess!),
    config: temperatureChangeCalculationProvider.normalize(raw),
    gameDataVersion: 'builtin',
    activeRecipeIds: [catalogProcess!.id],
  });
}

function evaluateForProcess(
  processId: string,
  temperatureChange: Parameters<typeof temperatureChangeNodePorts>[0],
): ProcessCalculationBundle {
  const process = processById.get(processId);
  if (!process) throw new Error(`Missing temperature process ${processId}`);
  const raw = catalogProviderConfig(process, { temperatureChange });
  return temperatureChangeCalculationProvider.evaluate({
    identity: processIdentity(process),
    config: temperatureChangeCalculationProvider.normalize(raw),
    gameDataVersion: 'builtin',
    activeRecipeIds: [process.id],
  });
}

function port(bundle: ProcessCalculationBundle, direction: 'input' | 'output', materialId: string): ExplainedPort | undefined {
  return bundle.visiblePorts.find((candidate) => candidate.direction === direction && candidate.materialId === materialId);
}

function numberOf(value: ExplainedPort['solverCoefficient']['exact'] | undefined): number | undefined {
  return value?.kind === 'quantity' ? value.value : undefined;
}

function near(left: number | undefined, right: number | undefined): boolean {
  if (left == null || right == null) return false;
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

function allNative(bundle: ProcessCalculationBundle): boolean {
  return bundle.evidence.allEvidence().every((evidence) => evidence.kind !== 'unexplained'
    && evidence.coverage.mode === 'native'
    && evidence.coverage.level !== 'missing');
}

for (const row of [
  { id: 'water-cooling', config: { materialId: 'Water', fromC: 95, toC: 25 } },
  { id: 'water-heating', config: { materialId: 'Water', fromC: 25, toC: 95 } },
  { id: 'water-stable', config: { materialId: 'Water', fromC: 25, toC: 25 } },
  { id: 'steam-cooling', config: { materialId: 'Steam', fromC: 200, toC: 125 } },
] as const) {
  const model = temperatureChangeNodePorts(row.config);
  const bundle = evaluate(row.config);
  const expectedRows = [
    ...model.inputs.map((candidate) => ({ direction: 'input' as const, candidate })),
    ...model.outputs.map((candidate) => ({ direction: 'output' as const, candidate })),
  ];
  check(`${row.id} 动态端口身份与热模型一致`, bundle.visiblePorts.length === expectedRows.length
    && expectedRows.every(({ direction, candidate }) => {
      const actual = port(bundle, direction, candidate.materialId);
      return !!actual && near(numberOf(actual.solverCoefficient.exact), candidate.rate);
    }), {
    expected: expectedRows.map(({ direction, candidate }) => `${direction}/${candidate.materialId}/${candidate.rate}`),
    actual: bundle.visiblePorts.map((candidate) => `${candidate.direction}/${candidate.materialId}/${numberOf(candidate.solverCoefficient.exact)}`),
  });
  const materialInput = port(bundle, 'input', row.config.materialId);
  const materialOutput = port(bundle, 'output', row.config.materialId);
  check(`${row.id} 输入与输出边均携带温度证据`, materialInput?.temperature?.exact.kind === 'quantity'
    && materialOutput?.temperature?.exact.kind === 'quantity'
    && near(materialInput.temperature.exact.value, model.meta.plan.fromC)
    && near(materialOutput.temperature.exact.value, model.meta.plan.toC));
  check(`${row.id} 没有兼容证据或 missing 覆盖`, allNative(bundle));
}

{
  const heating = evaluateForProcess(TEMPERATURE_HEATING.processId, {
    materialId: 'Water',
    fromC: 20,
    toC: 200,
  });
  const cooling = evaluateForProcess(TEMPERATURE_COOLING.processId, {
    materialId: 'Water',
    fromC: 80,
    toC: 20,
  });
  check('显式升温 Provider 保持 Water 身份并只生成 Heat 输入',
    !!port(heating, 'input', 'Heat')
    && !!port(heating, 'output', 'Water')
    && !port(heating, 'output', 'Steam')
    && allNative(heating));
  check('显式降温 Provider 只生成 Heat 输出',
    !!port(cooling, 'output', 'Heat')
    && !port(cooling, 'input', 'Heat')
    && allNative(cooling));
}

{
  const config = { materialId: 'Water', fromC: 95, toC: 25 } as const;
  const model = temperatureChangeNodePorts(config);
  const bundle = evaluate(config);
  const heat = port(bundle, 'output', 'Heat');
  const evidence = heat && bundle.evidence.evidence(heat.playerValue.evidenceKey);
  const document = evidence?.kind === 'formula' ? bundle.evidence.projectFormula(evidence.key) : undefined;
  check('冷却热边展示质量流量 × 比热容 × 降温幅度', near(
    heat && numberOf(heat.solverCoefficient.exact),
    model.meta.heatOutputKDTUPerS,
  ) && document?.steps.some((step) => step.title === '降温幅度') === true
    && document.steps.some((step) => step.title.includes('释放热量系数'))
    && document.facts.some((fact) => fact.label.includes('比热容'))
    && document.facts.some((fact) => fact.label.includes('线性输入基准')),
  document?.steps.map((step) => step.title));
}

{
  const config = { materialId: 'Water', fromC: 25, toC: 95 } as const;
  const model = temperatureChangeNodePorts(config);
  const bundle = evaluate(config);
  const heat = port(bundle, 'input', 'Heat');
  const evidence = heat && bundle.evidence.evidence(heat.playerValue.evidenceKey);
  const document = evidence?.kind === 'formula' ? bundle.evidence.projectFormula(evidence.key) : undefined;
  check('加热热边展示质量流量 × 比热容 × 升温幅度', near(
    heat && numberOf(heat.solverCoefficient.exact),
    model.meta.heatInputKDTUPerS,
  ) && document?.steps.some((step) => step.title === '升温幅度') === true
    && document.steps.some((step) => step.title.includes('吸收热量系数')));
}

{
  const config = { materialId: 'Steam', fromC: 200, toC: -20 } as const;
  const model = temperatureChangeNodePorts(config);
  const bundle = evaluate(config);
  const ice = port(bundle, 'output', 'Ice');
  const heat = port(bundle, 'output', 'Heat');
  const evidence = heat && bundle.evidence.evidence(heat.playerValue.evidenceKey);
  const document = evidence?.kind === 'formula' ? bundle.evidence.projectFormula(evidence.key) : undefined;
  check('跨两次相变时 Provider 输出最终固态端口', model.meta.plan.phaseChanged
    && !!ice
    && !port(bundle, 'output', 'Steam')
    && near(numberOf(ice.solverCoefficient.exact), 1));
  check('跨相变 Heat 凭证按 Steam/Water/Ice 分段求和', near(numberOf(heat?.solverCoefficient.exact), model.meta.heatOutputKDTUPerS)
    && document?.facts.some((item) => item.label.includes('蒸汽比热容')) === true
    && document.facts.some((item) => item.label.includes('水比热容'))
    && document.facts.some((item) => item.label.includes('冰比热容')), document?.facts.map((item) => item.label));
}

{
  const config = { materialId: 'SaltWater', fromC: 20, toC: 200 } as const;
  const bundle = evaluate(config);
  check('带副产物自动相变为每个产物生成原生质量凭证', near(numberOf(port(bundle, 'output', 'Steam')?.solverCoefficient.exact), 0.93)
    && near(numberOf(port(bundle, 'output', 'Salt')?.solverCoefficient.exact), 0.07)
    && allNative(bundle));
}

{
  const config = { materialId: 'Water', fromC: 20, toC: 150, toCMode: 'fromHeat' as const };
  const bundle = evaluate(config);
  check('Heat 反推跨相变后会呈现最终相态拓扑', !!port(bundle, 'output', 'Steam')
    && !port(bundle, 'output', 'Water')
    && !bundle.diagnostics.some((diagnostic) => diagnostic.level === 'error'), bundle.diagnostics);
}

{
  const stable = evaluate({ materialId: 'Water', fromC: 25, toC: 25 });
  const ignored = evaluate({ materialId: 'Water', fromC: 95, toC: 25, heatMode: 'ignore' });
  check('温度不变时只有一进一出的物质守恒端口', stable.visiblePorts.length === 2
    && stable.visiblePorts.every((candidate) => candidate.materialId === 'Water'));
  check('忽略热量只保留 1:1 物质端口且不发布温度凭证', !port(ignored, 'output', 'Heat')
    && ignored.visiblePorts.length === 2
    && ignored.visiblePorts.every((candidate) => candidate.materialId === 'Water'
      && candidate.temperature == null
      && near(numberOf(candidate.solverCoefficient.exact), 1))
    && !ignored.evidence.allEvidence().some((evidence) => evidence.key.startsWith('temperature-change.temperature.'))
    && allNative(ignored));
}

{
  const ignoredHeating = evaluateForProcess(TEMPERATURE_HEATING.processId, {
    materialId: 'Water',
    fromC: 25,
    toC: 95,
    heatMode: 'ignore',
  });
  check('显式升温忽略热量时也不泄漏 Heat 端口或两端温度', ignoredHeating.visiblePorts.length === 2
    && ignoredHeating.visiblePorts.every((candidate) => candidate.materialId === 'Water'
      && candidate.temperature == null)
    && allNative(ignoredHeating));
}

{
  const config = {
    materialId: 'Water',
    fromC: 95,
    fromCMode: 'fromHeat' as const,
    toC: 25,
    heatSide: 'output' as const,
  };
  const model = temperatureChangeNodePorts(config);
  const bundle = evaluate(config);
  const heat = port(bundle, 'output', 'Heat');
  const evidence = heat && bundle.evidence.evidence(heat.playerValue.evidenceKey);
  const document = evidence?.kind === 'formula' ? bundle.evidence.projectFormula(evidence.key) : undefined;
  check('fromHeat 完整状态使用热量方程基准而不是冒充显热结果', model.outputs.some((candidate) => candidate.materialId === 'Heat' && candidate.rate === 1)
    && numberOf(heat!.solverCoefficient.exact) === 1
    && document?.steps.some((step) => step.title === '放热方程求解基准') === true
    && !document.steps.some((step) => step.title.includes('释放热量系数')));
}

for (const row of [
  {
    id: 'fromHeat-pending',
    config: { materialId: 'Water', fromC: 25, toCMode: 'fromHeat' as const, heatSide: 'input' as const },
    missingTemperature: 'output' as const,
  },
  {
    id: 'manual-pending',
    config: { materialId: 'Steam', fromC: 200, heatSide: 'output' as const },
    missingTemperature: 'output' as const,
  },
] as const) {
  const model = temperatureChangeNodePorts(row.config);
  const bundle = evaluate(row.config);
  const modelHeat = [...model.inputs, ...model.outputs].find((candidate) => candidate.materialId === 'Heat');
  const heat = bundle.visiblePorts.find((candidate) => candidate.materialId === 'Heat');
  const heatEvidence = heat && bundle.evidence.evidence(heat.playerValue.evidenceKey);
  const material = port(bundle, row.missingTemperature, row.config.materialId);
  const temperatureEvidence = material?.temperature && bundle.evidence.evidence(material.temperature.evidenceKey);
  check(`${row.id} 热模型 pending 边解析为 partial/native 未知公式`, modelHeat?.pending === true
    && heat?.solverCoefficient.exact.kind === 'unknown'
    && heatEvidence?.kind === 'formula'
    && heatEvidence.coverage.level === 'partial'
    && heatEvidence.coverage.mode === 'native');
  check(`${row.id} 缺失温度本身也有 partial/native 可回放公式`, material?.temperature?.exact.kind === 'unknown'
    && temperatureEvidence?.kind === 'formula'
    && temperatureEvidence.coverage.level === 'partial'
    && bundle.evidence.projectFormula(temperatureEvidence.key)?.coverage.level === 'partial');
  check(`${row.id} 全 Bundle 不含 unexplained/legacy`, allNative(bundle));
}

{
  useStore.getState().resetCanvas();
  const processNodeId = useStore.getState().addProcessNode(TEMPERATURE_CHANGE.processId, { x: 0, y: 0 });
  useStore.getState().setTemperatureChangeConfig(processNodeId, {
    materialId: 'Water',
    fromC: 95,
    toC: 25,
  });
  const { nodes, edges } = useStore.getState();
  const materialId = (nodeId: string): string | undefined => {
    const node = nodes.find((candidate) => candidate.id === nodeId);
    return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
  };
  const heatEdge = edges.find((candidate) => candidate.source === processNodeId
    && materialId(candidate.target) === 'Heat');
  const resolution = heatEdge && resolveGraphPortEvidence(
    nodes as Node<AppNodeData>[],
    heatEdge as Edge,
  );
  check('画布实际温度变化热边可解析到 temperature-change 原生公式', !!resolution
    && resolution.ok
    && resolution.bundle.providerId === 'temperature-change'
    && resolution.bundle.evidence.evidence(resolution.port.playerValue.evidenceKey).kind === 'formula', resolution);
  useStore.getState().resetCanvas();
}

if (failures > 0) process.exit(1);
console.log('\n温度变化 Provider 检查全部通过 ✅');
