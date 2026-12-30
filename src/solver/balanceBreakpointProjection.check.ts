// 断点桥接回归：净系数用于守恒，原始双向系数用于整数方案完成后的两侧结算。
// 手工复制物质节点并重接消费边作为独立对照，不调用内部拆口工具。
import { isDeepStrictEqual } from 'node:util';
import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, MaterialExternalPort, MaterialNodeData, ProcessNodeData } from '../types';
import { partitionLinearGraph } from '@engine-test/component-solve';
import { solveIntMinMax, solveMinMax, type SolveResult } from '@engine-test/linsolve';
import { storeToLinear } from '../calculation/integration/store-bridge';
import fixture from './fixtures/balance-breakpoint-brine-ice.canvas.json';

type Document = { nodes: Node<AppNodeData>[]; edges: Edge[] };
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-7) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material)?.value;
const scaleOf = (result: SolveResult, driver: string) => result.scales
  .filter((scale) => scale.driver === driver)
  .reduce((sum, scale) => sum + scale.value, 0);
const project = (document: Document) => storeToLinear(document.nodes, document.edges, { autoSlackOpenEnds: true });
const balancePort: MaterialExternalPort = { mode: 'balance', dir: 'out' };
const material = (id: string, externalPort?: MaterialExternalPort): Node<AppNodeData> => ({
  id, type: 'material', position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: 'Water', ...(externalPort ? { externalPort } : {}) },
});
const copyWithoutExternalPort = (data: MaterialNodeData): MaterialNodeData => {
  const copy = { ...data };
  delete copy.externalPort;
  return copy;
};
const manualSplit = (source: Document, materialIds: string[]): Document => {
  const document = structuredClone(source);
  for (const id of materialIds) {
    const output = document.nodes.find((node) => node.id === id)!;
    output.data = copyWithoutExternalPort(output.data as MaterialNodeData);
    document.nodes.push({ ...output, id: `${id}-input`, data: { ...output.data } });
    document.edges = document.edges.map((edge) => edge.source === id
      ? { ...edge, source: `${id}-input` }
      : edge);
  }
  return document;
};

const raptorDocument = structuredClone(fixture) as unknown as Document;
const meat = raptorDocument.nodes.find((node) => node.id === 'meat')!;
meat.data = { ...meat.data, externalPort: balancePort } as MaterialNodeData;
const plant = raptorDocument.nodes.find((node) => node.id === 'dew-dripper')!;
plant.data = { ...plant.data, pinned: true, count: 7 } as ProcessNodeData;
const raptorSource = structuredClone(raptorDocument);
const raptorProjection = project(raptorDocument);
const motherRecipe = raptorProjection.graph.drivers.find((driver) => driver.id === 'mother')?.recipes[0];
check('成年霸王鹦同配方既吃肉又产肉，桥接保留两侧而非只剩净消耗',
  raptorProjection.topologyIssues.length === 0
    && near(motherRecipe?.materialFlows?.meat.input, 0.8333333333333334)
    && near(motherRecipe?.materialFlows?.meat.output, 0.042735042735042736)
    && near(motherRecipe?.rates.meat, -0.7905982905982907),
  motherRecipe);
check('真实配方只给肉和浓盐冰断点附加方向系数，其他物质不携带结算元数据',
  raptorProjection.graph.drivers.every((driver) => driver.recipes.every((recipe) => (
    Object.keys(recipe.materialFlows ?? {}).every((id) => id === 'meat' || id === 'brine-ice')
  )))
    && raptorProjection.graph.boundaries.filter((boundary) => boundary.balanceBreakpoint).length === 2);
check('桥接不修改用户配方、固定值、节点和连线', isDeepStrictEqual(raptorDocument, raptorSource));

const splitRaptorProjection = project(manualSplit(raptorDocument, ['meat', 'brine-ice']));
const splitMother = splitRaptorProjection.graph.drivers.find((driver) => driver.id === 'mother')?.recipes[0];
check('手工剪开的真实母兽配方独立验证肉输入和输出系数',
  splitRaptorProjection.topologyIssues.length === 0
    && near(splitMother?.rates['meat-input'], -0.8333333333333334)
    && near(splitMother?.rates.meat, 0.042735042735042736)
    && splitMother?.materialFlows == null,
  splitMother);
const pairedRaptor = solveIntMinMax(raptorProjection.graph);
const splitRaptor = solveIntMinMax(splitRaptorProjection.graph);
check('同配方双向断点与手工拆肉、冰两口的实际规模一致，育幼继续吃完蛋',
  pairedRaptor.status === 'determined'
    && splitRaptor.status === 'determined'
    && near(scaleOf(pairedRaptor, 'dew-dripper'), 7)
    && near(scaleOf(pairedRaptor, 'nursery'), 8.917948717948716)
    && raptorProjection.graph.drivers.every((driver) => (
      near(scaleOf(pairedRaptor, driver.id), scaleOf(splitRaptor, driver.id))
    )),
  { paired: pairedRaptor.scales, manual: splitRaptor.scales });
check('真实肉与浓盐冰断点发布的净额等于手工输出加输入，不把gross消费发布为外补',
  ['meat', 'brine-ice'].every((id) => (
    near(externalOf(pairedRaptor, id),
      (externalOf(splitRaptor, id) ?? NaN) + (externalOf(splitRaptor, `${id}-input`) ?? NaN))
  ))
    && pairedRaptor.externals.every((external) => external.value <= 1e-7),
  { paired: pairedRaptor.externals, manual: splitRaptor.externals });

const ordinaryRaptor = structuredClone(raptorDocument);
ordinaryRaptor.nodes = ordinaryRaptor.nodes.map((node) => node.data.kind === 'material'
  ? { ...node, data: copyWithoutExternalPort(node.data as MaterialNodeData) }
  : node);
const ordinaryProjection = project(ordinaryRaptor);
check('普通真实计算图保留同材真实双向吞吐，但不因此启用断点',
  ordinaryProjection.graph.drivers.every((driver) => driver.recipes.every((recipe) =>
    Object.values(recipe.materialFlows ?? {}).every((flow) => flow.input > 0 && flow.output > 0)))
    && ordinaryProjection.graph.boundaries.every((boundary) => !boundary.balanceBreakpoint)
    && near(ordinaryProjection.graph.drivers.find((driver) => driver.id === 'mother')?.recipes[0].rates.meat,
      -0.7905982905982907));

const testDocument = (input: number, output: number, externalPort: MaterialExternalPort = balancePort): Document => ({
  nodes: [material('water', externalPort), {
    id: 'test-driver', type: 'process', position: { x: 0, y: 0 },
    data: {
      kind: 'process', processId: 'test:custom-driver', pinned: true, count: 1,
      testDriver: {
        schemaVersion: 1, name: '双向端口', discrete: false,
        ports: [{ id: 'in', direction: 'input', amount: input }, { id: 'out', direction: 'output', amount: output }],
      },
    },
  }],
  edges: [
    { id: 'input', source: 'water', target: 'test-driver', data: { testPort: { id: 'in' } } },
    { id: 'output', source: 'test-driver', target: 'water', data: { testPort: { id: 'out' } } },
  ],
});

// 测试端口输入值使用 kg/周期；线性系数使用 g/s。
const kgPerCycleToGs = 1000 / 600;
for (const [input, output] of [[3, 5], [3, 3]]) {
  const document = testDocument(input, output);
  const forward = project(document);
  const reverse = project({ nodes: [...document.nodes].reverse(), edges: [...document.edges].reverse() });
  const recipe = forward.graph.drivers[0]?.recipes[0];
  check(`测试驱动输入 ${input} 输出 ${output} 的原始两侧系数保留且不受边顺序影响`,
    forward.topologyIssues.length === 0
      && near(recipe?.materialFlows?.water.input, input * kgPerCycleToGs)
      && near(recipe?.materialFlows?.water.output, output * kgPerCycleToGs)
      && near(recipe?.rates.water, (output - input) * kgPerCycleToGs)
      && isDeepStrictEqual(recipe, reverse.graph.drivers[0]?.recipes[0]),
    recipe);
  const paired = solveIntMinMax(forward.graph);
  const split = solveIntMinMax(project(manualSplit(document, ['water'])).graph);
  check(`测试驱动 ${output}−${input} 净额和真实剪开后相减一致，并保持固定运行规模`,
    paired.status === 'determined' && split.status === 'determined'
      && near(scaleOf(paired, 'test-driver'), 1)
      && near(externalOf(paired, 'water'), (input - output) * kgPerCycleToGs)
      && near(externalOf(paired, 'water'),
        (externalOf(split, 'water') ?? NaN) + (externalOf(split, 'water-input') ?? NaN)),
    { paired, split });
}
const explicitInput = project(testDocument(5, 3, { mode: 'balance', dir: 'in' }));
check('显式输入平衡口保留真实双向端口，但不启用输出断点结算',
  explicitInput.graph.boundaries.some((boundary) => boundary.material === 'water'
    && boundary.importOnly && !boundary.balanceBreakpoint)
    && explicitInput.graph.drivers.some((driver) => driver.recipes.some((recipe) =>
      near(recipe.materialFlows?.water.input, 5 * 1000 / 600)
        && near(recipe.materialFlows?.water.output, 3 * 1000 / 600))));

const separate = testDocument(3, 5);
separate.nodes[0] = material('water-input', balancePort);
separate.nodes.push(material('water-output', balancePort));
separate.edges[0] = { ...separate.edges[0], source: 'water-input' };
separate.edges[1] = { ...separate.edges[1], target: 'water-output' };
const separateProjection = project(separate);
const separateRecipe = separateProjection.graph.drivers[0]?.recipes[0];
check('同物质不同节点仍分别记输入和输出，不能按物质名称合并成净正量',
  near(separateRecipe?.rates['water-input'], -3 * kgPerCycleToGs)
    && near(separateRecipe?.rates['water-output'], 5 * kgPerCycleToGs)
    && !separateRecipe?.materialFlows?.['water-input']
    && !separateRecipe?.materialFlows?.['water-output'],
  separateRecipe);
const separateSolved = solveMinMax(separateProjection.graph);
check('剪开的两个端点按跟随连接分别显示真实输入输出，不再套用断点的输入限制',
  separateSolved.status === 'determined'
    && near(externalOf(separateSolved, 'water-input'), 3 * kgPerCycleToGs)
    && near(externalOf(separateSolved, 'water-output'), -5 * kgPerCycleToGs));
separate.nodes[0] = material('water-input', { mode: 'pin', value: -2 * kgPerCycleToGs });
check('剪开后明确限制输入，输出侧的同名库存不能抵消输入侧缺口',
  solveMinMax(project(separate).graph).status === 'conflict');

const pumpDocument: Document = {
  nodes: [material('pump-water', balancePort), {
    id: 'pump', type: 'process', position: { x: 0, y: 0 },
    data: { kind: 'process', processId: 'b:LiquidPump:flow:Water', recipeIds: ['b:LiquidPump:flow:Water'], pinned: true, count: 1 },
  }],
  edges: [
    { id: 'pump-input', source: 'pump-water', target: 'pump' },
    { id: 'pump-output', source: 'pump', target: 'pump-water' },
  ],
};
const pumpProjection = project(pumpDocument);
const pumpRecipe = pumpProjection.graph.drivers[0]?.recipes[0];
check('真实液泵进出同一节点时净零但两侧各 10000 g/s，Provider 覆盖不能丢失通流',
  pumpProjection.topologyIssues.length === 0
    && near(pumpRecipe?.rates['pump-water'], 0)
    && near(pumpRecipe?.materialFlows?.['pump-water'].input, 10000)
    && near(pumpRecipe?.materialFlows?.['pump-water'].output, 10000),
  pumpRecipe);
const pumpComponents = partitionLinearGraph(pumpProjection.graph);
check('净零液泵与断点仍留在同一求解分量，不能按零净系数剥离gross依赖',
  pumpComponents.length === 1
    && pumpComponents[0].driverIds.includes('pump')
    && pumpComponents[0].materials.includes('pump-water'),
  pumpComponents.map(({ driverIds, materials }) => ({ driverIds, materials })));

if (failures > 0) process.exit(1);
console.log('\n平衡断点桥接检查全部通过 ✅');
