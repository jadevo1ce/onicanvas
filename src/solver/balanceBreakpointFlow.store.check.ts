// 平衡断点剪开回归：从建模开始分开供需，按剩余连接的需求选择整数株数。
// 手工拆口是独立对照；露珠等其他物质的真实盈余仍须保留，不能换算成浓盐冰。
import { isDeepStrictEqual } from 'node:util';
import type { Edge, Node } from '@xyflow/react';
import { solveGraph, useStore } from '../store';
import type { AppNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import fixture from './fixtures/balance-breakpoint-brine-ice.canvas.json';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-5) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const plantId = 'dew-dripper';
const brineId = 'brine-ice';
const splitInputId = 'brine-ice-input';
const dewId = 'dew';
const milkId = 'milk';
const expectedNursery = 8.917948717948716;
// Catalog demand is now explicitly normalized to 10kg/cycle before solving.
const brinePerPlant = 10 * 1000 / 600;
const expectedBrineSupply = 106.66666666666667 + 1.1347517730496457 * expectedNursery;
const kgPerCycle = (flow: number | undefined) => flow == null ? undefined : flow * 0.6;
const plant = () => state().nodes.find((node) => node.id === plantId)?.data as ProcessNodeData;
const scale = (id: string) => state().solveTrace.processes[id]?.actualScale;
const net = (id: string) => state().balance.find((entry) => entry.nodeId === id)?.net;
const snapshot = () => ({
  status: state().solveTrace.status,
  mother: scale('mother'),
  offspring: scale('nursery'),
  plant: scale(plantId),
  press: scale('milk-press'),
  brine: net(brineId),
  egg: net('egg'),
  dew: net(dewId),
  milk: net(milkId),
  incomplete: state().solveIncomplete,
  conflict: state().conflict,
});

type FixtureDocument = {
  nodes: Node<AppNodeData>[];
  edges: Edge[];
};
type FixtureOptions = {
  reversed?: boolean;
  legacyDirection?: boolean;
  legacyPriority?: number;
  fixedPlants?: number;
  milkPressCapacity?: number;
};

const sourceSnapshot = () => ({
  nodes: state().nodes.map((node) => {
    if (node.data.kind === 'material') {
      const data = node.data as MaterialNodeData;
      return { id: node.id, kind: data.kind, materialId: data.materialId, externalPort: data.externalPort, settlement: data.settlement };
    }
    const data = node.data as ProcessNodeData;
    return {
      id: node.id,
      kind: data.kind,
      processId: data.processId,
      pinned: data.pinned === true,
      count: data.pinned ? data.count : undefined,
      mode: data.mode,
    };
  }).sort((left, right) => left.id.localeCompare(right.id)),
  edges: state().edges.map(({ id, source, target }) => ({ id, source, target }))
    .sort((left, right) => left.id.localeCompare(right.id)),
});

const fixtureDocument = (options: FixtureOptions = {}): FixtureDocument => {
  const document = structuredClone(fixture) as unknown as FixtureDocument;
  // Consuming all eggs is an explicit production requirement; the ordinary
  // stock default now permits unprocessed eggs to remain at their own pool.
  for (const node of document.nodes) if (node.id === 'egg' && node.data.kind === 'material') node.data.surplusPolicy = 'all';
  for (const node of document.nodes) {
    if (node.id === brineId && node.data.kind === 'material') {
      node.data = {
        ...node.data,
        externalPort: {
          mode: 'balance',
          ...(options.legacyDirection ? {} : { dir: 'out' as const }),
          ...(options.legacyPriority != null ? { priority: options.legacyPriority } : {}),
        },
      };
    }
    if (node.id === plantId && node.data.kind === 'process' && options.fixedPlants != null) {
      node.data = { ...node.data, count: options.fixedPlants, pinned: true };
    }
    if (node.id === 'milk-press' && node.data.kind === 'process' && options.milkPressCapacity != null) {
      node.data = { ...node.data, count: options.milkPressCapacity, pinned: true, mode: 'cap' };
    }
  }
  if (options.reversed) {
    document.nodes.reverse();
    document.edges.reverse();
  }
  return document;
};

const importFixture = (options: FixtureOptions = {}) => {
  const document = fixtureDocument(options);
  state().resetCanvas();
  state().setAutoSolve(false);
  state().importCanvas(JSON.stringify(document));
  return sourceSnapshot();
};

// 只使用匿名夹具，模拟用户复制浓盐冰节点、将消费边接到新节点。
// 两侧不设置 externalPort，由普通叶子口分别结算；可额外指定用户固定株数。
// 不调用断点求解的内部 API。
const solveManualSplit = (reversed: boolean, fixedPlants?: number) => {
  const document = fixtureDocument({ fixedPlants, reversed });
  const output = document.nodes.find((node) => node.id === brineId)!;
  const outputData = { ...output.data } as MaterialNodeData;
  delete outputData.externalPort;
  output.data = outputData;
  document.nodes.push({
    ...output,
    id: splitInputId,
    data: { ...outputData },
    position: { x: output.position.x + 300, y: output.position.y },
  });
  document.edges = document.edges.map((edge) => edge.source === brineId
    ? { ...edge, source: splitInputId }
    : edge);
  return solveGraph(document.nodes, document.edges);
};

for (const reversed of [false, true]) {
  const order = reversed ? '逆序' : '正序';
  const sourceBefore = importFixture({ reversed });
  check(`${order}用户存档中的 1 株只是旧求解结果，不是固定值`,
    plant().pinned !== true && near(plant().count, 1), plant());
  state().calculateNow();
  check(`${order}只剪浓盐冰后仍按母兽咸乳需求选择 1 株，不钉死用户节点`,
    state().solveTrace.status === 'determined'
      && state().solveIncomplete == null
      && state().conflict == null
      && near(scale(plantId), 1)
      && near(scale('mother'), 1)
      && plant().pinned !== true,
    snapshot());
  check(`${order}拆口后蛋继续推动育幼，不再为压低冰余量而留下蛋`,
    near(scale('nursery'), expectedNursery, 1e-7)
      && near(net('egg'), 0, 1e-7),
    snapshot());
  check(`${order}一株露珠全部加工，牛奶仅按固定需求生产`,
    near(net(dewId), 0)
      && near(net(milkId), 0)
      && near(scale('milk-press'), 1 / 180),
    snapshot());
  check(`${order}浓盐冰结算 70.0717949 供给减 10 消耗，整个闭环不新增外补`,
    state().balance.every((entry) => entry.net >= -1e-5)
      && near(kgPerCycle(net(brineId)), 60.07179487179488, 1e-7)
      && near(net(brineId), expectedBrineSupply - brinePerPlant, 1e-7),
    state().balance);
  check(`${order}剪开求解不持久化拆口节点、消费边或求解器临时固定`,
    isDeepStrictEqual(sourceBefore, sourceSnapshot()),
    { before: sourceBefore, after: sourceSnapshot() });

  const fixedSeven = solveManualSplit(reversed, 7);
  const fixedSevenOutput = fixedSeven.balance.find((entry) => entry.nodeId === brineId)?.net;
  const fixedSevenInput = fixedSeven.balance.find((entry) => entry.nodeId === splitInputId)?.net;
  check(`${order}用户手工固定 7 株再拆口仍分别输出 70.0717949、输入 70 kg/周期`,
    fixedSeven.solveTrace.status === 'determined'
      && near(fixedSeven.solveTrace.processes[plantId]?.actualScale, 7)
      && near(kgPerCycle(fixedSevenOutput), 70.07179487179488, 1e-7)
      && near(kgPerCycle(fixedSevenInput), -70, 1e-7),
    { output: fixedSevenOutput, input: fixedSevenInput, status: fixedSeven.solveTrace.status });
  const manual = solveManualSplit(reversed);
  const manualOutput = manual.balance.find((entry) => entry.nodeId === brineId)?.net;
  const manualInput = manual.balance.find((entry) => entry.nodeId === splitInputId)?.net;
  check(`${order}自动断点与不固定株数的手工拆口具有相同运行规模及物料净额`,
    fixture.nodes.every((node) => {
      if (node.data.kind === 'process') {
        const manualScale = manual.solveTrace.processes[node.id]?.actualScale;
        return manualScale != null && near(scale(node.id), manualScale);
      }
      const expected = node.id === brineId
        ? (manualOutput ?? NaN) + (manualInput ?? NaN)
        : (manual.balance.find((entry) => entry.nodeId === node.id)?.net ?? 0);
      return near(net(node.id) ?? 0, expected);
    }),
    { automatic: snapshot(), manual: { trace: manual.solveTrace.processes, balance: manual.balance } });
  const before = snapshot();
  state().calculateNow();
  check(`${order}再次计算保持 1 株及相同流量，不把回填株数当成硬固定`,
    near(scale(plantId), 1)
      && near(scale('nursery'), before.offspring!)
      && near(net(brineId), before.brine!)
      && near(net('egg'), 0, 1e-7)
      && near(net(dewId), before.dew!)
      && plant().pinned !== true
      && isDeepStrictEqual(sourceBefore, sourceSnapshot()),
    { before, after: snapshot() });
}

importFixture({ legacyDirection: true, legacyPriority: 9 });
state().calculateNow();
const legacyPort = (state().nodes.find((node) => node.id === brineId)?.data as MaterialNodeData).externalPort;
check('旧档省略方向仍按输出处理，不把旧输入优先级 9 误作抢占供给的外排优先级',
  near(scale(plantId), 1)
    && near(scale('nursery'), expectedNursery, 1e-7)
    && near(kgPerCycle(net(brineId)), 60.07179487179488, 1e-7)
    && legacyPort?.mode === 'balance'
    && legacyPort.priority === 9
    && state().balance.every((entry) => entry.net >= -1e-5),
  { ...snapshot(), port: legacyPort });

const fixedOneSource = importFixture({ fixedPlants: 1 });
state().calculateNow();
check('用户固定 1 株保持不变，育幼仍吃完蛋，剩余 60.0717949 kg 冰从断点结算',
  state().solveTrace.status === 'determined'
    && state().conflict == null
    && near(scale(plantId), 1)
    && near(scale('nursery'), expectedNursery, 1e-7)
    && near(net('egg'), 0, 1e-7)
    && near(net(brineId), expectedBrineSupply - brinePerPlant, 1e-7)
    && plant().pinned === true
    && isDeepStrictEqual(fixedOneSource, sourceSnapshot()),
  snapshot());

const fixedEightSource = importFixture({ fixedPlants: 8 });
state().calculateNow();
check('用户硬固定8株且上游也固定时，旧断点按原有资格补入缺额',
  state().solveTrace.status === 'determined'
    && state().conflict == null
    && near(net(brineId), expectedBrineSupply - 8 * brinePerPlant, 1e-7)
    && plant().pinned === true
    && isDeepStrictEqual(fixedEightSource, sourceSnapshot()),
  snapshot());
// With a supply-utilization goal, authorize the other coproduct outlets explicitly.
state().setMaterialSettlement('meat', 'breakpoint');
state().setMaterialSettlement('dew', 'breakpoint');
state().setExternalPort(brineId, { mode: 'pin', value: -100 });
state().calculateNow();
check('显式设置供给上限后按需补入差额，固定株数和全部处理蛋的条件仍保留',
  state().conflict == null && near(scale(plantId), 8)
    && near(scale('nursery'), expectedNursery, 1e-7)
    && near(net('egg'), 0, 1e-7)
    && near(state().balance.find((entry) => entry.nodeId === brineId)?.externalInput,
      8 * brinePerPlant - expectedBrineSupply, 1e-7),
  snapshot());

// 断点只拆指定物质，不能绕过其他物质的硬容量。压榨机最多产 2.5 kg/周期牛奶，
// 母兽固定需求 5 kg/周期；即使浓盐冰允许兜底，也不能凭空补出闭合的牛奶。
const impossibleSource = importFixture({ fixedPlants: 1, milkPressCapacity: 1 / 360 });
state().calculateNow();
check('其他物料存在真实硬冲突时，拆口不能绕过压榨机容量或发布伪造收支',
  state().solveTrace.status === 'conflict'
    && state().conflict != null
    && state().solveIncomplete == null
    && state().balance.length === 0
    && isDeepStrictEqual(impossibleSource, sourceSnapshot()),
  snapshot());

importFixture();
state().calculateNow({ maxIntegerSearchNodes: 0 });
check('新的整数搜索耗尽预算时保持待求，不发布存档 1 株或未认证整数候选',
  state().solveIncomplete?.reason === 'integer-node-budget'
    && state().balance.length === 0
    && Object.keys(state().solveTrace.processes).length === 0
    && Object.keys(state().solveTrace.edges).length === 0
    && plant().count == null
    && plant().pinned !== true,
  snapshot());

state().calculateNow();
check('解除预算限制后仍从源图重新选定 1 株并完成拆口结算',
  near(scale(plantId), 1)
    && near(scale('nursery'), expectedNursery, 1e-7)
    && near(kgPerCycle(net(brineId)), 60.07179487179488, 1e-7)
    && plant().pinned !== true,
  snapshot());
state().calculateNow({ maxIntegerSearchNodes: 0 });
check('再次耗尽预算会清除上次的 1 株及拆口收支，不复用已完成的临时结果',
  state().solveIncomplete?.reason === 'integer-node-budget'
    && state().balance.length === 0
    && Object.keys(state().solveTrace.processes).length === 0
    && Object.keys(state().solveTrace.edges).length === 0
    && plant().count == null
    && plant().pinned !== true,
  snapshot());

console.log(failures === 0
  ? '\n平衡断点剪开结算回归全部通过 ✅'
  : `\n平衡断点剪开结算回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
