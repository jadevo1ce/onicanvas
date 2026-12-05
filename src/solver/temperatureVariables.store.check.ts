// 具名温度变量回归：pnpm exec tsx src/solver/temperatureVariables.store.check.ts
import type { Edge } from '@xyflow/react';
import { useStore } from '../store';
import type { FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { temperatureVariablesOf } from '../temperatureVariables';

let failures = 0;
const check = (name: string, condition: boolean, extra = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 0.001) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);
const st = () => useStore.getState();
const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const edgeBy = (processNodeId: string, materialId: string, direction: 'input' | 'output'): Edge | undefined => (
  st().edges.find((edge) => direction === 'input'
    ? edge.target === processNodeId && materialIdOf(edge.source) === materialId
    : edge.source === processNodeId && materialIdOf(edge.target) === materialId)
);
const temperatureOf = (nodeId: string | undefined) => {
  const node = nodeId ? st().nodes.find((candidate) => candidate.id === nodeId) : undefined;
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).temperature : undefined;
};

st().resetCanvas();
const waterInput = st().addMaterialNode('Water', { x: 0, y: 0 });
const temperatureProcess = st().addBareDriver(waterInput, 'custom:TemperatureChange#heat', 'dest');
if (!temperatureProcess) throw new Error('无法创建温度变化节点');
st().setTemperatureChangeConfig(temperatureProcess, {
  materialId: 'Water',
  fromC: 20,
  toC: 80,
});
const waterOutput = edgeBy(temperatureProcess, 'Water', 'output')?.target;
const heatNode = edgeBy(temperatureProcess, 'Heat', 'input')?.source;
if (!waterOutput || !heatNode) throw new Error('温度变化节点端口不完整');
st().setExternalPort(waterInput, { mode: 'pin', value: -1000 });
st().setExternalPort(waterOutput, { mode: 'pin', value: 1000 });
// 0 Heat 是测试用的显式方程锚：20°C 水经过显热节点后仍应为 20°C。
st().setExternalPort(heatNode, { mode: 'pin', value: 0 });

const firstVariableId = st().createTemperatureVariable(waterOutput, 'x');
const linkedWater = st().addMaterialNode('Water', { x: 520, y: 0 });
const reusedVariableId = st().createTemperatureVariable(linkedWater, ' x ');
const firstOutputTemperature = temperatureOf(waterOutput);
const linkedTemperature = temperatureOf(linkedWater);

check('同名创建会复用同一个稳定变量 ID', !!firstVariableId && reusedVariableId === firstVariableId,
  `first=${firstVariableId} reused=${reusedVariableId}`);
check('变量目录由成员节点派生并统计全部成员', (() => {
  const variables = temperatureVariablesOf(st().nodes);
  return variables.length === 1
    && variables[0].name === 'x'
    && variables[0].memberNodeIds.includes(waterOutput)
    && variables[0].memberNodeIds.includes(linkedWater);
})(), JSON.stringify(temperatureVariablesOf(st().nodes)));
check('同一变量只使用一个热方程未知量并向全部成员回填',
  near(firstOutputTemperature?.valueC, 20)
  && near(linkedTemperature?.valueC, 20),
  `output=${firstOutputTemperature?.valueC} linked=${linkedTemperature?.valueC}`);
check('求解回填不会把变量退化为匿名待求',
  firstOutputTemperature?.mode === 'variable'
  && linkedTemperature?.mode === 'variable'
  && firstOutputTemperature.variableId === firstVariableId
  && linkedTemperature.variableId === firstVariableId,
  JSON.stringify({ firstOutputTemperature, linkedTemperature }));

st().renameTemperatureVariable(firstVariableId!, 'T回');
check('变量改名同步全部成员但稳定 ID 不变',
  temperatureOf(waterOutput)?.variableName === 'T回'
  && temperatureOf(linkedWater)?.variableName === 'T回'
  && temperatureOf(linkedWater)?.variableId === firstVariableId);

const independentWater = st().addMaterialNode('Water', { x: 520, y: 120 });
const independentVariableId = st().createTemperatureVariable(independentWater, 'y');
check('不同名字创建独立变量身份', !!independentVariableId && independentVariableId !== firstVariableId);
st().assignTemperatureVariable(independentWater, firstVariableId!);
check('可以从已有变量目录重新分配成员',
  temperatureOf(independentWater)?.variableId === firstVariableId
  && near(temperatureOf(independentWater)?.valueC, 20));

st().setAutoSolve(false);
st().setMaterialTemperature(waterInput, { mode: 'fixed', valueC: 30 });
check('关闭自动求解后标记待求并保留变量关系',
  st().solveDirty
  && temperatureOf(waterOutput)?.mode === 'variable'
  && temperatureOf(waterOutput)?.variableId === firstVariableId,
  JSON.stringify(temperatureOf(waterOutput)));
st().calculateNow();
check('手动计算后变量成员重新得到同一结果',
  near(temperatureOf(waterOutput)?.valueC, 30)
  && near(temperatureOf(linkedWater)?.valueC, 30)
  && near(temperatureOf(independentWater)?.valueC, 30));

const exported = st().exportCanvas();
st().resetCanvas();
st().importCanvas(exported);
const restoredVariableMembers = st().nodes.filter((node) => (
  node.data.kind === 'material'
  && (node.data as MaterialNodeData).temperature?.mode === 'variable'
  && (node.data as MaterialNodeData).temperature?.variableId === firstVariableId
));
check('当前画布导出导入保留变量身份与成员关系', restoredVariableMembers.length === 3,
  JSON.stringify(restoredVariableMembers.map((node) => ({ id: node.id, temperature: (node.data as MaterialNodeData).temperature }))));

const restoredProcess = st().nodes.find((node) => node.data.kind === 'process'
  && (node.data as ProcessNodeData).processId === 'custom:TemperatureChange#heat');
check('变量存档往返不破坏原温度变化节点', !!restoredProcess);

// 用户不需要理解“创建 / 删除变量”：名称本身就是等温关系。
// 输入同名会自动联立，当最后一个引用离开时，该名称也会自然从目录消失。
st().resetCanvas();
st().setAutoSolve(false);
const firstNamedWater = st().addMaterialNode('Water', { x: 0, y: 0 });
const secondNamedWater = st().addMaterialNode('Water', { x: 180, y: 0 });
const existingYWater = st().addMaterialNode('Water', { x: 360, y: 0 });
const upperCaseWater = st().addMaterialNode('Water', { x: 540, y: 0 });
const sharedXId = st().setTemperatureVariableName(firstNamedWater, 'x');
const reusedXId = st().setTemperatureVariableName(secondNamedWater, ' x ');
const existingYId = st().setTemperatureVariableName(existingYWater, 'y');

check('同名字符串自动联立，无需显式创建或选择',
  !!sharedXId && reusedXId === sharedXId,
  `x=${sharedXId} reused=${reusedXId}`);

const reassignedYId = st().setTemperatureVariableName(firstNamedWater, 'y');
check('将当前节点从 x 改为 y 只重新绑定当前节点',
  reassignedYId === existingYId
  && temperatureOf(firstNamedWater)?.variableName === 'y'
  && temperatureOf(firstNamedWater)?.variableId === existingYId
  && temperatureOf(secondNamedWater)?.variableName === 'x'
  && temperatureOf(secondNamedWater)?.variableId === sharedXId
  && temperatureOf(existingYWater)?.variableId === existingYId,
  JSON.stringify({
    first: temperatureOf(firstNamedWater),
    second: temperatureOf(secondNamedWater),
    existingY: temperatureOf(existingYWater),
  }));

const upperCaseId = st().setTemperatureVariableName(upperCaseWater, 'X');
check('变量名大小写敏感，x 与 X 是两个关系',
  !!upperCaseId
  && upperCaseId !== sharedXId
  && temperatureVariablesOf(st().nodes).some((variable) => variable.name === 'x')
  && temperatureVariablesOf(st().nodes).some((variable) => variable.name === 'X'));

st().setMaterialTemperature(firstNamedWater, { mode: 'solve' });
check('还有成员引用 y 时，y 仍保留在名称目录',
  temperatureVariablesOf(st().nodes).some((variable) => (
    variable.name === 'y' && variable.memberNodeIds.length === 1
  )));
st().setMaterialTemperature(existingYWater, { mode: 'solve' });
check('最后一个成员离开后，y 自动从名称目录消失',
  !temperatureVariablesOf(st().nodes).some((variable) => variable.name === 'y'),
  JSON.stringify(temperatureVariablesOf(st().nodes)));
st().setMaterialTemperature(secondNamedWater, { mode: 'solve' });
check('最后一个成员离开后，x 也无需显式删除',
  !temperatureVariablesOf(st().nodes).some((variable) => variable.name === 'x'),
  JSON.stringify(temperatureVariablesOf(st().nodes)));

// 旧档可能把“显示名”与“内部 ID”存成不一致的状态。导入入口必须按现在的
// 名称语义一次修复，避免一张旧画布在求解器中产生隐形的同名异变量。
st().resetCanvas();
const legacySameNameFirst = st().addMaterialNode('Water', { x: 0, y: 0 });
const legacySameNameSecond = st().addMaterialNode('Water', { x: 180, y: 0 });
const legacySameIdOtherName = st().addMaterialNode('Water', { x: 360, y: 0 });
const legacyNameOnly = st().addMaterialNode('Water', { x: 540, y: 0 });
const legacyEmptyName = st().addMaterialNode('Water', { x: 720, y: 0 });

type SavedMaterialNode = {
  id: string;
  data: Record<string, unknown>;
};
type SavedDocument = {
  nodes: SavedMaterialNode[];
  [key: string]: unknown;
};
const legacyDocument = JSON.parse(st().exportCanvas()) as SavedDocument;
const setLegacyTemperature = (nodeId: string, temperature: Record<string, unknown>) => {
  const node = legacyDocument.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) throw new Error(`旧温度变量迁移夹具缺少节点：${nodeId}`);
  node.data.temperature = temperature;
};
setLegacyTemperature(legacySameNameFirst, {
  mode: 'variable',
  variableId: 'legacy-shared-first',
  variableName: 'legacy',
});
setLegacyTemperature(legacySameNameSecond, {
  mode: 'variable',
  variableId: 'legacy-shared-second',
  variableName: ' legacy ',
});
setLegacyTemperature(legacySameIdOtherName, {
  mode: 'variable',
  variableId: 'legacy-shared-first',
  variableName: 'other',
});
setLegacyTemperature(legacyNameOnly, {
  mode: 'variable',
  variableName: 'name-only',
});
setLegacyTemperature(legacyEmptyName, {
  mode: 'variable',
  variableId: 'legacy-empty-name',
  variableName: '   ',
});

st().importCanvas(JSON.stringify(legacyDocument));
const repairedSameNameFirst = temperatureOf(legacySameNameFirst);
const repairedSameNameSecond = temperatureOf(legacySameNameSecond);
const repairedSameIdOtherName = temperatureOf(legacySameIdOtherName);
const repairedNameOnly = temperatureOf(legacyNameOnly);
const repairedEmptyName = temperatureOf(legacyEmptyName);

check('导入时同名异 ID 合并为同一个变量',
  repairedSameNameFirst?.mode === 'variable'
  && repairedSameNameSecond?.mode === 'variable'
  && repairedSameNameFirst.variableId === 'legacy-shared-first'
  && repairedSameNameSecond.variableId === repairedSameNameFirst.variableId
  && repairedSameNameFirst.variableName === 'legacy'
  && repairedSameNameSecond.variableName === 'legacy',
  JSON.stringify({ repairedSameNameFirst, repairedSameNameSecond }));
check('导入时同 ID 异名拆分为独立变量',
  repairedSameIdOtherName?.mode === 'variable'
  && repairedSameIdOtherName.variableName === 'other'
  && !!repairedSameIdOtherName.variableId
  && repairedSameIdOtherName.variableId !== repairedSameNameFirst?.variableId,
  JSON.stringify({ repairedSameNameFirst, repairedSameIdOtherName }));
check('导入时只有名称、缺少 ID 的旧变量会自动补全身份',
  repairedNameOnly?.mode === 'variable'
  && repairedNameOnly.variableName === 'name-only'
  && typeof repairedNameOnly.variableId === 'string'
  && repairedNameOnly.variableId.length > 0,
  JSON.stringify(repairedNameOnly));
check('导入时空名称旧变量退回独立待求，不保留隐形关系',
  repairedEmptyName?.mode === 'solve'
  && !repairedEmptyName.variableId
  && !repairedEmptyName.variableName,
  JSON.stringify(repairedEmptyName));
check('旧档修复后的名称目录只包含可见有效名称', (() => {
  const variables = temperatureVariablesOf(st().nodes);
  return variables.length === 3
    && variables.some((variable) => variable.name === 'legacy' && variable.memberNodeIds.length === 2)
    && variables.some((variable) => variable.name === 'other' && variable.memberNodeIds.length === 1)
    && variables.some((variable) => variable.name === 'name-only' && variable.memberNodeIds.length === 1);
})(), JSON.stringify(temperatureVariablesOf(st().nodes)));

// 折叠边界在外层画布与子图快照中共用 node id；旧档若两份温度配置不一致，
// 外层公开边界才是用户实际编辑的数据源，不能因 group 排在 nodes 数组前面就让子图旧值反向覆盖。
const legacyFoldBoundaryId = 'mat_shared_temperature_boundary';
st().importCanvas(JSON.stringify({
  format: 'oni-canvas',
  version: 7,
  nodes: [
    {
      id: 'grp_legacy_temperature_boundary',
      type: 'foldnode',
      position: { x: 0, y: 0 },
      data: {
        kind: 'group',
        name: '旧折叠温度变量',
        subgraph: {
          nodes: [{
            id: legacyFoldBoundaryId,
            type: 'material',
            position: { x: -160, y: 0 },
            data: {
              kind: 'material',
              materialId: 'Water',
              temperature: {
                mode: 'variable',
                variableId: 'child-id',
                variableName: 'child',
              },
            },
          }],
          edges: [],
          boundaryNodeIds: [legacyFoldBoundaryId],
        },
      },
    },
    {
      id: legacyFoldBoundaryId,
      type: 'material',
      position: { x: 200, y: 0 },
      data: {
        kind: 'material',
        materialId: 'Water',
        temperature: {
          mode: 'variable',
          variableId: 'root-id',
          variableName: 'root',
        },
      },
    },
  ],
  edges: [{
    id: 'fold:grp_legacy_temperature_boundary:mat_shared_temperature_boundary:out',
    source: 'grp_legacy_temperature_boundary',
    target: legacyFoldBoundaryId,
    type: 'rate',
    data: { fold: true },
  }],
  moduleLabels: {},
}));
const repairedFoldRoot = temperatureOf(legacyFoldBoundaryId);
const repairedFoldGroup = st().nodes.find((node) => node.id === 'grp_legacy_temperature_boundary');
const repairedFoldChild = repairedFoldGroup?.data.kind === 'group'
  ? ((repairedFoldGroup.data as FoldNodeData).subgraph.nodes.find((node) => node.id === legacyFoldBoundaryId)?.data as MaterialNodeData | undefined)?.temperature
  : undefined;
check('导入折叠旧档时外层边界温度变量覆盖同 id 子图快照',
  repairedFoldRoot?.mode === 'variable'
  && repairedFoldChild?.mode === 'variable'
  && repairedFoldRoot.variableName === 'root'
  && repairedFoldChild.variableName === 'root'
  && repairedFoldRoot.variableId === 'root-id'
  && repairedFoldChild.variableId === 'root-id',
  JSON.stringify({ repairedFoldRoot, repairedFoldChild }));

if (failures) process.exit(1);
console.log('\n具名温度变量 store 回归全部通过 ✅');
