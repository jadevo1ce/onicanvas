import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 动态种群=小数台数回归:npx tsx src/solver/fractional.check.ts
// 两类小动物驱动:种群靠**外部蛋输入**补充(净蛋<0=缺蛋入)→ 动态、台数小数;自持/余蛋(净蛋≥0)→ 固定群、整数。
// cfg.fractional 显式覆盖(食物限种群等特殊场景手动开 / 强制整数)。用肉(死亡掉落)输出钉 2.5×单只率 → 理想 2.5 只。
import { useStore } from '../store';
import { processById } from '../data/processes';
import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import type { ProcessNodeData } from '../types';

const st = () => useStore.getState();
let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`); };
const matIdOfNode = (nid: string) => { const n = st().nodes.find((x) => x.id === nid); return n?.data.kind === 'material' ? (n.data as { materialId: string }).materialId : undefined; };
const realDir = (matId: string, procId: string): 'in' | 'out' | null => {
  for (const e of st().edges) {
    if ((e.data as { boundary?: boolean })?.boundary) continue;
    if (e.target === procId && matIdOfNode(e.source) === matId) return 'in';
    if (e.source === procId && matIdOfNode(e.target) === matId) return 'out';
  }
  return null;
};
const hatch = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Hatch');
if (!hatch) { console.log('❌ 找不到 Hatch'); process.exit(1); }
const countOf = (id: string) => { const n = st().nodes.find((x) => x.id === id); return n?.data.kind === 'process' ? (n.data as { count?: number }).count ?? 0 : 0; };
type Cfg = Parameters<ReturnType<typeof st>['setCritterConfig']>[1];
function driveByMeat(cfg: Cfg, x: number) {
  const id = st().addProcessNode(hatch!.id, { x, y: 0 });
  st().setCritterConfig(id, cfg);
  const meatEdge = st().edges.find((e) => e.source === id && matIdOfNode(e.target) === 'Meat');
  const rate = (meatEdge?.data as { rate?: number })?.rate ?? 0;
  if (meatEdge) st().setExternalPort(meatEdge.target, { mode: 'pin', value: 2.5 * rate });
  return id;
}

// A. 自动小数:散养不喂(净蛋<0=缺蛋入)→ 蛋为输入边、台数浮动小数
const a = driveByMeat({ tame: true, fed: false, happiness: 0, replenish: 'adult' }, 0);
ok('A 缺蛋入(egg=in)', realDir('HatchEgg', a) === 'in');
ok('A 自动→小数台数 ≈2.5', Math.abs(countOf(a) - 2.5) < 1e-3, `count=${countOf(a)}`);

// B. 自动整数:精养(净蛋>0=余蛋出)→ 蛋为输出边、台数取整
const b = driveByMeat({ tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult' }, 1500);
ok('B 余蛋出(egg=out)', realDir('HatchEgg', b) === 'out');
ok('B 自动→整数台数 =3(ceil 2.5)', countOf(b) === 3, `count=${countOf(b)}`);

// C. 显式小数覆盖:精养(本应整数)但 fractional:true → 小数
const c = driveByMeat({ tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult', fractional: true }, 3000);
ok('C 显式小数 ≈2.5(覆盖自动整数)', Math.abs(countOf(c) - 2.5) < 1e-3, `count=${countOf(c)}`);

// D. 显式整数覆盖:散养(本应小数)但 fractional:false → 整数
const d = driveByMeat({ tame: true, fed: false, happiness: 0, replenish: 'adult', fractional: false }, 4500);
ok('D 显式整数 =3(覆盖自动小数)', countOf(d) === 3, `count=${countOf(d)}`);

// 植物默认保持整数；开启小数后，数量和整条物料链均按实际需求缩放。
useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });
const plant = st().addProcessNode('p:BasicSingleHarvestPlant', { x: 0, y: 0 });
st().setPlantConfig(plant, { ...DEFAULT_PLANT_CONFIG });
const cropEdge = st().edges.find((edge) => edge.source === plant && matIdOfNode(edge.target) === 'BasicPlantFood');
if (!cropEdge) throw new Error('Missing Mealwood crop output');
const cropRate = (cropEdge.data as { rate: number }).rate;
const setCropDemand = (count: number) => st().setExternalPort(cropEdge.target, { mode: 'pin', value: count * cropRate });
setCropDemand(2.5);
ok('植物默认整数：2.5 株需求取整为 3', countOf(plant) === 3, `count=${countOf(plant)}`);
st().setPlantConfig(plant, { ...DEFAULT_PLANT_CONFIG, fractional: true });
ok('植物开启小数：需求反推 2.5 株', Math.abs(countOf(plant) - 2.5) < 1e-6, `count=${countOf(plant)}`);
ok('植物小数模式保持求解数量未固定', (st().nodes.find((node) => node.id === plant)!.data as ProcessNodeData).pinned !== true);
const dirtEdge = st().edges.find((edge) => edge.target === plant && matIdOfNode(edge.source) === 'Dirt');
const dirtRate = (dirtEdge?.data as { rate?: number })?.rate ?? 0;
const dirtFlow = st().balance.find((row) => row.materialId === 'Dirt')?.flow ?? 0;
ok('植物小数株数按比例消耗肥料', dirtRate > 0 && Math.abs(dirtFlow - 2.5 * dirtRate) < 1e-6, `flow=${dirtFlow}`);
st().setPlantConfig(plant, { ...DEFAULT_PLANT_CONFIG, fractional: false });
ok('植物切回整数：立即重算为 3 株', countOf(plant) === 3, `count=${countOf(plant)}`);
st().setPlantConfig(plant, { ...DEFAULT_PLANT_CONFIG, fractional: true });
setCropDemand(0.5);
ok('植物支持不足一株的需求', Math.abs(countOf(plant) - 0.5) < 1e-6, `count=${countOf(plant)}`);
st().importCanvas(st().exportCanvas());
st().solve();
const restoredPlant = st().nodes.find((node) => node.id === plant)!.data as ProcessNodeData;
ok('植物小数配置与结果在画布导出导入后保留', restoredPlant.plant?.fractional === true && Math.abs(countOf(plant) - 0.5) < 1e-6);

console.log(fails === 0 ? '\n全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
