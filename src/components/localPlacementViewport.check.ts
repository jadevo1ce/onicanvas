// 新增节点后的局部视口回归：node --import tsx src/components/localPlacementViewport.check.ts
import { readFileSync } from 'node:fs';
import { useStore } from '../store';
import { localPlacementNodeIds, lockedZoomFitViewOptions } from './localPlacementViewport';

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const before = new Set(['far-left', 'egg', 'far-right']);
const after = [
  { id: 'far-left' },
  { id: 'egg' },
  { id: 'far-right' },
  { id: 'cull-driver' },
  { id: 'meat' },
  { id: 'phosphorite' },
];
const localIds = localPlacementNodeIds('egg', before, after);

check('远处既有分量不会进入新增节点的适配范围',
  JSON.stringify(localIds) === JSON.stringify(['egg', 'cull-driver', 'meat', 'phosphorite']));

const options = lockedZoomFitViewOptions(localIds, 1.37);
check('局部聚焦用相同的最小与最大缩放锁住当前 137%',
  options?.minZoom === 1.37 && options.maxZoom === 1.37);
check('局部聚焦只把锚点和本次新增节点交给 fitView',
  JSON.stringify(options?.nodes) === JSON.stringify(localIds.map((id) => ({ id }))));

check('重复添加或纯配置修改没有新根节点时不触发视口变化',
  localPlacementNodeIds('egg', before, after.slice(0, 3)).length === 0);
check('嵌套详情的锚点不在当前根画布时不误操作主视口',
  localPlacementNodeIds('nested-egg', before, after).length === 0);
check('隐藏的新节点不会触发不可见目标的视口适配',
  localPlacementNodeIds('egg', before, [...after.slice(0, 3), { id: 'hidden-new', hidden: true }]).length === 0);
check('异常缩放值使用安全默认值且不会放开缩放边界', (() => {
  const fallback = lockedZoomFitViewOptions(['egg', 'cull-driver'], Number.NaN);
  return fallback?.minZoom === 1 && fallback.maxZoom === 1;
})());

const state = () => useStore.getState();
const farWater = state().addMaterialNode('Water', { x: -15_000, y: 0 });
const realEgg = state().addMaterialNode('HatchEgg', { x: 0, y: 0 });
const farOxygen = state().addMaterialNode('Oxygen', { x: 15_000, y: 0 });
const beforeCull = new Set(state().nodes.map((node) => node.id));
state().addEggConversion(realEgg, 'cull:HatchEgg');
const realCullIds = localPlacementNodeIds(realEgg, beforeCull, state().nodes);
const newMaterialIds = realCullIds.slice(1).map((id) => {
  const node = state().nodes.find((candidate) => candidate.id === id);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
});
check('真实孵化屠宰路径只聚焦蛋与新建肉/蛋壳节点',
  realCullIds[0] === realEgg
  && new Set(newMaterialIds).size === 2
  && newMaterialIds.includes('Meat')
  && newMaterialIds.includes('EggShell')
  && !realCullIds.includes(farWater)
  && !realCullIds.includes(farOxygen));

const beforeRepeatedCull = new Set(state().nodes.map((node) => node.id));
state().addEggConversion(realEgg, 'cull:HatchEgg');
check('重复点击孵化屠宰只补既有连接时不移动视口',
  localPlacementNodeIds(realEgg, beforeRepeatedCull, state().nodes).length === 0);

const materialDetail = readFileSync(new URL('./MaterialDetail.tsx', import.meta.url), 'utf8');
const driverPanel = readFileSync(new URL('./detail/DriverPanel.tsx', import.meta.url), 'utf8');
check('物质去处与配方增删共用局部视口包装器',
  materialDetail.includes('useLocalPlacementViewport(nodeId)')
  && driverPanel.includes('useLocalPlacementViewport(nodeId)'));
check('两个详情面板都不再执行无范围的全画布 fitView',
  !materialDetail.includes('fitView({ duration: 400, padding: 0.22')
  && !driverPanel.includes('fitView({ duration: 400, padding: 0.22'));

if (failures) process.exit(1);
console.log('\n新增节点局部视口检查全部通过 ✅');
