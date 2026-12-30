import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 多食物小动物回归：npx tsx src/solver/multifood.check.ts
// 一群小动物同时吃多种食物 → 每食物一条配方,求解器按画布供给在它们间分配进食量(总台数=Σ,不变)。
//  · 模型层：critterPorts.meta.multiFood / foodPorts / sharedOutputs；缺省单食物回退。
//  · 桥接层：driver 含 N 条配方、fixedCount 钉的是总台数(Σscale)。
//  · 求解层：与拆分无关的产物(煤)确定；钉死某食物供给 → 该食物吃满该量、其余食物补足(供给驱动拆分)。
import { useStore } from '../store';
import { processById } from '../data/processes';
import { critterPorts, critterFoods } from '../data/critterModel';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { solveIntMinMax } from '@engine-test/linsolve';
import type { AppNode } from '../store';
import type { CritterConfig, MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const approx = (a: number, b: number, t = 3) => Math.abs(a - b) <= t;
const flowOf = (matId: string) => st().balance.find((b) => b.materialId === matId)?.flow ?? 0;
const reset = () => useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });

const hatch = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Hatch');
if (!hatch) { console.log('❌ 找不到 Hatch 过程'); process.exit(1); }
const foods = critterFoods('Hatch').map((f) => f.id);
const [f0, f1] = foods; // 头两种食物

const glassDeer = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'GlassDeer');
if (!glassDeer) { console.log('❌ 找不到 GlassDeer 过程'); process.exit(1); }

// ── 模型层：多食物 meta + 缺省单食物回退 ───────────────────────────────────
{
  const cfg: CritterConfig = { tame: true, fed: true, happiness: 8, replenish: 'adult', foodIds: [f0, f1] };
  const m = critterPorts('Hatch', cfg).meta;
  check('multiFood meta=true', m.multiFood === true);
  check('foodPorts=2', m.foodPorts.length === 2, `got ${m.foodPorts.length}`);
  check('两食物各自端口', m.foodPorts.map((p) => p.food).sort().join(',') === [f0, f1].sort().join(','));
  check('sharedOutputs 含蛋(不含①食物产物)', m.sharedOutputs.some((p) => p.materialId === 'HatchEgg'));
  check('sharedOutputs 含自补充蛋壳', m.sharedOutputs.some((p) => p.materialId === 'EggShell'));
  check('sharedOutputs 不含煤(=①食物产物)', !m.sharedOutputs.some((p) => p.materialId === 'Carbon'));

  const m1 = critterPorts('Hatch', { tame: true, fed: true, happiness: 8, replenish: 'adult' }).meta;
  check('缺省(未选食物) multiFood=false', m1.multiFood === false);
  check('缺省 foodPorts=1(回退首条)', m1.foodPorts.length === 1, `got ${m1.foodPorts.length}`);
}

// ── 专属食物剪毛：玻璃角只能挂到深渊晶石分支，不能成为多食物共享输出 ────────
{
  const cfg: CritterConfig = {
    tame: true,
    fed: true,
    happiness: 4,
    replenish: 'adult',
    shear: true,
    foodIds: ['Katairite', 'PrickleFruit'],
  };
  const ports = critterPorts('GlassDeer', cfg);
  const required = ports.meta.foodPorts.find((port) => port.foodId === 'Katairite');
  const other = ports.meta.foodPorts.find((port) => port.foodId === 'PrickleFruit');
  check('碎晶狐鹿多食物仍生成两条配方端口', ports.meta.multiFood && ports.meta.foodPorts.length === 2);
  check('玻璃只挂深渊晶石分支', required?.extraOutputs?.some((port) => port.materialId === 'Glass') === true);
  check('普通食物分支不产玻璃', other?.extraOutputs?.some((port) => port.materialId === 'Glass') !== true);
  check('玻璃不是多食物共享输出', !ports.meta.sharedOutputs.some((port) => port.materialId === 'Glass'));

  const duplicate = critterPorts('GlassDeer', { ...cfg, foodIds: ['Katairite', 'Katairite'] });
  check('重复食物选择会稳定去重为单配方', duplicate.meta.multiFood === false && duplicate.meta.foodPorts.length === 1);

  const goldPorts = critterPorts('GoldBelly', {
    ...cfg,
    foodIds: ['FriesCarrot', 'Carrot'],
  });
  const fries = goldPorts.meta.foodPorts.find((port) => port.foodId === 'FriesCarrot');
  const carrot = goldPorts.meta.foodPorts.find((port) => port.foodId === 'Carrot');
  check('皇犸兔头冠只挂胡萝卜薯条分支', fries?.extraOutputs?.some((port) => port.materialId === 'GoldBellyCrown') === true);
  check('皇犸兔普通胡萝卜分支不产头冠材料', carrot?.extraOutputs?.some((port) => port.materialId === 'GoldBellyCrown') !== true);
}

// ── 桥接 + 求解：6 哈奇吃 f0+f1 → 2 配方、总台数 6、煤确定、供给驱动拆分 ─────────
{
  reset();
  const pid = st().addProcessNode(hatch.id, { x: 0, y: 0 });
  st().setCritterConfig(pid, { tame: true, fed: true, happiness: 8, replenish: 'adult', foodIds: [f0, f1] });
  st().setProcessCount(pid, 6);

  const { graph } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
  const drv = graph.drivers.find((d) => d.id === pid)!;
  check('driver 含 2 条配方', drv.recipes.length === 2, `got ${drv?.recipes.length}`);
  check('fixedCount=6(钉死总台数=Σscale)', drv.fixedCount === 6, `got ${drv?.fixedCount}`);

  st().solve();
  const node = st().nodes.find((n) => n.id === pid)!;
  check('总台数显示=6', (node.data as ProcessNodeData).count === 6, `got ${(node.data as ProcessNodeData).count}`);
  check('煤(Carbon)≈700(与拆分无关→确定)', approx(flowOf('Carbon'), 700), `got ${Math.round(flowOf('Carbon'))}`);

  // 供给驱动：钉死 f0 外部供给=400 → 求解器最优拆分把 f0 吃满 400、f1 补足 1000(总仍 1400)、煤仍 700。
  //  ⚠️2026-06-28 修复:供给「用满」开口的 ext 现在锁进确定性最优面 → f1 补足量**确定**(不再假欠定虚线)。
  //   (此前 bug:沙子钉供给后砂岩算不出、报区间;根因=确定性面漏锁供给奖励。)
  const f0Node = st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === f0)!;
  st().setExternalPort(f0Node.id, { mode: 'pin', value: -400 });
  const { graph: g2 } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
  const r2 = solveIntMinMax(g2);
  const nodeIdOf = (matId: string) => st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === matId)?.id;
  const edge = (matId: string) => r2.edges.find((e) => e.driver === pid && e.material === nodeIdOf(matId));
  const edgeVal = (matId: string) => edge(matId)?.value ?? 0;
  check(`供给驱动:${f0} 最优用满供给≈400`, approx(edgeVal(f0), 400), `got ${Math.round(edgeVal(f0))}`);
  check(`供给驱动:${f1} 补足≈1000`, approx(edgeVal(f1), 1000), `got ${Math.round(edgeVal(f1))}`);
  check('供给驱动:煤≈700', approx(edgeVal('Carbon'), 700), `got ${Math.round(edgeVal('Carbon'))}`);
  check(`供给驱动:f1 补足量**确定**(修复假欠定)`, edge(f1)?.determined === true, `determined=${edge(f1)?.determined}`);
  check('供给驱动:整图无欠定', r2.status === 'determined', `status=${r2.status}`);
  st().solve();
  check('供给驱动:总台数仍=6', (st().nodes.find((n) => n.id === pid)!.data as ProcessNodeData).count === 6);
}

console.log(fails === 0 ? '\n多食物 全部通过 ✅' : `\n❌ ${fails} 项失败`);
process.exit(fails ? 1 : 0);
