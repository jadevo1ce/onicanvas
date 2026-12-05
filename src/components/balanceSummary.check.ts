// BalanceBar 只能汇总求解器已发布的实际账本，不能把失败/待求分量的 pin 当成结果。
import { readFileSync } from 'node:fs';
import { useStore, type AppNode, type BalanceEntry, type PoolBalanceEntry } from '../store';
import { canvasMaterialFlowSummary } from './balanceSummary';

let failures = 0;
const near = (actual: number | undefined, expected: number, tolerance = 1e-8) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `\n   ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const summaryByMaterial = (nodes: readonly AppNode[], balance: readonly BalanceEntry[]) => new Map(
  canvasMaterialFlowSummary(nodes, balance).map((entry) => [entry.materialId, entry.net] as const),
);

const state = () => useStore.getState();
state().resetCanvas();
state().importCanvas(readFileSync(
  new URL('../solver/fixtures/multi-component-isolated-conflict.canvas.json', import.meta.url),
  'utf8',
));
const isolatedSummary = summaryByMaterial(state().nodes, state().balance);
check('独立坏分量的裸 pin 不再污染健康分量顶部汇总',
  near(isolatedSummary.get('Water'), -1126.126126126126)
    && near(isolatedSummary.get('Oxygen'), 1000)
    && near(isolatedSummary.get('Hydrogen'), 126.12612612612614),
  Object.fromEntries(isolatedSummary));
check('回归图仍保留坏分量 pin 配置，但求解器没有为它们发布实际账本',
  ['bad-water', 'bad-oxygen'].every((nodeId) => (
    state().nodes.some((node) => node.id === nodeId
      && node.data.kind === 'material'
      && node.data.externalPort?.mode === 'pin')
    && !state().balance.some((entry) => entry.nodeId === nodeId)
  )),
  state().balance);

const pinnedMaterial = (id: string, value: number): AppNode => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: 'Water', externalPort: { mode: 'pin', value } },
});
const pinNode = pinnedMaterial('pin-water', -200);
check('待求或失败时 balance 缺失，固定目标不会伪装成实际输入',
  canvasMaterialFlowSummary([pinNode], []).length === 0,
  canvasMaterialFlowSummary([pinNode], []));

const zeroCorrection: BalanceEntry = {
  nodeId: pinNode.id,
  materialId: 'Water',
  net: 0,
  flow: 200,
  hasProducer: false,
};
check('健康 pin 即使净差恰好为零，仍完整显示实际固定值',
  near(summaryByMaterial([pinNode], [zeroCorrection]).get('Water'), -200),
  canvasMaterialFlowSummary([pinNode], [zeroCorrection]));

const integerCorrection: BalanceEntry = { ...zeroCorrection, net: 60, flow: 200 };
check('整数取整后的 pin 修正语义保持为固定值加求解净差',
  near(summaryByMaterial([pinNode], [integerCorrection]).get('Water'), -140),
  canvasMaterialFlowSummary([pinNode], [integerCorrection]));

const policyNode: AppNode = { ...pinNode, data: { ...pinNode.data, surplusPolicy: 'hold' } } as AppNode;
check('新策略供给上限200、实际取用80时，顶部只汇总80',
  near(summaryByMaterial([policyNode], [{ ...zeroCorrection, externalInput: 80, externalOutput: 0, surplus: 0 }]).get('Water'), -80));
check('新策略未认证账本不能退回上限加净差的旧算法',
  canvasMaterialFlowSummary([policyNode], [integerCorrection]).length === 0);
check('新策略同池内部产出20时不混入未取用的200上限',
  near(summaryByMaterial([policyNode], [{ ...zeroCorrection, net: 20, externalInput: 0, externalOutput: 20, surplus: 20 }]).get('Water'), 20));

const automaticPool: PoolBalanceEntry = {
  poolNodeId: 'channel:blue', materialId: 'Water',
  deposited: 0, withdrawn: 100, net: -100, determined: true,
  autoInput: { value: 100, determined: true },
};
const totalInput = (pools: PoolBalanceEntry[]) => canvasMaterialFlowSummary([], [], pools)
  .find((entry) => entry.materialId === 'Water')?.net;
check('自动池输入只加认证外部量，不再累加池净额', near(totalInput([automaticPool]), -100));
check('同一池在系统视图重复出现时只统计一次', near(totalInput([automaticPool, automaticPool]), -100));
check('不同通道各自真实输入仍需相加',
  near(totalInput([automaticPool, { ...automaticPool, poolNodeId: 'channel:red' }]), -200));
check('取出路线欠定不抹掉已经认证的总输入',
  near(totalInput([{ ...automaticPool, deposited: 0, withdrawn: 0, net: 0, determined: false }]), -100));
check('自动输入本身未认证时不会把旧值当成结果',
  canvasMaterialFlowSummary([], [], [{ ...automaticPool, autoInput: { value: 100, determined: false } }]).length === 0);
const { autoInput: _automaticSource, ...closedPool } = automaticPool;
check('没有自动输入来源的池不因净额或转运流量产生额外外部账本',
  canvasMaterialFlowSummary([], [], [closedPool]).length === 0);
check('负值或非有限自动输入不会伪装成图外输出',
  [-1, NaN, Infinity].every((value) => canvasMaterialFlowSummary([], [], [
    { ...automaticPool, autoInput: { value, determined: true } },
  ]).length === 0));

console.log(failures === 0
  ? '\n顶部输入输出已求账本回归全部通过 ✅'
  : `\n顶部输入输出已求账本回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
