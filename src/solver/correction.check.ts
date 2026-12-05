import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 修正值回归:npx tsx src/solver/correction.check.ts
// 固定值整数对不齐 → 节点 net = 实际产出 − 钉值;修正(显示) = 钉值 + net = 实际产出。不报错。
import { useStore } from '../store';
import { processById } from '../data/processes';

const st = () => useStore.getState();
let fails = 0;
function ok(name: string, cond: boolean, extra = '') {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
}
const matIdOfNode = (nid: string) => {
  const n = st().nodes.find((x) => x.id === nid);
  return n?.data.kind === 'material' ? (n.data as { materialId: string }).materialId : undefined;
};
const hatch = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Hatch');
if (!hatch) { console.log('❌ 找不到 Hatch'); process.exit(1); }

// 哈奇产蛋·台数交求解·蛋钉固定输出 = 2.5×单只产蛋率 → 理想 2.5 只 → ceil 3 只 → 实际蛋 = 3×率(修正)
const id = st().addProcessNode(hatch.id, { x: 0, y: 0 });
st().setCritterConfig(id, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult' });
const eggEdge = st().edges.find((e) => e.source === id && matIdOfNode(e.target) === 'HatchEgg');
if (!eggEdge) { console.log('❌ 没有 HatchEgg 输出边'); process.exit(1); }
const eggNode = eggEdge.target;
const eggRate = (eggEdge.data as { rate?: number }).rate ?? 0;       // g/s·只
ok('蛋率 > 0', eggRate > 0, `eggRate=${eggRate}`);

const pinVal = 2.5 * eggRate;                                         // g/s,理想 2.5 只
st().setExternalPort(eggNode, { mode: 'pin', value: pinVal });

const node = st().nodes.find((n) => n.id === id);
const count = node?.data.kind === 'process' ? (node.data as { count?: number }).count : undefined;
const eggBal = st().balance.find((b) => b.nodeId === eggNode);
const net = eggBal?.net ?? 0;
const pinActual = pinVal + net;                                      // = MaterialNode 的修正值

console.log({ eggRate, pinVal, count, net: Math.round(net * 1e4) / 1e4, pinActual: Math.round(pinActual * 1e4) / 1e4, expected: 3 * eggRate });
ok('台数取整=3(ceil 2.5)', count === 3, `count=${count}`);
ok('net = 实际−钉 ≈ 0.5×率', Math.abs(net - 0.5 * eggRate) < 1e-6, `net=${net}`);
ok('修正(钉+net) = 实际产出 3×率', Math.abs(pinActual - 3 * eggRate) < 1e-6, `pinActual=${pinActual}`);
ok('修正 ≥ 钉值(可多,ceil)', pinActual >= pinVal - 1e-9);
ok('无冲突', !st().conflict, `conflict=${st().conflict}`);

console.log(fails === 0 ? '\n全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
