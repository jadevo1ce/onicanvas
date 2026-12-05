// 堆肥堆沿用普通多配方建筑路径：裸节点、添加配方、排序、移除。
import { useStore } from '../store';
import { recipeIdsOf, recipeOrderOf, processById } from '../data/processes';
import { compostSteadyStats } from '../data/compostModel';
import { manualWorkStats } from '../data/manualFabricatorModel';
import type { MaterialNodeData, ProcessNodeData } from '../types';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
};
const st = () => useStore.getState();
const materialIdOf = (nodeId: string) => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const portRate = (processId: string, materialId: string, dir: 'in' | 'out') => {
  const edge = st().edges.find((candidate) => dir === 'in'
    ? candidate.target === processId && materialIdOf(candidate.source) === materialId
    : candidate.source === processId && materialIdOf(candidate.target) === materialId);
  return (edge?.data as { rate?: number } | undefined)?.rate;
};
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-6;

st().resetCanvas();
const compostId = st().addProcessNode('b:Compost:MushroomSeed', { x: 0, y: 0 });
let processData = st().nodes.find((node) => node.id === compostId)?.data as ProcessNodeData;
check('堆肥堆与普通建筑一致：落下时是裸节点', recipeIdsOf(processData).length === 0);

st().addRecipeToProcess(compostId, 'b:Compost:MushroomSeed');
st().addRecipeToProcess(compostId, 'b:Compost:Carrot');
processData = st().nodes.find((node) => node.id === compostId)?.data as ProcessNodeData;
const materialIds = st().nodes
  .filter((node) => node.data.kind === 'material')
  .map((node) => (node.data as MaterialNodeData).materialId);
check('可通过普通多配方入口添加两种投入', recipeIdsOf(processData).length === 2, recipeIdsOf(processData).join(','));
check('图中直接生成原始种子节点', materialIds.includes('MushroomSeed'), materialIds.join(','));
check('图中直接生成原始食物节点', materialIds.includes('Carrot'), materialIds.join(','));
check('图中不再生成 CompostX 中间节点', materialIds.every((id) => !id.startsWith('Compost')), materialIds.join(','));
check('两种配方复用同一个泥土输出', materialIds.filter((id) => id === 'Dirt').length === 1, materialIds.join(','));

const defaultCompostWork = manualWorkStats(processById.get('b:Compost:MushroomSeed')!);
const dark = compostSteadyStats(defaultCompostWork.efficiencyMultiplier);
check('新节点默认S20，并按翻堆停机折算两种输入与共享泥土输出',
  defaultCompostWork.normalized.attributeLevel === 20
  && near(portRate(compostId, 'MushroomSeed', 'in'), dark.inputRateGs)
  && near(portRate(compostId, 'Carrot', 'in'), dark.inputRateGs)
  && near(portRate(compostId, 'Dirt', 'out'), dark.outputRateGs),
  JSON.stringify({
    multiplier: defaultCompostWork.efficiencyMultiplier,
    expected: dark,
    mushroom: portRate(compostId, 'MushroomSeed', 'in'),
    carrot: portRate(compostId, 'Carrot', 'in'),
    dirt: portRate(compostId, 'Dirt', 'out'),
  }));
const dirtNode = st().nodes.find((node) => node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === 'Dirt');
if (dirtNode) st().setExternalPort(dirtNode.id, { mode: 'pin', value: dark.outputRateGs });
processData = st().nodes.find((node) => node.id === compostId)?.data as ProcessNodeData;
const solvedCompost = st().solveTrace.processes[compostId];
check('普通多配方堆肥堆回填各配方规模之和，不在边已确定时仍显示待求',
  solvedCompost?.determined === true
  && near(solvedCompost.actualScale, 1)
  && near(processData.count, solvedCompost.actualScale ?? NaN),
  JSON.stringify({ count: processData.count, solved: solvedCompost }));
st().setManualWorkConfig(compostId, { attributeLevel: 10, lit: true });
processData = st().nodes.find((node) => node.id === compostId)?.data as ProcessNodeData;
const boosted = compostSteadyStats(3.65);
check('力量10且有光时重对账所有堆肥配方，但长期速率仍低于100g/s',
  processData.manualWork?.attributeLevel === 10
  && processData.manualWork?.lit === true
  && near(portRate(compostId, 'MushroomSeed', 'in'), boosted.inputRateGs)
  && near(portRate(compostId, 'Dirt', 'out'), boosted.outputRateGs)
  && boosted.outputRateGs < 100);

st().setRecipeOrder(compostId, ['b:Compost:Carrot', 'b:Compost:MushroomSeed']);
processData = st().nodes.find((node) => node.id === compostId)?.data as ProcessNodeData;
check('堆肥配方使用统一排序优先级', recipeOrderOf(processData).join(',') === 'b:Compost:Carrot,b:Compost:MushroomSeed', recipeOrderOf(processData).join(','));

st().removeRecipeFromProcess(compostId, 'b:Compost:MushroomSeed');
processData = st().nodes.find((node) => node.id === compostId)?.data as ProcessNodeData;
check('统一移除按钮可移除堆肥配方', recipeIdsOf(processData).join(',') === 'b:Compost:Carrot', recipeIdsOf(processData).join(','));
check('移除后不再保留孤立种子节点', !st().nodes.some((node) => node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === 'MushroomSeed'));

st().resetCanvas();
console.log(fails === 0 ? '\n堆肥统一多配方流程 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
