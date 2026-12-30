// 多灌溉植物回归：npx tsx src/solver/plantirr.check.ts
// 管虫(TubeWorm)可用 污染浓盐水(MurkyBrine)/浓盐水(Brine) 二选一灌溉(同格只能一种液体)
//  → 选两种 = 每液体一条配方,按 irrigationEls 顺序先满足上位液体,剩余株数再溢出到下一种;
//    硫(Sulfur)/塑料(Polypropylene)=共享端口,与液体拆分无关 → 确定。
//  · 模型：plantPorts.meta.multiIrrigation / irrigationPorts / sharedInputs；单灌溉回退。
//  · 桥接：driver 含 N 条配方、fixedCount=总株、配方 priority 来自 irrigationEls 顺序。
//  · 求解：钉死某液供给 → 该液用满、另一液补足(总不变);塑料/硫确定。
import { useStore } from '../store';
import { processById } from '../data/processes';
import { plantPorts, plantIrrigationEls } from '../data/plantModel';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { solveIntMinMax } from '@engine-test/linsolve';
import type { AppNode } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const approx = (a: number, b: number, t = 3) => Math.abs(a - b) <= t;
const reset = () => useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });

const tube = [...processById.values()].find((p) => p.kind === 'plant' && p.entityId === 'TubeWorm');
if (!tube) { console.log('❌ 找不到 管虫(TubeWorm) 过程'); process.exit(1); }

// ── 模型层：多灌溉 meta + 单灌溉回退 ───────────────────────────────────
{
  const m2 = plantPorts('TubeWorm', { wild: false, mutation: null, irrigationEls: ['MurkyBrine', 'Brine'] }).meta;
  check('multiIrrigation=true', m2.multiIrrigation === true);
  check('irrigationPorts=2', m2.irrigationPorts.length === 2, `got ${m2.irrigationPorts.length}`);
  check('sharedInputs 含硫(Sulfur)', m2.sharedInputs.some((p) => p.materialId === 'Sulfur'));
  check('sharedInputs 不含液体', !m2.sharedInputs.some((p) => p.materialId === 'MurkyBrine' || p.materialId === 'Brine'));

  const m1 = plantPorts('TubeWorm', { wild: false, mutation: null }).meta;
  check('缺省 multiIrrigation=false(回退首条)', m1.multiIrrigation === false);
  check('缺省选中液体=[MurkyBrine]', plantIrrigationEls({ wild: false, mutation: null }, 'TubeWorm').join(',') === 'MurkyBrine');
}

// ── 桥接 + 求解：8 株管虫 两液 → 2 配方、总株 8、塑料/硫确定、供给驱动拆分 ─────────
{
  reset();
  const pid = st().addProcessNode(tube.id, { x: 0, y: 0 });
  st().setPlantConfig(pid, { wild: false, mutation: null, irrigationEls: ['MurkyBrine', 'Brine'] });
  st().setProcessCount(pid, 8);

  const { graph } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
  const drv = graph.drivers.find((d) => d.id === pid)!;
  check('driver 含 2 条配方', drv.recipes.length === 2, `got ${drv?.recipes.length}`);
  check('fixedCount=8(钉死总株=Σscale)', drv.fixedCount === 8, `got ${drv?.fixedCount}`);
  check('灌溉顺序 → 配方优先级 9/8',
    drv.recipes.find((r) => r.id.endsWith(':MurkyBrine'))?.priority === 9
    && drv.recipes.find((r) => r.id.endsWith(':Brine'))?.priority === 8);

  st().solve();
  check('总株显示=8', (st().nodes.find((n) => n.id === pid)!.data as ProcessNodeData).count === 8, `got ${(st().nodes.find((n) => n.id === pid)!.data as ProcessNodeData).count}`);

  // 钉死污染浓盐水供给=150 g/s → 用满 150、浓盐水补足 250(总 400=50×8 不变);硫=33.33×8、塑料=41.67×8 与拆分无关。
  const nodeIdOf = (matId: string) => st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === matId)?.id;
  st().setExternalPort(nodeIdOf('MurkyBrine')!, { mode: 'pin', value: -150 });
  const { graph: g2 } = storeToLinear(st().nodes as AppNode[], st().edges, { autoSlackOpenEnds: true });
  const r2 = solveIntMinMax(g2);
  const edgeVal = (matId: string) => r2.edges.find((e) => e.driver === pid && e.material === nodeIdOf(matId))?.value ?? 0;
  check('供给驱动:污染浓盐水 用满≈150', approx(edgeVal('MurkyBrine'), 150), `got ${Math.round(edgeVal('MurkyBrine'))}`);
  check('供给驱动:浓盐水 补足≈250', approx(edgeVal('Brine'), 250), `got ${Math.round(edgeVal('Brine'))}`);
  check('供给驱动:硫≈266.7(=33.33×8,与拆分无关)', approx(edgeVal('Sulfur'), 266.7, 1.5), `got ${Math.round(edgeVal('Sulfur') * 10) / 10}`);
  check('供给驱动:塑料≈333.3(=41.67×8)', approx(edgeVal('Polypropylene'), 333.3, 1.5), `got ${Math.round(edgeVal('Polypropylene') * 10) / 10}`);
}

console.log(fails === 0 ? '\n多灌溉植物 全部通过 ✅' : `\n❌ ${fails} 项失败`);
process.exit(fails ? 1 : 0);
