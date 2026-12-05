import { resolveCanvasDeletion } from '../components/canvasDeletion';
import { useStore } from '../store';

let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};

const state = () => useStore.getState();
state().resetCanvas();

const plantId = state().addProcessNode('p:UrchinPlant', { x: 0, y: 0 });
state().setPlantConfig(plantId, { wild: false, mutation: null });
const crusherId = state().addProcessNode('cr:RockCrusher_I_Urchin_O_Diamond', { x: 400, y: 0 });
state().addRecipeToProcess(crusherId, 'cr:RockCrusher_I_Urchin_O_Diamond');
const ventId = state().addProcessNode('g:UnderwaterVent', { x: 800, y: 0 });

const materialNodes = (materialId: string) => state().nodes.filter((node) => (
  node.data.kind === 'material' && node.data.materialId === materialId
));
const nodeConnectedTo = (materialId: string, processId: string) => materialNodes(materialId).find((node) => (
  state().edges.some((edge) => (
    (edge.source === node.id && edge.target === processId)
    || (edge.target === node.id && edge.source === processId)
  ))
));

const plantUrchin = nodeConnectedTo('Urchin', plantId);
const crusherUrchin = nodeConnectedTo('Urchin', crusherId);
const crusherDiamond = nodeConnectedTo('Diamond', crusherId);
const ventDiamond = nodeConnectedTo('Diamond', ventId);
if (!plantUrchin || !crusherUrchin || !crusherDiamond || !ventDiamond) {
  throw new Error('未能建立针胆树 → 碎石机 → 钻石潮汐泉回归图');
}
state().mergeMaterialNodes(plantUrchin.id, crusherUrchin.id);
state().mergeMaterialNodes(ventDiamond.id, crusherDiamond.id);

await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });

const before = state();
const resolution = resolveCanvasDeletion(before.nodes, before.edges, new Set([crusherId]));
if (resolution.kind !== 'delete') throw new Error(`碎石机删除解析失败：${resolution.kind}`);
state().deleteCanvasElements(
  resolution.nodes.map((node) => node.id),
  resolution.edges.map((edge) => edge.id),
);

const after = state();
const nodeIds = new Set(after.nodes.map((node) => node.id));
check('原子删除后碎石机节点已移除', !nodeIds.has(crusherId));
check('共享针胆只保留植物主链上的一个节点', materialNodes('Urchin').length === 1,
  `count=${materialNodes('Urchin').length}`);
check('共享钻石只保留潮汐泉主链上的一个节点', materialNodes('Diamond').length === 1,
  `count=${materialNodes('Diamond').length}`);
check('删除不会留下端点不存在的不可见边',
  after.edges.every((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target)));
check('原子删除只写入一条撤销历史', after.historyPast.length === 1,
  `history=${after.historyPast.length}`);

state().undo();
check('撤销可恢复碎石机节点', state().nodes.some((node) => node.id === crusherId));
check('撤销后仍只有一对共享针胆/钻石节点',
  materialNodes('Urchin').length === 1 && materialNodes('Diamond').length === 1,
  `urchin=${materialNodes('Urchin').length} diamond=${materialNodes('Diamond').length}`);

state().resetCanvas();
const exclusiveCrusherId = state().addProcessNode('cr:RockCrusher_I_Urchin_O_Diamond', { x: 400, y: 0 });
state().addRecipeToProcess(exclusiveCrusherId, 'cr:RockCrusher_I_Urchin_O_Diamond');
await Promise.resolve();
const exclusiveBefore = state();
const exclusiveResolution = resolveCanvasDeletion(
  exclusiveBefore.nodes,
  exclusiveBefore.edges,
  new Set([exclusiveCrusherId]),
);
if (exclusiveResolution.kind !== 'delete') throw new Error(`独占碎石机删除解析失败：${exclusiveResolution.kind}`);
state().deleteCanvasElements(
  exclusiveResolution.nodes.map((node) => node.id),
  exclusiveResolution.edges.map((edge) => edge.id),
);
check('独占碎石机与针胆/钻石端口会一次全部删除',
  state().nodes.length === 0 && state().edges.length === 0,
  `nodes=${state().nodes.length} edges=${state().edges.length}`);

console.log(failures === 0 ? '\n画布原子删除 store 回归全部通过 ✅' : `\n${failures} 项失败 ❌`);
if (failures > 0) process.exitCode = 1;
