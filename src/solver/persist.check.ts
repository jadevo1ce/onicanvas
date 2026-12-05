import { CANVAS_PERSIST_KEY } from '../persistence/canvasStorageKey';
// 本地持久化(zustand persist 方案 A)回归:npx tsx src/solver/persist.check.ts
// 无 DOM 环境 → 先垫一个 Map 版 localStorage,再动态 import store(确保 store 初始化时 shim 已就位)。
// 验证:① 只存源数据(nodes/edges/tool),不存派生态(balance/conflict)/静态(library),清掉 selected/dragging;
//      ② id 计数器恢复后顶高防撞;③ 「刷新」往返:rehydrate 后 nodes/edges 回来 + 重 solve 出同样 balance。

const store = new Map<string, string>();
let rejectWrites = false;
const shim = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => {
    if (rejectWrites) throw new Error('simulated quota failure');
    store.set(k, v);
  },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
// zustand persist 默认 storage = createJSONStorage(() => window.localStorage) → 需垫 window.localStorage。
(globalThis as { window?: unknown }).window = { localStorage: shim };
(globalThis as { localStorage?: unknown }).localStorage = shim;

const { useStore, bumpIdCounterFrom, consumePersistenceHydrationError } = await import('../store');
import type { AppNode } from '../store';
import type { FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { compileSystemGraph, systemSourceFromView } from '../systems/systemGraph';
const { processById } = await import('../data/processes');
const {
  CANVAS_PERSIST_LEGACY_FOLD_VERSION,
  CANVAS_PERSIST_LEGACY_SOURCE_VERSION,
  CANVAS_PERSIST_SHARED_VERSION,
  CANVAS_PERSIST_VERSION,
} = await import('../persistence/canvasDocument');

const st = () => useStore.getState();
let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };

await useStore.persist.rehydrate();
check('首次使用没有缓存时正常启动，不误报恢复失败', consumePersistenceHydrationError() == null && useStore.persist.hasHydrated());

// ① id 计数器顶高:存档里有 mat_500 → 新建节点 id 必须越过它(共用一个全局计数器)。
bumpIdCounterFrom([{ id: 'mat_500' }] as never, []);
const freshId = st().addMaterialNode('Water', { x: 0, y: 0 });
check('id 计数器顶过存档最大值', Number(/_(\d+)$/.exec(freshId)?.[1]) > 500, `新 id=${freshId}`);

// 搭一张真图:精养哈奇 + 孵化屠宰(含驱动边/配置/求解派生态)。
useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });
const hatch = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Hatch')!;
const pid = st().addProcessNode(hatch.id, { x: 0, y: 0 });
st().setCritterConfig(pid, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult' });
st().setProcessCount(pid, 6);
const matIdOfNode = (id: string) => { const n = st().nodes.find((x) => x.id === id); return n?.data.kind === 'material' ? (n.data as { materialId: string }).materialId : undefined; };
const eggEdge = st().edges.find((e) => e.source === pid && matIdOfNode(e.target) === 'HatchEgg')!;
st().addEggConversion(eggEdge.target, 'cull:HatchEgg');
const flowOf = (m: string) => st().balance.find((b) => b.materialId === m)?.flow ?? 0;
const B1 = { dirt: flowOf('Dirt'), coal: flowOf('Carbon'), shell: flowOf('EggShell'), meat: flowOf('Meat') };
const nodeCount = st().nodes.length, edgeCount = st().edges.length;

// ② 持久化内容:localStorage 里只有源数据。
const raw = JSON.parse((globalThis as { localStorage: { getItem(k: string): string } }).localStorage.getItem(CANVAS_PERSIST_KEY)!);
const persisted = raw.state;
check('存档含 nodes/edges,不含 tool(瞬时模式)', !!persisted.nodes && !!persisted.edges && persisted.tool === undefined);
check('存档不含派生态 balance/conflict', persisted.balance === undefined && persisted.conflict === undefined);
check('存档不含静态 library', persisted.library === undefined);
check(`存档版本号 = ${CANVAS_PERSIST_VERSION}`, raw.version === CANVAS_PERSIST_VERSION);
check('存档含个人系统库字段', Array.isArray(persisted.userSystemTemplates));
check('节点 selected/dragging 已清', persisted.nodes.every((n: { selected?: boolean; dragging?: boolean }) => !n.selected && !n.dragging));
const persistedJSON = (globalThis as { localStorage: { getItem(k: string): string } }).localStorage.getItem(CANVAS_PERSIST_KEY)!;

// ③ 模拟刷新:清内存态(会把空档写回)→ 把好存档塞回 localStorage → rehydrate(读档 + 重 solve)。
useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });
check('清空后内存无节点', st().nodes.length === 0);
store.set(CANVAS_PERSIST_KEY, persistedJSON);
await useStore.persist.rehydrate();

check('刷新后 nodes 数恢复', st().nodes.length === nodeCount, `got ${st().nodes.length} want ${nodeCount}`);
check('刷新后 edges 数恢复', st().edges.length === edgeCount, `got ${st().edges.length} want ${edgeCount}`);
check('刷新后 library 仍在(从默认初始化)', Array.isArray(st().library) || typeof st().library === 'object');
const B2 = { dirt: flowOf('Dirt'), coal: flowOf('Carbon'), shell: flowOf('EggShell'), meat: flowOf('Meat') };
check('刷新后 balance 重算一致(吃土)', Math.abs(B2.dirt - B1.dirt) < 1 && B1.dirt > 0, `B1=${Math.round(B1.dirt)} B2=${Math.round(B2.dirt)}`);
check('刷新后 balance 重算一致(蛋壳)', Math.abs(B2.shell - B1.shell) < 1 && B1.shell > 0, `B1=${B1.shell.toFixed(2)} B2=${B2.shell.toFixed(2)}`);
check('刷新后 balance 重算一致(肉)', Math.abs(B2.meat - B1.meat) < 1 && B1.meat > 0, `B1=${Math.round(B1.meat)} B2=${Math.round(B2.meat)}`);
const procRestored = st().nodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === hatch.id);
check('刷新后小动物配置随节点恢复', !!procRestored && !!(procRestored.data as ProcessNodeData).critter?.tame);

// ③b v10 共享缓存已经存储系统源图，按其真实入口迁移，立即重写为当前 envelope。
const previousPersistedJSON = JSON.stringify({
  ...JSON.parse(persistedJSON),
  version: CANVAS_PERSIST_SHARED_VERSION,
});
useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });
store.set(CANVAS_PERSIST_KEY, previousPersistedJSON);
await useStore.persist.rehydrate();
const migratedEnvelope = JSON.parse(store.get(CANVAS_PERSIST_KEY) ?? 'null') as { version?: unknown } | null;
const B3 = { dirt: flowOf('Dirt'), coal: flowOf('Carbon'), shell: flowOf('EggShell'), meat: flowOf('Meat') };
check('上一版 v10 共享源图缓存可恢复完整节点和边',
  st().nodes.length === nodeCount && st().edges.length === edgeCount,
  `nodes=${st().nodes.length}/${nodeCount} edges=${st().edges.length}/${edgeCount}`);
check('v10 缓存迁移后普通图重解结果与当前基线一致',
  Math.abs(B3.dirt - B1.dirt) < 1
  && Math.abs(B3.shell - B1.shell) < 1
  && Math.abs(B3.meat - B1.meat) < 1);
check('v10 缓存恢复后立即重写为当前 envelope',
  migratedEnvelope?.version === CANVAS_PERSIST_VERSION,
  `version=${migratedEnvelope?.version}`);

// ④ 当前源图缺少可由动物模型恢复的边：动物已扣自补充蛋、下游也已有蛋壳节点。
// 导入时应复用现有蛋壳节点补边；再次导入必须幂等。
{
  const legacy = JSON.parse(st().exportCanvas()) as {
    nodes: { id: string; data: { kind: string; materialId?: string; processId?: string } }[];
    edges: { id: string; source: string; target: string }[];
  };
  const legacyProc = legacy.nodes.find((node) => node.data.kind === 'process' && node.data.processId === hatch.id);
  const legacyShell = legacy.nodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'EggShell');
  if (!legacyProc || !legacyShell) throw new Error('缺少旧画布迁移夹具');
  legacy.edges = legacy.edges.filter((edge) => !(edge.source === legacyProc.id && edge.target === legacyShell.id));
  st().importCanvas(JSON.stringify(legacy));
  const migratedProc = st().nodes.find((node) => node.id === legacyProc.id);
  const migratedShellNodes = st().nodes.filter((node) => node.data.kind === 'material' && (node.data as { materialId?: string }).materialId === 'EggShell');
  const migratedShellEdges = st().edges.filter((edge) => (
    edge.source === migratedProc?.id
    && migratedShellNodes.some((node) => node.id === edge.target)
  ));
  check('旧动物节点自动补回自补充蛋壳边', migratedShellEdges.length === 1);
  check('迁移复用系统内已有蛋壳节点', migratedShellNodes.length === 1 && migratedShellEdges[0]?.target === legacyShell.id);
  const migratedNodeCount = st().nodes.length;
  const migratedEdgeCount = st().edges.length;
  st().importCanvas(st().exportCanvas());
  const shellIdsAfterSecondImport = new Set(st().nodes
    .filter((node) => node.data.kind === 'material' && (node.data as { materialId?: string }).materialId === 'EggShell')
    .map((node) => node.id));
  const shellEdgesAfterSecondImport = st().edges.filter((edge) => edge.source === legacyProc.id && shellIdsAfterSecondImport.has(edge.target));
  check('自补充蛋壳迁移重复执行不增节点/边',
    st().nodes.length === migratedNodeCount && st().edges.length === migratedEdgeCount && shellEdgesAfterSecondImport.length === 1);
}

// 两种旧缓存有不同结构：v8 为折叠视图，v9 为系统源图；都需要显式提示运输语义迁移。
for (const version of [CANVAS_PERSIST_LEGACY_FOLD_VERSION, CANVAS_PERSIST_LEGACY_SOURCE_VERSION]) {
  const transportView: { nodes: AppNode[]; edges: [] } = {
    nodes: [
      { id: 'transport_deposit', type: 'material', position: { x: 0, y: 0 }, data: {
        kind: 'material', materialId: 'Water',
        externalPort: { mode: 'pool', role: 'deposit', pool: '  #27A0A6  ', priority: 9 },
        temperature: { mode: 'fixed', valueC: 37 },
      } },
      { id: 'transport_breakpoint', type: 'material', position: { x: 300, y: 0 }, data: {
        kind: 'material', materialId: 'Oxygen', transport: { channel: '#27a0a6' },
        externalPort: { mode: 'balance', dir: 'out' },
      } },
      { id: 'transport_system', type: 'foldnode', position: { x: 600, y: 0 }, data: {
        kind: 'group', name: '运输存档测试', subgraph: {
          nodes: [
            { id: 'transport_withdraw', type: 'material', position: { x: 0, y: 0 }, data: {
              kind: 'material', materialId: 'Water',
              externalPort: { mode: 'pool', role: 'withdraw', pool: '#27a0a6', priority: 1 },
            } },
            { id: 'transport_breakpoint_view', type: 'material', position: { x: 300, y: 0 }, data: {
              kind: 'material', materialId: 'Oxygen', transport: { channel: '#27a0a6' },
              externalPort: { mode: 'balance', dir: 'out' },
            } },
          ], edges: [], boundaryNodeIds: [],
        },
      } },
    ], edges: [],
  };
  const legacyFold = version === CANVAS_PERSIST_LEGACY_FOLD_VERSION;
  const graph = legacyFold ? transportView : systemSourceFromView(transportView.nodes, transportView.edges);
  st().setNotice(null);
  store.set(CANVAS_PERSIST_KEY, JSON.stringify({ version, state: {
    ...graph, autoSolve: false,
    userSystemTemplates: [{
      schemaVersion: legacyFold ? 1 : 2,
      id: 'transport-template', name: '运输系统', iconUrl: '/oni-icons/ui/tool/box.png',
      createdAt: 1, groupId: 'transport_system', publicPorts: [], graph,
    }],
  } }));
  await useStore.persist.rehydrate();
  const migrationError = consumePersistenceHydrationError();
  const materialData = (id: string): MaterialNodeData | undefined => {
    const node = compileSystemGraph(st().sourceGraph).nodes.find((candidate) => candidate.id === id);
    return node?.data.kind === 'material' ? node.data : undefined;
  };
  check(`v${version} ${legacyFold ? '旧折叠' : '系统源图'}运输缓存恢复成功`, migrationError == null,
    migrationError == null ? '' : String(migrationError));
  check(`v${version} 主图与系统内部旧运输点均保留频道、原方向和优先级`,
    ['transport_deposit', 'transport_withdraw'].every((id) => (
      materialData(id)?.transport?.channel === '#27a0a6' && materialData(id)?.externalPort === undefined
      && materialData(id)?.transport?.role === (id === 'transport_deposit' ? 'deposit' : 'withdraw')
      && materialData(id)?.transport?.priority === (id === 'transport_deposit' ? 9 : 1)
    )));
  check(`v${version} 迁移不丢显式温度，也不把不同物质合成一个源实体`,
    materialData('transport_deposit')?.temperature?.mode === 'fixed'
    && materialData('transport_deposit')?.temperature?.valueC === 37
    && compileSystemGraph(st().sourceGraph).nodes.filter((node) => node.data.kind === 'material').length === 4);
  check(`v${version} 运输标记和已有平衡断点可同时恢复`,
    ['transport_breakpoint', 'transport_breakpoint_view'].every((id) => (
      materialData(id)?.transport?.channel === '#27a0a6' && materialData(id)?.externalPort?.mode === 'balance'
    )));
  check(`v${version} 本地恢复明确提示运输迁移或待配置方向`,
    typeof st().notice === 'string' && st().notice!.includes('方向'), st().notice ?? '');
  check(`v${version} 个人系统快照也迁移旧运输字段`,
    st().userSystemTemplates.length === 1
    && JSON.stringify(st().userSystemTemplates[0].graph).includes('"role":"withdraw"')
    && JSON.stringify(st().userSystemTemplates[0].graph).includes('"priority":1')
    && !JSON.stringify(st().userSystemTemplates[0].graph).includes('"mode":"pool"'));
  const migratedJSON = store.get(CANVAS_PERSIST_KEY)!;
  const migrated = JSON.parse(migratedJSON) as {
    version: number; state: { transportMigration?: unknown; notice?: unknown; userSystemTemplates?: { schemaVersion?: number }[] };
  };
  check(`v${version} 缓存与模板重写为当前版本且迁移提示不入档`,
    migrated.version === CANVAS_PERSIST_VERSION
    && migrated.state.transportMigration === undefined && migrated.state.notice === undefined
    && migrated.state.userSystemTemplates?.[0]?.schemaVersion === 7
    && !migratedJSON.includes('"mode":"pool"'));
  st().setNotice(null);
  store.set(CANVAS_PERSIST_KEY, migratedJSON);
  await useStore.persist.rehydrate();
  check(`v${version} 迁移后的当前缓存往返保留原方向、频道、断点与待配置状态`,
    consumePersistenceHydrationError() == null && st().notice == null
    && materialData('transport_withdraw')?.transport?.channel === '#27a0a6'
    && materialData('transport_withdraw')?.transport?.role === 'withdraw'
    && materialData('transport_withdraw')?.transport?.priority === 1
    && materialData('transport_breakpoint')?.externalPort?.mode === 'balance'
    && materialData('transport_breakpoint')?.transport?.role === undefined);
  const template = st().userSystemTemplates[0];
  const templateMaterials = template ? compileSystemGraph(systemSourceFromView(template.graph.nodes, template.graph.edges)).nodes : [];
  const templateWithdraw = templateMaterials.find((node) => node.id === 'transport_withdraw');
  const templateBreakpoint = templateMaterials.find((node) => node.id === 'transport_breakpoint_view');
  check(`v${version} 新schema4个人模板真实刷新后保留role/priority与本地BP`,
    templateWithdraw?.data.kind === 'material' && templateWithdraw.data.transport?.role === 'withdraw'
    && templateWithdraw.data.transport.priority === 1 && templateWithdraw.data.externalPort === undefined
    && templateBreakpoint?.data.kind === 'material' && templateBreakpoint.data.externalPort?.mode === 'balance'
    && templateBreakpoint.data.transport?.role === undefined);
}

// v10 共享快照：真实动物链可证明土为取出、煤为送入；蛋双向和孤立煤仍须用户选择。
{
  const sharedState = JSON.parse(persistedJSON).state as { nodes: AppNode[]; edges: import('@xyflow/react').Edge[] };
  const sharedIds = new Map<string, string>();
  sharedState.nodes = sharedState.nodes.map((node): AppNode => {
    if (node.data.kind !== 'material' || !['Dirt', 'Carbon', 'HatchEgg'].includes(node.data.materialId)) return node;
    sharedIds.set(node.data.materialId, node.id);
    return { ...node, data: {
      ...node.data, transport: { channel: '#27a0a6' },
      ...(node.data.materialId === 'Carbon' ? { externalPort: { mode: 'pin', value: 1 }, temperature: { mode: 'fixed', valueC: 21 } } : {}),
    } };
  });
  if (sharedIds.size !== 3) throw new Error('共享缓存迁移测试缺少真实动物生产/消费链');
  sharedState.nodes.push({ id: 'shared_isolated_coal', type: 'material', position: { x: 1000, y: 0 }, data: {
    kind: 'material', materialId: 'Carbon', transport: { channel: '#27a0a6' },
    externalPort: { mode: 'pin', value: 2 }, temperature: { mode: 'fixed', valueC: 22 },
  } });
  st().setNotice(null);
  store.set(CANVAS_PERSIST_KEY, JSON.stringify({ version: CANVAS_PERSIST_SHARED_VERSION, state: { ...sharedState, autoSolve: false } }));
  await useStore.persist.rehydrate();
  const dataOf = (id: string) => {
    const node = compileSystemGraph(st().sourceGraph).nodes.find((candidate) => candidate.id === id);
    return node?.data.kind === 'material' ? node.data : undefined;
  };
  check('v10共享动物链缓存完整迁移并提示未确定方向', consumePersistenceHydrationError() == null
    && typeof st().notice === 'string' && st().notice!.includes('方向'));
  check('v10按真实生产消费推断煤送入/土取出，不改变物料身份',
    dataOf(sharedIds.get('Carbon')!)?.transport?.role === 'deposit'
    && dataOf(sharedIds.get('Dirt')!)?.transport?.role === 'withdraw');
  check('v10蛋同时生产消费以及孤立煤保持待配置，不伪造双向运输',
    dataOf(sharedIds.get('HatchEgg')!)?.transport?.role === undefined
    && dataOf(sharedIds.get('HatchEgg')!)?.transport?.channel === '#27a0a6'
    && dataOf('shared_isolated_coal')?.transport?.role === undefined
    && dataOf('shared_isolated_coal')?.transport?.channel === '#27a0a6');
  const restoredEdges = new Set(compileSystemGraph(st().sourceGraph).edges.map((edge) => edge.id));
  check('v10迁移保留真实节点与连线，不为恢复方向删边',
    compileSystemGraph(st().sourceGraph).nodes.length === sharedState.nodes.length
    && sharedState.edges.every((edge) => restoredEdges.has(edge.id)));
  check('v10同材共享旧记录的不同显式边界/温度逐节点保留，不猜原广播来源',
    dataOf(sharedIds.get('Carbon')!)?.externalPort?.mode === 'pin'
    && (dataOf(sharedIds.get('Carbon')!)?.externalPort as { value?: number })?.value === 1
    && dataOf(sharedIds.get('Carbon')!)?.temperature?.valueC === 21
    && dataOf('shared_isolated_coal')?.externalPort?.mode === 'pin'
    && (dataOf('shared_isolated_coal')?.externalPort as { value?: number })?.value === 2
    && dataOf('shared_isolated_coal')?.temperature?.valueC === 22);
  const currentSharedJSON = store.get(CANVAS_PERSIST_KEY)!;
  const currentSharedEnvelope = JSON.parse(currentSharedJSON);
  check('v10迁移写成当前版本，待配置状态入档但临时迁移metadata不入档',
    currentSharedEnvelope.version === CANVAS_PERSIST_VERSION
    && currentSharedEnvelope.state.transportMigration === undefined && currentSharedEnvelope.state.notice === undefined);
  st().setNotice(null);
  store.set(CANVAS_PERSIST_KEY, currentSharedJSON);
  await useStore.persist.rehydrate();
  check('当前版本刷新保留迁移的明确角色和未定角色，不重新自动猜测', consumePersistenceHydrationError() == null
    && dataOf(sharedIds.get('Carbon')!)?.transport?.role === 'deposit'
    && dataOf(sharedIds.get('Dirt')!)?.transport?.role === 'withdraw'
    && dataOf(sharedIds.get('HatchEgg')!)?.transport?.role === undefined
    && dataOf('shared_isolated_coal')?.transport?.role === undefined);
}

// 不同节点的本地边界与温度不再因为频道相同而广播、去重或被拒绝。
store.set(CANVAS_PERSIST_KEY, JSON.stringify({ version: CANVAS_PERSIST_VERSION, state: {
  nodes: [1, 2].map((value) => ({
    id: `local_transport_${value}`, type: 'material', position: { x: value * 100, y: 0 },
    data: { kind: 'material', materialId: 'Water', transport: { channel: '#27a0a6', role: value === 1 ? 'deposit' : 'withdraw', priority: value },
      externalPort: { mode: 'pin', value }, temperature: { mode: 'fixed', valueC: 20 + value } },
  })), edges: [], autoSolve: false,
} }));
await useStore.persist.rehydrate();
check('同频道不同本地固定值和温度可以恢复', consumePersistenceHydrationError() == null);
check('当前缓存保持每个本地边界/温度/角色/优先级原值', [1, 2].every((value) => {
  const node = st().nodes.find((candidate) => candidate.id === `local_transport_${value}`);
  return node?.data.kind === 'material' && node.data.externalPort?.mode === 'pin' && node.data.externalPort.value === value
    && node.data.temperature?.valueC === 20 + value && node.data.transport?.priority === value
    && node.data.transport.role === (value === 1 ? 'deposit' : 'withdraw');
}));

// ⑤ 当前版本的浅层坏缓存自愈：未知过程与其连线应被丢弃，不应带进 React Flow 渲染。
const badPersistedJSON = JSON.stringify({
  state: {
    nodes: [
      { id: 'good_water', type: 'whatever', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } },
      { id: 'bad_material', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material' } },
      { id: 'bad_process', type: 'process', position: { x: 0, y: 0 }, data: { kind: 'process', processId: 'missing-process' } },
      { id: 'old_pool', type: 'pool', position: { x: 0, y: 0 }, data: { kind: 'pool' } },
    ],
    edges: [
      { id: 'bad_edge', source: 'good_water', target: 'bad_process', data: { rate: 1 } },
    ],
  },
  version: CANVAS_PERSIST_VERSION,
});
store.set(CANVAS_PERSIST_KEY, badPersistedJSON);
await useStore.persist.rehydrate();
check('坏缓存恢复后只保留可渲染节点', st().nodes.length === 1 && st().nodes[0].id === 'good_water' && st().nodes[0].type === 'material', `nodes=${st().nodes.map((n) => `${n.id}:${n.type}`).join(',')}`);
check('坏缓存恢复后移除断边', st().edges.length === 0, `edges=${st().edges.map((e) => e.id).join(',')}`);

// ⑤a 只有普通节点身份损坏可自愈；系统边界结构错误必须在任何裁剪前拒绝。
store.set(CANVAS_PERSIST_KEY, JSON.stringify({
  state: {
    nodes: [
      { id: 'fold_boundary', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } },
      { id: 'not_boundary', type: 'material', position: { x: 100, y: 0 }, data: { kind: 'material', materialId: 'Oxygen' } },
      {
        id: 'bad_fold',
        type: 'foldnode',
        position: { x: 50, y: 0 },
        data: {
          kind: 'group',
          name: '损坏折叠',
          subgraph: {
            nodes: [{ id: 'fold_boundary', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } }],
            edges: [],
            boundaryNodeIds: ['fold_boundary'],
          },
        },
      },
    ],
    edges: [{ id: 'bad_fold_edge', source: 'bad_fold', target: 'not_boundary', data: { fold: true } }],
  },
  version: CANVAS_PERSIST_VERSION,
}));
await useStore.persist.rehydrate();
check('折叠结构损坏的缓存不会被裁剪后静默接受', !!consumePersistenceHydrationError());
check('折叠结构损坏不会覆盖上一份可渲染状态',
  st().nodes.length === 1 && st().nodes[0].id === 'good_water' && st().edges.length === 0);

store.set(CANVAS_PERSIST_KEY, JSON.stringify({ state: {}, version: CANVAS_PERSIST_VERSION }));
await useStore.persist.rehydrate();
check('缺失 nodes/edges 的缓存不会伪装成合法空画布', !!consumePersistenceHydrationError());
check('缺失字段的缓存不会清空当前可渲染状态',
  st().nodes.length === 1 && st().nodes[0].id === 'good_water' && st().edges.length === 0);

store.set(CANVAS_PERSIST_KEY, JSON.stringify({
  state: { nodes: null, edges: null },
  version: CANVAS_PERSIST_VERSION,
}));
await useStore.persist.rehydrate();
check('null 节点容器不会经默认值绕过缓存校验', !!consumePersistenceHydrationError());
check('null 节点容器不会清空当前可渲染状态',
  st().nodes.length === 1 && st().nodes[0].id === 'good_water' && st().edges.length === 0);

// ⑤b v8 旧折叠缓存中的接口占位直接清理，按明确旧格式迁移，不猜测未兑现配置。
const legacyInterfaceGroup = {
  id: 'legacy_group',
  type: 'foldnode',
  position: { x: 0, y: 0 },
  data: {
    kind: 'group',
    name: '旧接口系统',
    subgraph: {
      nodes: [
        { id: 'legacy_boundary', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Milk' } },
        { id: 'legacy_nested_interface', type: 'interface', position: { x: 100, y: 0 }, data: { kind: 'interface', relationId: 'feeder:milk' } },
      ],
      edges: [{ id: 'legacy_nested_iface_edge', source: 'legacy_boundary', target: 'legacy_nested_interface', data: { iface: true } }],
      boundaryNodeIds: ['legacy_boundary'],
    },
  },
};
const legacyInterfaceGraph = {
  nodes: [
    legacyInterfaceGroup,
    { id: 'legacy_boundary', type: 'material', position: { x: 300, y: 0 }, data: { kind: 'material', materialId: 'Milk' } },
    { id: 'safe_oxygen', type: 'material', position: { x: 600, y: 0 }, data: { kind: 'material', materialId: 'Oxygen' } },
    { id: 'legacy_root_interface', type: 'interface', position: { x: 800, y: 0 }, data: { kind: 'interface', relationId: 'feeder:ink' } },
  ],
  edges: [
    { id: 'legacy_fold_edge', source: 'legacy_group', target: 'legacy_boundary', data: { fold: true } },
    { id: 'legacy_root_iface_edge', source: 'safe_oxygen', target: 'legacy_root_interface', data: { iface: true } },
  ],
};
store.set(CANVAS_PERSIST_KEY, JSON.stringify({
  state: {
    ...legacyInterfaceGraph,
    userSystemTemplates: [{
      schemaVersion: 1,
      id: 'legacy-interface-template',
      name: '旧接口模板',
      iconUrl: '/oni-icons/ui/tool/box.png',
      createdAt: 1,
      groupId: 'legacy_group',
      publicPorts: [],
      graph: legacyInterfaceGraph,
    }],
  },
  version: CANVAS_PERSIST_LEGACY_FOLD_VERSION,
}));
await useStore.persist.rehydrate();
const restoredLegacyGroup = st().nodes.find((node) => node.id === 'legacy_group');
const restoredLegacySubgraph = restoredLegacyGroup?.data.kind === 'group'
  ? (restoredLegacyGroup.data as FoldNodeData).subgraph
  : undefined;
const containsInterface = (nodes: readonly { data: { kind: string; subgraph?: { nodes: unknown[] } } }[]): boolean => (
  nodes.some((node) => node.data.kind === 'interface'
    || (node.data.kind === 'group' && containsInterface(
      (node.data.subgraph?.nodes ?? []) as readonly { data: { kind: string; subgraph?: { nodes: unknown[] } } }[],
    )))
);
check('旧接口占位在主图和折叠子图中全部移除',
  !containsInterface(st().nodes as never)
  && restoredLegacySubgraph?.nodes.length === 0
  && restoredLegacySubgraph.boundaryNodeIds.length === 0);
check('只服务旧接口的折叠边界和代理边一并清理',
  !st().edges.some((edge) => edge.id === 'legacy_fold_edge')
  && st().nodes.some((node) => node.id === 'safe_oxygen'));
check('个人系统快照同样不再保留接口节点',
  st().userSystemTemplates.length === 1
  && !containsInterface(st().userSystemTemplates[0].graph.nodes as never));
check('恢复提示说明旧占位数量且不声称已应用配置',
  st().notice?.includes('已移除 4 个旧版未挂接接口占位') === true,
  st().notice ?? '');

// ⑥ 损坏的个人系统只丢弃自身，不能拖累主画布。
store.set(CANVAS_PERSIST_KEY, JSON.stringify({
  state: {
    nodes: [{ id: 'safe_main', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } }],
    edges: [],
    userSystemTemplates: [{
      schemaVersion: 1,
      id: 'bad-template',
      name: '损坏模板',
      iconUrl: '/bad.png',
      createdAt: 1,
      groupId: 'bad-group',
      publicPorts: [],
      graph: {
        nodes: [{ id: 'bad-group', type: 'foldnode', position: { x: null, y: 0 }, data: { kind: 'group', name: '坏', subgraph: { nodes: [], edges: [], boundaryNodeIds: [] } } }],
        edges: [],
      },
    }],
  },
  version: CANVAS_PERSIST_VERSION,
}));
await useStore.persist.rehydrate();
check('坏个人系统不影响主画布恢复', st().nodes.some((node) => node.id === 'safe_main'));
check('坏个人系统被单独丢弃', st().userSystemTemplates.length === 0);

// ⑥ v7 已早于最旧受支持的 v8 折叠缓存，启动门必须清除后空白启动。
const oldRaw = JSON.stringify({
  state: {
    nodes: [{ id: 'old', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } }],
    edges: [],
  },
  version: CANVAS_PERSIST_LEGACY_FOLD_VERSION - 1,
});
store.set(CANVAS_PERSIST_KEY, oldRaw);
store.set('oni-canvas-recovery', JSON.stringify({ version: 1, entries: [{ raw: oldRaw }] }));
const {
  bootstrapCanvasPersistence,
  clearActiveCanvasCache,
} = await import('../persistence/bootstrapCanvasPersistence');
const boot = await bootstrapCanvasPersistence();
check('超出兼容窗口的 v7 缓存不迁移，清除后空白启动',
  boot.recovered && st().nodes.length === 0 && st().edges.length === 0);
const resetEnvelope = JSON.parse(store.get(CANVAS_PERSIST_KEY) ?? 'null') as { version?: unknown; state?: { nodes?: unknown[]; edges?: unknown[] } } | null;
check('旧缓存未归档，并被当前版本空状态替换',
  store.get(CANVAS_PERSIST_KEY) !== oldRaw
  && resetEnvelope?.version === CANVAS_PERSIST_VERSION
  && resetEnvelope.state?.nodes?.length === 0
  && resetEnvelope.state?.edges?.length === 0);
check('废弃的恢复历史只清除、不读取', !store.has('oni-canvas-recovery'));
check('清除后 hydrate 正常完成', useStore.persist.hasHydrated());

// ⑦ 渲染兜底可直接清除活动缓存；写入失败则无异常冒泡并降级到内存。
store.set(CANVAS_PERSIST_KEY, persistedJSON);
check('活动缓存可直接清除且不留恢复副本', clearActiveCanvasCache()
  && !store.has('oni-canvas')
  && !store.has('oni-canvas-recovery'));
let writeThrew = false;
rejectWrites = true;
try {
  st().addMaterialNode('Oxygen', { x: 100, y: 100 });
} catch {
  writeThrew = true;
}
rejectWrites = false;
const { getPersistenceStorageFailure, subscribePersistenceStorageFailure } = await import('../persistence/storageHealth');
check('本地写入失败不会让画布操作抛错', !writeThrew);
check('本地写入失败会公开内存降级状态', getPersistenceStorageFailure() != null);
let replayedStorageFailure = false;
const unsubscribeStorageFailure = subscribePersistenceStorageFailure(() => { replayedStorageFailure = true; });
unsubscribeStorageFailure();
check('晚注册的 UI 订阅仍会收到启动期存储故障', replayedStorageFailure);

console.log(fails === 0 ? '\n持久化(方案A)全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
