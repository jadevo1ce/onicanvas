import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 生长度输出 + 自然掉落 store 集成回归：npx tsx src/solver/growth.check.ts
// 植物切「生长度·喂养」→ 产食物材料 {plantId} 喂吃生长度的小动物；余量经「自然掉落」驱动边转作物(含等待惩罚)。
import { useStore } from '../store';
import { processById, DRIVER_TRANSFORMS } from '../data/processes';

const st = () => useStore.getState();
let fails = 0;
const ok = (n: string, got: number, want: number, eps = 0.05) => { const o = Math.abs(got - want) <= eps; if (!o) fails++; console.log(`${o ? '✅' : '❌'} ${n}: got ${Math.round(got * 1000) / 1000} want ${want}`); };
const flowOf = (m: string) => st().balance.find((b) => b.materialId === m)?.flow ?? 0; // g/s 吞吐
const cnt = (id: string) => { const n = st().nodes.find((x) => x.id === id); return (n?.data as { count?: number })?.count ?? NaN; };
const matNodes = (m: string) => st().nodes.filter((n) => n.data.kind === 'material' && (n.data as { materialId: string }).materialId === m);
const dropDisplay = () => {
  const edge = st().edges.find((candidate) => (
    candidate.data as { driver?: { naturalDrop?: unknown } }
  )?.driver?.naturalDrop);
  const data = edge?.data as { label?: string; driver?: { sub?: string } } | undefined;
  return { label: data?.label ?? '(无)', sub: data?.driver?.sub ?? '(无)' };
};

// 顶针芦苇(生长度,10株) + 树鼠(吃芦苇,1只) + 自然掉落 → 余量 9.6kg/周期 × R(1/6) = 1.6 作物/周期
const plantProc = [...processById.values()].find((p) => p.kind === 'plant' && p.entityId === 'BasicFabricPlant')!;
const pipProc = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Squirrel')!;

const plantId = st().addProcessNode(plantProc.id, { x: 0, y: 0 });
st().setPlantConfig(plantId, { wild: false, mutation: null, output: 'growth' });
st().setProcessCount(plantId, 10);
ok('生长度模式 产食物材料 BasicFabricPlant', matNodes('BasicFabricPlant').length, 1, 0.1);

const pipId = st().addProcessNode(pipProc.id, { x: 0, y: 600 });
st().setCritterConfig(pipId, { tame: true, fed: true, happiness: 4, replenish: 'adult', foodIds: ['BasicFabricPlant'] });
st().setProcessCount(pipId, 1);

const reeds = matNodes('BasicFabricPlant'); // 植物产 / 树鼠吃 各一个 → 合并接通
ok('合并前两个生长度材料节点', reeds.length, 2, 0.1);
st().mergeMaterialNodes(reeds[0].id, reeds[1].id);
// 过载冲突(10株 vs 1只 无出口)后加自然掉落驱动边 → 应能恢复(钉死数不被冲突清空)
st().addDriverEdge(matNodes('BasicFabricPlant')[0].id, DRIVER_TRANSFORMS.find((d) => d.id === 'drop:BasicFabricPlant')!);

ok('植物仍钉死 10 株（冲突未抹掉钉死数）', cnt(plantId), 10, 0.01);
ok('树鼠仍钉死 1 只', cnt(pipId), 1, 0.01);
ok('生长度吞吐 ≈ 16.67 g/s (10kg/周期)', flowOf('BasicFabricPlant'), 100 / 6, 0.1);
ok('树鼠吃芦苇产泥土 ≈ 33.3 g/s (20kg/周期·只)', flowOf('Dirt'), 100 / 3, 0.5);
console.log(`自然掉落边标签: ${dropDisplay().label} · ${dropDisplay().sub} （转化系数 R=1/6；当前系统仍实际掉落约 1.6kg/周期）`);
ok('无数量规模的自然掉落以转化百分比显示', Number((dropDisplay().sub.match(/([\d.]+)%/) ?? [])[1] ?? NaN), 16.67, 0.01);

console.log(`\n${fails === 0 ? '🎉 生长度+自然掉落 端到端通过' : `❌ ${fails} 处失败`}`);
process.exit(fails === 0 ? 0 : 1);
