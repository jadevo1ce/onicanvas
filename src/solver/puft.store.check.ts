// 飞鱼(Puft)邻近贵族开关回归：node --import tsx src/solver/puft.store.check.ts
// “贵族飞鱼临近”只是一项养殖配置，不创建 process→process 联系边。
import { useStore } from '../store';
import { processById } from '../data/processes';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';

const st = () => useStore.getState();
let fails = 0;
function check(name: string, cond: boolean, extra = '') {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
}

const procOf = (entityId: string) => (
  [...processById.values()].find((process) => (
    process.kind === 'critter' && process.entityId === entityId
  ))
);
const dense = procOf('PuftOxylite');
const prince = procOf('PuftAlpha');
const base = procOf('Puft');
if (!dense || !prince || !base) {
  console.log('❌ 找不到飞鱼过程(PuftOxylite/PuftAlpha/Puft)');
  process.exit(1);
}

const materialIdOfNode = (id: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === id);
  return node?.data.kind === 'material'
    ? (node.data as { materialId: string }).materialId
    : undefined;
};
const direction = (materialId: string, processNodeId: string): 'in' | 'out' | null => {
  for (const edge of st().edges) {
    if (edge.target === processNodeId && materialIdOfNode(edge.source) === materialId) return 'in';
    if (edge.source === processNodeId && materialIdOfNode(edge.target) === materialId) return 'out';
  }
  return null;
};
const configOf = (id: string) => {
  const node = st().nodes.find((candidate) => candidate.id === id);
  return node?.data.kind === 'process' ? node.data.critter : undefined;
};
const hasLegacyPrinceLink = () => st().edges.some((edge) => (
  (edge.data as { princeLink?: boolean } | undefined)?.princeLink === true
));

const ranchConfig = {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 4,
  replenish: 'adult' as const,
};

// A. 厚壳飞鱼只靠自身开关切换蛋经济，不需要放置或连接贵族节点。
{
  useStore.setState({ nodes: [], edges: [] });
  const denseId = st().addProcessNode(dense.id, { x: 0, y: 0 });
  st().setCritterConfig(denseId, { ...ranchConfig, princeNearby: false });
  st().setProcessCount(denseId, 8);

  check('关闭临近开关时保存 princeNearby=false',
    configOf(denseId)?.princeNearby === false);
  check('关闭临近开关时产贵族蛋',
    direction('PuftAlphaEgg', denseId) === 'out');
  check('关闭临近开关时补自身厚壳蛋',
    direction('PuftOxyliteEgg', denseId) === 'in');
  check('关闭临近开关时不存在 princeLink',
    !hasLegacyPrinceLink());

  st().setCritterConfig(denseId, { ...ranchConfig, princeNearby: true });
  check('开启临近开关时保存 princeNearby=true',
    configOf(denseId)?.princeNearby === true);
  check('开启临近开关后改为净产自身厚壳蛋',
    direction('PuftOxyliteEgg', denseId) === 'out');
  check('开启临近开关后不再产贵族蛋',
    direction('PuftAlphaEgg', denseId) === null);
  check('开启临近开关不需要贵族节点',
    st().nodes.filter((node) => node.data.kind === 'process').length === 1);
  check('开启临近开关不会创建 princeLink',
    !hasLegacyPrinceLink());

  st().setCritterConfig(denseId, { ...ranchConfig, princeNearby: false });
  check('再次关闭后恢复产贵族蛋',
    direction('PuftAlphaEgg', denseId) === 'out');
  check('再次关闭后恢复补自身厚壳蛋',
    direction('PuftOxyliteEgg', denseId) === 'in');
  check('反复切换始终不存在 princeLink',
    !hasLegacyPrinceLink());
}

// B. 其它飞鱼的蛋经济保持不变，也不借助联系边。
{
  useStore.setState({ nodes: [], edges: [] });
  const baseId = st().addProcessNode(base.id, { x: 0, y: 0 });
  st().setCritterConfig(baseId, ranchConfig);
  st().setProcessCount(baseId, 8);
  check('普通喷浮飞鱼产贵族蛋',
    direction('PuftAlphaEgg', baseId) === 'out');
  check('普通喷浮飞鱼补自身蛋',
    direction('PuftEgg', baseId) === 'in');

  const princeId = st().addProcessNode(prince.id, { x: 600, y: 0 });
  st().setCritterConfig(princeId, ranchConfig);
  st().setProcessCount(princeId, 1);
  check('贵族飞鱼产普通飞鱼蛋',
    direction('PuftEgg', princeId) === 'out');
  check('贵族飞鱼补自身贵族蛋',
    direction('PuftAlphaEgg', princeId) === 'in');
  check('普通与贵族蛋经济中不存在 princeLink',
    !hasLegacyPrinceLink());
}

console.log(fails === 0 ? '\n飞鱼临近贵族开关 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
