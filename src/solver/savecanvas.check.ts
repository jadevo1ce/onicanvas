// 存档往返回归:npx tsx src/solver/savecanvas.check.ts
// exportCanvas → resetCanvas → importCanvas 应完全还原 nodes/edges 并解出相同结果。
import { useStore, type AppNode } from '../store';
import type { MaterialNodeData } from '../types';
import {
  CANVAS_FILE_FORMAT,
  CANVAS_FILE_LEGACY_FOLD_VERSION,
  CANVAS_FILE_LEGACY_SOURCE_VERSION,
  CANVAS_FILE_SHARED_VERSION,
  CANVAS_FILE_VERSION,
} from '../persistence/canvasDocument';

const st = () => useStore.getState();
let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`); };

// 搭一张小图:电解器 + O2 固定需求 1000
const O2 = st().addMaterialNode('Oxygen', { x: 600, y: 0 });
st().addSourceProcess(O2, 'b:Electrolyzer#0');
const o2node = st().nodes.find((n) => n.data.kind === 'material' && (n.data as { materialId: string }).materialId === 'Oxygen')!;
st().setExternalPort(o2node.id, { mode: 'pin', value: 1000 });
const logisticsOut = st().addMaterialNode('Oxygen', { x: 900, y: -160 });
const logisticsIn = st().addMaterialNode('Oxygen', { x: 1120, y: -160 });
st().setMaterialTransport(logisticsOut, { channel: '#27a0a6', role: 'deposit', priority: 9 });
st().setMaterialTransport(logisticsIn, { channel: '#27a0a6', role: 'withdraw', priority: 1 });
st().setExternalPort(logisticsOut, { mode: 'balance', dir: 'out' });

const materialData = (id: string): MaterialNodeData | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === id);
  return node?.data.kind === 'material' ? node.data : undefined;
};

const nBefore = st().nodes.length, eBefore = st().edges.length;
const channelBefore = materialData(logisticsOut)?.transport?.channel;
const elecBefore = st().nodes.find((n) => n.data.kind === 'process');
const countBefore = elecBefore?.data.kind === 'process' ? (elecBefore.data as { count?: number }).count : undefined;
ok('存前有节点/边', nBefore >= 3 && eBefore >= 1, `nodes=${nBefore} edges=${eBefore}`);
ok('存前电解器解出台数', (countBefore ?? 0) > 0, `count=${countBefore}`);
ok('存前有运输频道', channelBefore === '#27a0a6', `channel=${channelBefore}`);
ok('存前运输方向、优先级与本地断点共存，不广播给取出节点',
  materialData(logisticsOut)?.transport?.role === 'deposit' && materialData(logisticsOut)?.transport?.priority === 9
  && materialData(logisticsIn)?.transport?.role === 'withdraw' && materialData(logisticsIn)?.transport?.priority === 1
  && materialData(logisticsOut)?.externalPort?.mode === 'balance' && materialData(logisticsIn)?.externalPort === undefined);

const text = st().exportCanvas();
ok('exportCanvas 写入当前精确 format/version', (() => {
  try {
    const d = JSON.parse(text);
    return d.format === CANVAS_FILE_FORMAT && d.version === CANVAS_FILE_VERSION && Array.isArray(d.nodes);
  } catch { return false; }
})());
ok('导出已清运行时标记(无 selected:true)', !/"selected":\s*true/.test(text));

st().resetCanvas();
ok('重置后画布为空', st().nodes.length === 0 && st().edges.length === 0);

st().importCanvas(text);
ok('导入后节点数还原', st().nodes.length === nBefore, `${st().nodes.length} vs ${nBefore}`);
ok('导入后边数还原', st().edges.length === eBefore, `${st().edges.length} vs ${eBefore}`);
const importedLogisticsOut = materialData(logisticsOut);
ok('导入后运输频道还原', importedLogisticsOut?.transport?.channel === channelBefore,
  `channel=${importedLogisticsOut?.transport?.channel}`);
ok('导入后保留各自方向/优先级，平衡断点仍只在声明节点',
  materialData(logisticsOut)?.transport?.role === 'deposit' && materialData(logisticsOut)?.transport?.priority === 9
  && materialData(logisticsIn)?.transport?.role === 'withdraw' && materialData(logisticsIn)?.transport?.priority === 1
  && materialData(logisticsOut)?.externalPort?.mode === 'balance' && materialData(logisticsIn)?.externalPort === undefined);
const elecAfter = st().nodes.find((n) => n.data.kind === 'process');
const countAfter = elecAfter?.data.kind === 'process' ? (elecAfter.data as { count?: number }).count : undefined;
ok('导入后重解出相同台数', Math.abs((countAfter ?? 0) - (countBefore ?? 0)) < 1e-6, `${countAfter} vs ${countBefore}`);
ok('导入后无冲突', !st().conflict);

// v9 共享节点没有方向。孤立节点不能从频道或已有断点猜测存取角色。
const previousDocument = { ...JSON.parse(text), version: CANVAS_FILE_SHARED_VERSION };
previousDocument.nodes = (previousDocument.nodes as AppNode[]).map((node) => (
  node.data.kind === 'material' && node.data.transport
    ? { ...node, data: { ...node.data, transport: { channel: node.data.transport.channel } } } : node
));
let previousAccepted = true;
st().setNotice(null);
try { st().importCanvas(JSON.stringify(previousDocument)); } catch { previousAccepted = false; }
ok('上一版 v9 共享源图完整导入，孤立运输点保留频道但不猜方向',
  previousAccepted && st().nodes.length === nBefore && st().edges.length === eBefore
  && [logisticsOut, logisticsIn].every((id) => materialData(id)?.transport?.channel === channelBefore && materialData(id)?.transport?.role === undefined));
ok('v9 待配置运输节点有方向提示', typeof st().notice === 'string' && st().notice!.includes('方向'));
ok('v9 导入后再次导出统一写为当前 v11',
  JSON.parse(st().exportCanvas()).version === CANVAS_FILE_VERSION);
const unresolvedCurrent = st().exportCanvas();
st().importCanvas(unresolvedCurrent);
ok('待配置状态当前格式往返不自动变成双向或补上角色',
  [logisticsOut, logisticsIn].every((id) => materialData(id)?.transport?.role === undefined)
  && materialData(logisticsIn)?.externalPort === undefined);

// v7/v8 的旧存取声明保留为独立运输配置；不恢复旧池的默认外排。
for (const version of [CANVAS_FILE_LEGACY_FOLD_VERSION, CANVAS_FILE_LEGACY_SOURCE_VERSION]) {
  const legacy = JSON.parse(text) as { version: number; nodes: AppNode[] };
  legacy.version = version;
  legacy.nodes = legacy.nodes.map((node): AppNode => {
    if (node.data.kind !== 'material' || ![logisticsOut, logisticsIn].includes(node.id)) return node;
    const { transport: _transport, ...data } = node.data;
    return { ...node, data: { ...data, externalPort: {
      mode: 'pool', role: node.id === logisticsOut ? 'deposit' : 'withdraw', pool: '#27A0A6', priority: 9,
    } } };
  });
  st().setNotice(null);
  let accepted = true;
  try { st().importCanvas(JSON.stringify(legacy)); } catch { accepted = false; }
  ok(`v${version} 旧运输保留独立频道、原方向和优先级且不附带外部开口`, accepted && [logisticsOut, logisticsIn].every((id) => (
    materialData(id)?.transport?.channel === channelBefore && materialData(id)?.externalPort === undefined
    && materialData(id)?.transport?.role === (id === logisticsOut ? 'deposit' : 'withdraw')
    && materialData(id)?.transport?.priority === 9
  )));
  ok(`v${version} 导入提示运输计算语义变化`, typeof st().notice === 'string' && st().notice!.length > 0);
  const migrated = st().exportCanvas();
  ok(`v${version} 迁移导出只保留当前运输语义`,
    JSON.parse(migrated).version === CANVAS_FILE_VERSION && !/"mode":\s*"pool"/.test(migrated));
  st().setNotice(null);
  st().importCanvas(migrated);
  ok(`v${version} 迁移后的当前存档不重复提示`, st().notice == null);
}

// 失败导入必须事务化：拒绝错误文件，且不改写当前好画布。
const stateBeforeRejectedImport = JSON.stringify({
  nodes: st().nodes,
  edges: st().edges,
  balance: st().balance,
  moduleLabels: st().moduleLabels,
});
const rejected = (candidate: string) => {
  try { st().importCanvas(candidate); return false; } catch { return true; }
};
ok('非画布文件 → 抛错', rejected('{"hello":1}'));
const tooOldDocument = { ...JSON.parse(text), version: CANVAS_FILE_LEGACY_FOLD_VERSION - 1 };
ok('超出兼容窗口的 v6 画布 → 明确拒绝', rejected(JSON.stringify(tooOldDocument)));
const futureDocument = { ...JSON.parse(text), version: CANVAS_FILE_VERSION + 1 };
ok('未来版画布 → 明确拒绝', rejected(JSON.stringify(futureDocument)));
ok('失败导入不改写当前画布', JSON.stringify({
  nodes: st().nodes,
  edges: st().edges,
  balance: st().balance,
  moduleLabels: st().moduleLabels,
}) === stateBeforeRejectedImport);

console.log(fails === 0 ? '\n全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
