// 存档夹具回归:npx tsx src/solver/fixture.check.ts
// 加载 fixtures/burger-graph.json（按当前格式导出的综合汉堡图，含燃气灶的甲烷/CO₂ 端口）
// → 应无冲突、整数台数、汉堡达标。
// 以后改求解器后跑它 = 端到端不退化的守门。
import { readFileSync } from 'node:fs';
import { useStore } from '../store';
import { processById } from '../data/processes';

const st = () => useStore.getState();
let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`); };

const text = readFileSync('src/solver/fixtures/burger-graph.json', 'utf8');
st().importCanvas(text);

const conflict = st().conflict;
ok('无冲突', !conflict, conflict ? JSON.stringify(conflict.messages) : '');
// 熏炉迁移补出的 CO₂ 节点必须随新增边一起保留，不能留下指向缺失节点的悬空边。
ok('节点 42 / 边 56（含 3 条自补充蛋壳边与完整熏炉 CO₂ 端口）', st().nodes.length === 42 && st().edges.length === 56, `${st().nodes.length}/${st().edges.length}`);
const nodesById = new Map(st().nodes.map((node) => [node.id, node]));
const smoker = st().nodes.find((node) => node.data.kind === 'process'
  && node.data.processId === 'cr:Smoker_I_DinosaurMeat_WoodLog_O_SmokedDinosaurMeat');
const smokerCo2Edges = st().edges.filter((edge) => edge.source === smoker?.id
  && nodesById.get(edge.target)?.data.kind === 'material'
  && (nodesById.get(edge.target)?.data as { materialId?: string }).materialId === 'CarbonDioxide');
ok('熏炉同步 CO₂ 节点真实存在，全部连线端点完整',
  smokerCo2Edges.length === 1 && st().edges.every((edge) => nodesById.has(edge.source) && nodesById.has(edge.target)));

// 每个**激活**驱动节点都解出台数(裸节点跳过):建筑/转化器看 recipeIds、小动物看 critter 配置、植物看 plant 配置
const isActive = (d: { recipeIds?: string[]; critter?: unknown; plant?: unknown }) => (d.recipeIds?.length ?? 0) > 0 || d.critter != null || d.plant != null;
const procs = st().nodes.filter((n) => n.data.kind === 'process' && isActive(n.data as never));
const solved = procs.filter((n) => (n.data as { count?: number }).count != null);
ok('所有激活驱动解出台数', solved.length === procs.length, `${solved.length}/${procs.length}`);

// 动植物台数应为整数(离散驱动)
const discrete = procs.filter((n) => { const p = processById.get((n.data as { processId: string }).processId); return p?.kind === 'critter' || p?.kind === 'plant'; });
ok('图里有动植物(离散)', discrete.length > 0, `${discrete.length} 个`);
const allInt = discrete.every((n) => { const c = (n.data as { count?: number }).count ?? 0; return Math.abs(c - Math.round(c)) < 1e-6; });
ok('动植物台数皆整数', allInt);

// 汉堡固定输出达标:实际产出 ≥ 钉值(可多,ceil)
const burger = st().nodes.find((n) => n.data.kind === 'material' && (n.data as { materialId: string }).materialId === 'Burger');
const bBal = burger ? st().balance.find((b) => b.nodeId === burger.id) : undefined;
const bEp = burger?.data.kind === 'material' ? (burger.data as { externalPort?: { value: number } }).externalPort : undefined;
const bActual = (bEp?.value ?? 0) + (bBal?.net ?? 0);   // 修正后的实际输出
ok('汉堡实际产出 ≥ 钉值', bActual >= (bEp?.value ?? 0) - 1e-6, `actual=${bActual.toFixed(3)} pin=${bEp?.value?.toFixed(3)}`);

// 打印解出的台数一览(便于人工核对 / 以后回归基线)
const summary = procs.map((n) => `${(n.data as { processId: string }).processId.split(/[:#]/).slice(0, 2).join(':')}=${(n.data as { count?: number }).count}`);
console.log('台数:', summary.join('  '));

console.log(fails === 0 ? '\n全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
