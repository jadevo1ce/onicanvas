// 强制相变过程节点回归:npx tsx src/solver/fpt.check.ts
// 强制相变=高/低温方向都把 100% 质量转化为主产物、无副产物(ratio=1)。
import { useStore } from '../store';
import { processById, processesConsuming, processesProducing } from '../data/processes';

const st = () => useStore.getState();
let fails = 0;
function check(name: string, cond: boolean, extra = '') {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
}
const flowOf = (matId: string) => st().balance.find((b) => b.materialId === matId)?.flow ?? 0;

const natural = processById.get('t:Brine>Steam')!;
const forced = processById.get('tf:Brine>Steam')!;
const rate = (proc: typeof natural | undefined, materialId: string, dir: 'in' | 'out') =>
  (dir === 'in' ? proc?.inputs : proc?.outputs)?.find((p) => p.materialId === materialId)?.rate ?? 0;
check('存在自然相变 t:Brine>Steam(+盐0.3)', !!natural && Math.abs(rate(natural, 'Steam', 'out') - 0.7) < 1e-6 && Math.abs(rate(natural, 'Salt', 'out') - 0.3) < 1e-6);
check('存在强制相变 tf:Brine>Steam(ratio=1,无副产)', !!forced && rate(forced, 'Steam', 'out') === 1 && rate(forced, 'Salt', 'out') === 0);
const has = (id: string) => processById.has(id);
check('高温熔化有强制：方铅矿→熔融铅', has('tf:Galena>MoltenLead'));
check('高温熔化有强制：隔热质→熔融钨(练钨)', has('tf:SuperInsulator>MoltenTungsten'));
check('低温凝固有强制相变：乳胶→污染冰(无蔗糖)', has('tf:Latex>DirtyIce'));
check('低温凝固有强制相变：盐水→浓盐水(无冰)', has('tf:SaltWater>Brine'));
check('低温冷凝有强制相变：高硫天然气→液态甲烷(无硫)', has('tf:SourGas>LiquidMethane'));
check('低温凝固有强制相变：花蜜→冰(无蔗糖)', has('tf:SugarWater>Ice'));
for (const [forcedId, secondaryId] of [
  ['tf:Latex>DirtyIce', 'Sucrose'],
  ['tf:SaltWater>Brine', 'Ice'],
  ['tf:SourGas>LiquidMethane', 'Sulfur'],
  ['tf:SugarWater>Ice', 'Sucrose'],
] as const) {
  const proc = processById.get(forcedId);
  check(`${forcedId} 输入1→主产物1且无${secondaryId}`,
    !!proc && proc.inputs[0]?.rate === 1 && proc.outputs.length === 1 && proc.outputs[0]?.rate === 1 && rate(proc, secondaryId, 'out') === 0);
  check(`${forcedId} 明确说明100%主产物且无副产物`,
    (proc?.note ?? '').includes('100% 转化为主产物') && (proc?.note ?? '').includes('无副产物'));
}
check('全部强制变体都有对应自然相变', [...processById.keys()].filter((id) => id.startsWith('tf:')).every((id) => {
  const [from, to] = id.slice(3).split('>');
  return has(`t:${from}>${to}`);
}));
check('显式相变出现在物质去处候选中', processesConsuming('Water').some((p) => p.id === 't:Water>Steam'));
check('显式相变出现在物质来源候选中', processesProducing('Steam').some((p) => p.id === 't:Water>Steam'));

function addTransition(processId: string, materialId: string) {
  const brine = st().addMaterialNode(materialId, { x: 0, y: 0 });
  const proc = st().addBareDriver(brine, processId, 'dest');
  if (!proc) throw new Error(`failed to add ${processId}`);
  st().addRecipeToProcess(proc, processId);
  return brine;
}

// 强制相变:Brine 供给 → 全转 Steam,无 Salt
{
  const brine = addTransition('tf:Brine>Steam', 'Brine');
  st().setExternalPort(brine, { mode: 'pin', value: -1000 });
  st().setExternalPort(st().nodes.find(n => n.data.kind === 'material' && n.data.materialId === 'Steam')!.id, { mode: 'pin', value: 1000 });
  st().solve();
  const steam = flowOf('Steam'), salt = flowOf('Salt');
  check('强制:Steam 输出 ≈ Brine 供给(1:1)', Math.abs(Math.abs(steam) - 1000) < 1, `steam=${steam.toFixed(1)}`);
  check('强制:无 Salt 产出', Math.abs(salt) < 1e-6, `salt=${salt.toFixed(3)}`);
}

// 重置:新建一张图测自然相变(另起 store)
st().resetCanvas();
{
  const brine = addTransition('t:Brine>Steam', 'Brine');
  st().setExternalPort(brine, { mode: 'pin', value: -1000 });
  st().setExternalPort(st().nodes.find(n => n.data.kind === 'material' && n.data.materialId === 'Steam')!.id, { mode: 'pin', value: 700 });
  st().solve();
  const steam = flowOf('Steam'), salt = flowOf('Salt');
  check('自然:Steam ≈ 0.7×供给', Math.abs(Math.abs(steam) - 700) < 2, `steam=${steam.toFixed(1)}`);
  check('自然:Salt ≈ 0.3×供给(有副产)', Math.abs(Math.abs(salt) - 300) < 2, `salt=${salt.toFixed(1)}`);
}

console.log(fails === 0 ? '\n强制相变过程节点 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
