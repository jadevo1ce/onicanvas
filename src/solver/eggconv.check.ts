import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
// Measure grouped conversion separately from the default handling of other morph eggs.
allowUnusedEggsForUnrelatedSolverCheck();
// 蛋转化(grouped 驱动边)回归:npx tsx src/solver/eggconv.check.ts
// addEggConversion 从蛋拉多条 group 驱动边 → store-bridge 合成「1 蛋 → 肉+蛋壳」单过程。
// 关键:一颗蛋同时出两样、不被各边重复消耗 → 产物比 = 配方产物比(若被拆成两独立过程,该比会被自由拆分破坏)。
import { useStore } from '../store';
import { processById } from '../data/processes';

const st = () => useStore.getState();
let fails = 0;
function check(name: string, cond: boolean, extra = '') {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
}
const flowOf = (matId: string) => st().balance.find((b) => b.materialId === matId)?.flow ?? 0;
const matIdOfNode = (id: string) => {
  const n = st().nodes.find((nn) => nn.id === id);
  return n?.data.kind === 'material' ? (n.data as { materialId: string }).materialId : undefined;
};

const hatch = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Hatch')!;
const cull = processById.get('cull:HatchEgg')!;
const mRatio = cull.outputs.find((o) => o.materialId === 'Meat')!.rate;
const sRatio = cull.outputs.find((o) => o.materialId === 'EggShell')!.rate;

// 精养 6 哈奇 → 蛋净余=输出;接孵化屠宰
const id = st().addProcessNode(hatch.id, { x: 0, y: 0 });
st().setCritterConfig(id, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult', considerMorphs: true });
st().setProcessCount(id, 6);
const meatBefore = flowOf('Meat'); // 老死掉肉(转化前)
const shellBefore = flowOf('EggShell'); // 自补充蛋孵化留下的蛋壳，和余蛋下游转化分账
check('养殖节点已单独产出自补充蛋壳', shellBefore > 0, `shellBefore=${Math.round(shellBefore)}`);
const eggEdge = st().edges.find((e) => e.source === id && matIdOfNode(e.target) === 'HatchEgg')!;
check('蛋为净余输出边', !!eggEdge);
st().addEggConversion(eggEdge.target, 'cull:HatchEgg');

// 两条 group 驱动边:蛋→肉、蛋→蛋壳,都标转化名、都 data.driver.group 相同
const drvEdges = st().edges.filter((e) => e.source === eggEdge.target && (e.data as { driver?: { group?: string } })?.driver?.group);
check('从蛋拉出 2 条 group 驱动边', drvEdges.length === 2, `got ${drvEdges.length}`);
check('两条同 group', new Set(drvEdges.map((e) => (e.data as { driver?: { group?: string } }).driver!.group)).size === 1);
check('两条都标「孵化屠宰」', drvEdges.every((e) => (e.data as { label?: string }).label === '孵化屠宰'),
  `labels=${drvEdges.map((e) => (e.data as { label?: string }).label)}`);
// 第二行=每蛋产量:肉 kcal/个、壳 kg/个
const subOf = (mat: string) => (drvEdges.find((e) => matIdOfNode(e.target) === mat)?.data as { driver?: { sub?: string } })?.driver?.sub;
check('肉边第二行 = kcal/个', subOf('Meat') === '3200 kcal/个', `got "${subOf('Meat')}"`);
check('蛋壳边第二行 = kg/个', /kg\/个$/.test(subOf('EggShell') ?? ''), `got "${subOf('EggShell')}"`);

// The available culling route is optional until the user requires consuming the eggs.
st().setMaterialSurplusPolicy(eggEdge.target, 'all');
const shellAdded = flowOf('EggShell') - shellBefore;
const meatAdded = flowOf('Meat') - meatBefore;
check('余蛋转化新增蛋壳 > 0', shellAdded > 0, `shellAdded=${Math.round(shellAdded)}`);
check('转化肉产出 > 0', meatAdded > 0, `meatAdded=${Math.round(meatAdded)}`);
// 一颗蛋同出两样 ⇒ 蛋壳/肉 = 配方 sRatio/mRatio(独立两过程会破坏此比)
const wantRatio = sRatio / mRatio;
const gotRatio = shellAdded / meatAdded;
check('蛋壳:肉 = 配方比(证明蛋只消耗一次)', Math.abs(gotRatio - wantRatio) / wantRatio < 0.01,
  `got ${gotRatio.toFixed(4)} want ${wantRatio.toFixed(4)}`);

// 重复调用不应再加边
st().addEggConversion(eggEdge.target, 'cull:HatchEgg');
const after = st().edges.filter((e) => e.source === eggEdge.target && (e.data as { driver?: { group?: string } })?.driver?.group).length;
check('重复调用去重(仍 2 条)', after === 2, `got ${after}`);

console.log(fails === 0 ? '\n蛋转化 grouped 驱动边 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
