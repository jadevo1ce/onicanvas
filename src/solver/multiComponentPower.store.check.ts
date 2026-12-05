// 部分失败求解的电力汇总回归：健康分量正常计入，失败分量只能显示待求。
import { readFileSync } from 'node:fs';
import { POWER_STATION_TOOLS_MATERIAL_ID } from '../data/generatorTuneModel';
import { powerSummaryForNodes } from '../data/powerModel';
import type { CanvasDocument } from '../persistence/canvasDocument';
import { useStore } from '../store';

const state = () => useStore.getState();
let failures = 0;
const near = (actual: number, expected: number, tolerance = 1e-8) => (
  Math.abs(actual - expected) <= tolerance
);
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `\n   ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};

const source = JSON.parse(readFileSync(
  new URL('./fixtures/multi-component-power-isolation.canvas.json', import.meta.url),
  'utf8',
)) as CanvasDocument;

for (const reversed of [false, true]) {
  const order = reversed ? '逆序' : '正序';
  const document: CanvasDocument = {
    ...source,
    nodes: reversed ? [...source.nodes].reverse() : source.nodes,
    edges: reversed ? [...source.edges].reverse() : source.edges,
  };
  state().resetCanvas();
  state().setAutoSolve(false);
  state().importCanvas(JSON.stringify(document));
  state().calculateNow();

  const trace = state().solveTrace.processes;
  const summary = powerSummaryForNodes(state().nodes, trace);
  const blockingSubjects = new Set(state().diagnostics
    .filter((diagnostic) => diagnostic.blocking)
    .flatMap((diagnostic) => diagnostic.subjects.map((subject) => subject.nodeId)));
  const badNode = state().nodes.find((node) => node.id === 'bad-electrolyzer');
  const badData = badNode?.data.kind === 'process' ? badNode.data : undefined;

  check(`${order}健康煤炭发电机与气泵仍发布实际运行规模`,
    near(trace['healthy-generator']?.actualScale ?? Number.NaN, 1)
      && trace['healthy-generator']?.determined === true
      && near(trace['healthy-pump']?.actualScale ?? Number.NaN, 2)
      && trace['healthy-pump']?.determined === true,
    trace);
  check(`${order}冲突电解器保持待求且不发布 actualScale`,
    state().solveTrace.status === 'underdetermined'
      && trace['bad-electrolyzer']?.actualScale == null
      && trace['bad-electrolyzer']?.determined === false
      && blockingSubjects.has('bad-electrolyzer')
      && !blockingSubjects.has('healthy-generator')
      && !blockingSubjects.has('healthy-pump'),
    { status: state().solveTrace.status, trace: trace['bad-electrolyzer'], diagnostics: state().diagnostics });
  check(`${order}失败分量不污染健康电力小计`,
    near(summary.generatedW, 600)
      && near(summary.consumedW, 480)
      && near(summary.netW, 120)
      && near(summary.generatedKJPerCycle, 360)
      && near(summary.consumedKJPerCycle, 288)
      && near(summary.netKJPerCycle, 72)
      && summary.unknownCount === 1,
    summary);
  check(`${order}求解失败不改写用户固定的电解器 1 台配置`,
    badData?.pinned === true && near(badData.count ?? Number.NaN, 1),
    badData);
}

// 调校发电机的燃料配方与芯片维护 Driver 属于同一个发布组；任一侧冲突时，
// 即使用户固定了发电机台数，也不能继续发布已经享受 Buff 的发电量。
state().resetCanvas();
const tunedGenerator = state().addProcessNode('b:HydrogenGenerator#0', { x: 0, y: 0 });
const tunedNode = () => state().nodes.find((node) => node.id === tunedGenerator);
const materialIdOf = (nodeId: string) => {
  const node = state().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};
const tunedData = tunedNode()?.data;
if (tunedData?.kind === 'process' && (tunedData.recipeIds?.length ?? 0) === 0) {
  state().addRecipeToProcess(tunedGenerator, 'b:HydrogenGenerator#0');
}
state().setProcessCount(tunedGenerator, 3);
state().setGeneratorTuneConfig(tunedGenerator, { enabled: true, tunerMachinery: 0 });
const tunedFuelEdge = state().edges.find((edge) => (
  edge.target === tunedGenerator && materialIdOf(edge.source) === 'Hydrogen'
))!;
const tuneMaintenanceEdge = state().edges.find((edge) => (
  edge.target === tunedGenerator
    && materialIdOf(edge.source) === POWER_STATION_TOOLS_MATERIAL_ID
    && (edge.data as { generatorTuneMaintenance?: boolean } | undefined)?.generatorTuneMaintenance
))!;
state().setExternalPort(tunedFuelEdge.source, {
  mode: 'pin',
  value: -((tunedFuelEdge.data as { rate?: number } | undefined)?.rate ?? 0),
});
state().setExternalPort(tuneMaintenanceEdge.source, {
  mode: 'pin',
  value: -((tuneMaintenanceEdge.data as { rate?: number } | undefined)?.rate ?? 0),
});
state().calculateNow();
const tunedTrace = state().solveTrace.processes[tunedGenerator];
const tunedSummary = powerSummaryForNodes(state().nodes, state().solveTrace.processes);
check('调校维护冲突时，固定 3 台发电机也不发布带 Buff 的伪发电量',
  tunedTrace?.actualScale == null
    && tunedTrace?.determined === false
    && state().diagnostics.some((diagnostic) => diagnostic.blocking
      && diagnostic.subjects.some((subject) => subject.nodeId === tunedGenerator))
    && near(tunedSummary.generatedW, 0)
    && tunedSummary.unknownCount === 1,
  { trace: tunedTrace, summary: tunedSummary, diagnostics: state().diagnostics });

console.log(failures === 0
  ? '\n多分量电力发布隔离回归全部通过 ✅'
  : `\n多分量电力发布隔离回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
