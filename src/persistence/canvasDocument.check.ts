import { isDeepStrictEqual } from 'node:util';
import {
  CANVAS_FILE_FORMAT,
  CANVAS_FILE_LEGACY_FOLD_VERSION,
  CANVAS_FILE_LEGACY_SOURCE_VERSION,
  CANVAS_FILE_SHARED_VERSION,
  CANVAS_FILE_ENGINE_TRAVEL_VERSION,
  CANVAS_FILE_ROCKET_COUNT_VERSION,
  CANVAS_FILE_VERSION,
  CANVAS_FILE_PREVIOUS_VERSION,
  CANVAS_PERSIST_SHARED_VERSION,
  CANVAS_PERSIST_ENGINE_TRAVEL_VERSION,
  CANVAS_PERSIST_ROCKET_COUNT_VERSION,
  CANVAS_PERSIST_LEGACY_FOLD_VERSION,
  CANVAS_PERSIST_LEGACY_SOURCE_VERSION,
  CANVAS_PERSIST_VERSION,
  CANVAS_PERSIST_PREVIOUS_VERSION,
  CanvasDocumentError,
  canvasDocumentErrorTranslationKey,
  canvasFileVersionForPersist,
  decodeCanvasDocument,
  inspectPersistedEnvelope,
  repairRecoverableCanvasCacheGraph,
} from './canvasDocument';
import { systemSourceFromView } from '../systems/systemGraph';
import { flowToGsWithSource } from '../data/flowSource';
import type { AppNodeData } from '../types';
import type { Edge, Node } from '@xyflow/react';

let failures = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};
const document = (overrides: Record<string, unknown> = {}) => ({
  format: CANVAS_FILE_FORMAT,
  version: CANVAS_FILE_LEGACY_FOLD_VERSION,
  nodes: [],
  edges: [],
  moduleLabels: {},
  ...overrides,
});
const rejects = (value: unknown, code: CanvasDocumentError['code']) => {
  try {
    decodeCanvasDocument(typeof value === 'string' ? value : JSON.stringify(value));
    return false;
  } catch (error) {
    return error instanceof CanvasDocumentError && error.code === code;
  }
};
const cacheRepairRejects = (
  nodes: unknown,
  edges: unknown,
  code: CanvasDocumentError['code'],
) => {
  try {
    repairRecoverableCanvasCacheGraph(nodes, edges);
    return false;
  } catch (error) {
    return error instanceof CanvasDocumentError && error.code === code;
  }
};
const material = (id: string, materialId = 'Water', data: Record<string, unknown> = {}) => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', materialId, ...data },
});
const group = (
  id: string,
  nodes: unknown[],
  edges: unknown[],
  boundaryNodeIds: string[],
) => ({
  id,
  type: 'foldnode',
  position: { x: 0, y: 0 },
  data: { kind: 'group', name: id, subgraph: { nodes, edges, boundaryNodeIds } },
});

check('当前 format/version 的空画布可解码',
  decodeCanvasDocument(JSON.stringify(document())).version === CANVAS_FILE_VERSION);
check('固定数量版本为v16，明确保留v13利用率上限与更早入口',
  CANVAS_FILE_LEGACY_FOLD_VERSION === 7 && CANVAS_FILE_LEGACY_SOURCE_VERSION === 8
  && CANVAS_FILE_SHARED_VERSION === 9 && CANVAS_FILE_PREVIOUS_VERSION === 10
  && CANVAS_FILE_ENGINE_TRAVEL_VERSION === 12 && CANVAS_FILE_ROCKET_COUNT_VERSION === 13
  && CANVAS_FILE_VERSION === 18);
check('损坏 JSON 被拒绝', rejects('{', 'invalid-json'));
check('错误 format 被拒绝', rejects(document({ format: 'other' }), 'wrong-format'));
check('缺失 version 被拒绝', rejects(document({ version: undefined }), 'unsupported-version'));
check('旧v9共享源图可解码并归一为当前v16',
  decodeCanvasDocument(JSON.stringify(document({ version: CANVAS_FILE_SHARED_VERSION }))).version === CANVAS_FILE_VERSION);
check('旧v8系统源图入口仍被明确接受',
  decodeCanvasDocument(JSON.stringify(document({ version: CANVAS_FILE_LEGACY_SOURCE_VERSION }))).version === CANVAS_FILE_VERSION);
check('超出兼容窗口的 v6 被拒绝',
  rejects(document({ version: CANVAS_FILE_LEGACY_FOLD_VERSION - 1 }), 'unsupported-version'));
check('未来 version 被拒绝', rejects(document({ version: CANVAS_FILE_VERSION + 1 }), 'unsupported-version'));
check('画布错误码映射为稳定的本地化键',
  canvasDocumentErrorTranslationKey('invalid-json') === 'app.errors.canvasDocument.invalid-json');
check('非有限坐标被拒绝', rejects(document({
  nodes: [{ id: 'n', position: { x: null, y: 0 }, data: { kind: 'material', materialId: 'Water' } }],
}), 'invalid-graph'));
check('重复节点 ID 被拒绝', rejects(document({
  nodes: [
    { id: 'n', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } },
    { id: 'n', position: { x: 1, y: 1 }, data: { kind: 'material', materialId: 'Oxygen' } },
  ],
}), 'invalid-graph'));
check('引用不存在节点的连线被拒绝', rejects(document({
  nodes: [{ id: 'n', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } }],
  edges: [{ id: 'e', source: 'n', target: 'missing' }],
}), 'invalid-graph'));
check('不可渲染的折叠名称被拒绝', rejects(document({
  nodes: [{
    id: 'g',
    position: { x: 0, y: 0 },
    data: { kind: 'group', name: {}, subgraph: { nodes: [], edges: [], boundaryNodeIds: [] } },
  }],
}), 'invalid-graph'));

const nestedBoundaryAlias = group('outer', [
  material('shared-water', 'Water', { foldPortDirection: 'input' }),
  group('inner', [
    material('shared-water', 'Water', { foldPortDirection: 'output' }),
  ], [], ['shared-water']),
], [
  { id: 'inner-water-fold', source: 'inner', target: 'shared-water', data: { fold: true } },
], ['shared-water']);
check('合法的递归边界别名允许复用根物质 ID 并保留逐层方向',
  decodeCanvasDocument(JSON.stringify(document({
    nodes: [
      material('shared-water'),
      nestedBoundaryAlias,
    ],
    edges: [{ id: 'outer-water-fold', source: 'shared-water', target: 'outer', data: { fold: true } }],
  }))).nodes.length === 2);
check('跨层非边界节点复用 ID 被拒绝', rejects(document({
  nodes: [
    material('duplicate'),
    group('g', [material('duplicate')], [], []),
  ],
}), 'invalid-graph'));
check('边界 ID 必须引用同层直接 material 子节点和匹配的根物质', rejects(document({
  nodes: [
    material('boundary'),
    group('g', [material('other')], [], ['boundary']),
  ],
}), 'invalid-graph'));
check('边界副本和根物质的物质身份必须一致', rejects(document({
  nodes: [
    material('boundary', 'Water'),
    group('g', [material('boundary', 'Oxygen')], [], ['boundary']),
  ],
}), 'invalid-graph'));
check('根物质不得持久化系统私有 foldPortDirection', rejects(document({
  nodes: [material('root-direction', 'Water', { foldPortDirection: 'input' })],
}), 'invalid-graph'));
check('非边界子图物质不得持久化 foldPortDirection', rejects(document({
  nodes: [group('g', [material('internal', 'Water', { foldPortDirection: 'output' })], [], [])],
}), 'invalid-graph'));
check('跨层重复连线 ID 被拒绝', rejects(document({
  nodes: [
    material('boundary'),
    material('root-other'),
    group('g', [
      material('boundary'),
      material('inner-other'),
    ], [{ id: 'duplicate-edge', source: 'inner-other', target: 'boundary' }], ['boundary']),
  ],
  edges: [{ id: 'duplicate-edge', source: 'root-other', target: 'boundary' }],
}), 'invalid-graph'));
check('折叠视觉边只能连接系统和该系统的直接边界物质', rejects(document({
  nodes: [
    material('root-boundary'),
    material('not-boundary'),
    group('g', [material('root-boundary')], [], ['root-boundary']),
  ],
  edges: [{ id: 'bad-fold-edge', source: 'g', target: 'not-boundary', data: { fold: true } }],
}), 'invalid-graph'));
check('显式系统接口方向与折叠视觉边方向不一致时被拒绝', rejects(document({
  nodes: [
    material('boundary'),
    group('g', [material('boundary', 'Water', { foldPortDirection: 'input' })], [], ['boundary']),
  ],
  edges: [{ id: 'wrong-direction-fold', source: 'g', target: 'boundary', data: { fold: true } }],
}), 'invalid-graph'));

const repairedCache = repairRecoverableCanvasCacheGraph([
  material('cache-water'),
  {
    id: 'cache-bad-material',
    type: 'material',
    position: { x: 1, y: 0 },
    data: { kind: 'material' },
  },
], [{ id: 'cache-dangling-edge', source: 'cache-water', target: 'cache-bad-material' }]);
check('本地缓存只移除身份损坏的普通物质及其断边',
  repairedCache.nodes.length === 1
  && (repairedCache.nodes[0] as { id?: string }).id === 'cache-water'
  && repairedCache.edges.length === 0);
check('本地缓存修复前仍拒绝非法折叠视觉边', cacheRepairRejects([
  material('cache-boundary'),
  material('cache-not-boundary'),
  group('cache-group', [material('cache-boundary')], [], ['cache-boundary']),
], [{ id: 'cache-bad-fold', source: 'cache-group', target: 'cache-not-boundary', data: { fold: true } }], 'invalid-graph'));
check('本地缓存节点容器损坏时不伪装为空画布',
  cacheRepairRejects('not-an-array', [], 'invalid-document'));
let tooDeepCacheNodes: unknown[] = [];
for (let depth = 0; depth < 25; depth += 1) {
  tooDeepCacheNodes = [group(`cache-depth-${depth}`, tooDeepCacheNodes, [], [])];
}
check('本地缓存先受递归深度保护再进入修复',
  cacheRepairRejects(tooDeepCacheNodes, [], 'invalid-graph'));

check('当前本地缓存 envelope 通过预检', inspectPersistedEnvelope(JSON.stringify({
  version: CANVAS_PERSIST_VERSION,
  state: { nodes: [], edges: [] },
})).ok);
check('缓存保留历史版本并隔离太空过山车事件迁移',
  CANVAS_PERSIST_LEGACY_FOLD_VERSION === 8 && CANVAS_PERSIST_LEGACY_SOURCE_VERSION === 9
  && CANVAS_PERSIST_SHARED_VERSION === 10 && CANVAS_PERSIST_PREVIOUS_VERSION === 11
  && CANVAS_PERSIST_ENGINE_TRAVEL_VERSION === 13 && CANVAS_PERSIST_ROCKET_COUNT_VERSION === 14
  && CANVAS_PERSIST_VERSION === 23);
check('缓存版本明确映射到各自文件语义，不把缓存版本直接当文件版本',
  [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].every((version) => canvasFileVersionForPersist(version) === version - 1)
  && canvasFileVersionForPersist(20) === CANVAS_FILE_VERSION
  && canvasFileVersionForPersist(21) === CANVAS_FILE_VERSION
  && canvasFileVersionForPersist(22) === CANVAS_FILE_VERSION
  && canvasFileVersionForPersist(23) === CANVAS_FILE_VERSION
  && [7, 24, 9.5, NaN].every((version) => canvasFileVersionForPersist(version) === undefined));
check('紧邻上一版v10本地缓存envelope可进入hydrate', inspectPersistedEnvelope(JSON.stringify({
  version: CANVAS_PERSIST_SHARED_VERSION,
  state: { nodes: [], edges: [] },
})).ok);
check('旧源图v9本地缓存envelope可进入明确迁移', inspectPersistedEnvelope(JSON.stringify({
  version: CANVAS_PERSIST_LEGACY_SOURCE_VERSION,
  state: { nodes: [], edges: [] },
})).ok);
check('旧fold版v8本地缓存envelope可进入明确迁移', inspectPersistedEnvelope(JSON.stringify({
  version: CANVAS_PERSIST_LEGACY_FOLD_VERSION,
  state: { nodes: [], edges: [] },
})).ok);
check('超出兼容窗口的v7本地缓存envelope不进入hydrate', !inspectPersistedEnvelope(JSON.stringify({
  version: CANVAS_PERSIST_LEGACY_FOLD_VERSION - 1,
  state: { nodes: [], edges: [] },
})).ok);
check('损坏本地缓存 JSON 不进入 hydrate', !inspectPersistedEnvelope('{').ok);

const read = (value: unknown) => decodeCanvasDocument(JSON.stringify(value));
const current = (nodes: unknown[]) => document({ version: CANVAS_FILE_VERSION, nodes });
const nodeData = (doc: ReturnType<typeof read>, id: string) => (
  (doc.nodes.find((node) => (node as { id?: string }).id === id) as { data: Record<string, unknown> }).data
);
const legacySurplusBoundary = { mode: 'balance', dir: 'out', priority: 4 };
const previousWithoutPolicy = read(document({ version: CANVAS_FILE_ROCKET_COUNT_VERSION, nodes: [
  material('previous-without-policy', 'Water', { externalPort: legacySurplusBoundary }),
] }));
check('旧v13的明确断点及其方向与优先级保留',
  previousWithoutPolicy.version === CANVAS_FILE_VERSION
  && nodeData(previousWithoutPolicy, 'previous-without-policy').settlement === 'breakpoint'
  && JSON.stringify(nodeData(previousWithoutPolicy, 'previous-without-policy').externalPort) === JSON.stringify(legacySurplusBoundary));
check('旧v14缓存仍明确映射到v13文件入口',
  canvasFileVersionForPersist(CANVAS_PERSIST_ROCKET_COUNT_VERSION) === CANVAS_FILE_ROCKET_COUNT_VERSION
  && inspectPersistedEnvelope(JSON.stringify({ version: CANVAS_PERSIST_ROCKET_COUNT_VERSION,
    state: { nodes: [], edges: [] } })).ok);
for (const surplusPolicy of ['hold', 'all']) {
  const restored = read(current([material(`surplus-${surplusPolicy}`, 'Water', { surplusPolicy,
    externalPort: { mode: 'pin', value: 10 } })]));
  check(`余量方式${surplusPolicy}迁移后原数量条件仍保留`,
    nodeData(restored, `surplus-${surplusPolicy}`).settlement === (surplusPolicy === 'all' ? 'all' : undefined)
    && JSON.stringify(nodeData(restored, `surplus-${surplusPolicy}`).externalPort) === JSON.stringify({ mode: 'pin', value: 10 }));
}
for (const surplusPolicy of [null, 1, true, {}, [], 'unknown', 'HOLD', 'use']) {
  check(`非法余量方式${JSON.stringify(surplusPolicy)}被拒绝`,
    rejects(current([material('bad-policy', 'Water', { surplusPolicy })]), 'invalid-graph'));
  check(`系统内非法余量方式${JSON.stringify(surplusPolicy)}被拒绝`, rejects(current([{
    id: 'bad-policy-system', type: 'system', position: { x: 0, y: 0 },
    data: { kind: 'system', name: 'invalid', implementation: {
      nodes: [material('nested-bad-policy', 'Water', { surplusPolicy })], edges: [], ports: [],
    } },
  }]), 'invalid-graph'));
}
check('非物料节点不能携带余量处理方式', rejects(current([{
  id: 'bad-process-policy', type: 'process', position: { x: 0, y: 0 },
  data: { kind: 'process', processId: 'b:Electrolyzer#0', surplusPolicy: 'hold' },
}]), 'invalid-graph'));

for (const version of [CANVAS_FILE_LEGACY_FOLD_VERSION, CANVAS_FILE_LEGACY_SOURCE_VERSION]) {
  const old = document({ version, nodes: [
    material('old-deposit', 'Water', { externalPort: { mode: 'pool', role: 'deposit', pool: '  #AA22BB  ', priority: 9 } }),
    material('old-withdraw', 'Water', { externalPort: { mode: 'pool', role: 'withdraw', pool: '#aa22bb', priority: 1 } }),
    material('old-default', 'Oxygen', { externalPort: { mode: 'pool', role: 'deposit' } }),
  ] });
  const decoded = read(old);
  check(`旧v${version}明确存取角色和优先级原样保留，只有频道被规范化`,
    JSON.stringify(nodeData(decoded, 'old-deposit').transport) === JSON.stringify({ channel: '#aa22bb', role: 'deposit', priority: 9 })
      && JSON.stringify(nodeData(decoded, 'old-withdraw').transport) === JSON.stringify({ channel: '#aa22bb', role: 'withdraw', priority: 1 })
      && JSON.stringify(nodeData(decoded, 'old-default').transport) === JSON.stringify({ channel: '#58a65c', role: 'deposit' }));
  check(`旧v${version}迁移不自动增加断点、外排或外补能力`,
    decoded.nodes.every((node) => (node as { data: Record<string, unknown> }).data.externalPort === undefined));
  check(`旧v${version}迁移提示只由实际旧字段生成`,
    decoded.migration?.legacyTransportNodeIds.join(',') === 'old-deposit,old-withdraw,old-default'
      && decoded.migration.sharedTransportNodeIds.length === 0
      && decoded.migration.inferredTransportNodeIds.length === 0
      && decoded.migration.unresolvedTransportNodeIds.length === 0);
  const source = systemSourceFromView(decoded.nodes as Node<AppNodeData>[], decoded.edges as Edge[]);
  const roundtrip = read(document({ ...source, version: CANVAS_FILE_VERSION, migration: decoded.migration }));
  check(`旧v${version}转当前源图往返幂等，不重复产生迁移提示`,
    JSON.stringify(roundtrip.nodes) === JSON.stringify(decoded.nodes) && roundtrip.migration === undefined);
}
const oldNested = read(document({ nodes: [
  material('shared-pipe', 'Water', { externalPort: { mode: 'pool', role: 'deposit', pool: 'blue' } }),
  group('pipe-system', [
    material('shared-pipe', 'Water', { externalPort: { mode: 'pool', role: 'deposit', pool: 'blue' }, foldPortDirection: 'input' }),
    material('nested-pipe', 'Oxygen', { externalPort: { mode: 'pool', role: 'withdraw', pool: 'blue' } }),
  ], [], ['shared-pipe']),
] }));
check('旧fold运输别名随所属实体迁移且提示按ID去重',
  oldNested.migration?.legacyTransportNodeIds.join(',') === 'shared-pipe,nested-pipe'
    && JSON.stringify(oldNested.nodes).includes('"transport":{"channel":"blue","role":"deposit"}')
    && JSON.stringify(oldNested.nodes).includes('"transport":{"channel":"blue","role":"withdraw"}')
    && !JSON.stringify(oldNested.nodes).includes('"mode":"pool"'));
check('旧fold运输副本和所属物质频道不同不得丢弃后者覆盖', rejects(document({ nodes: [
  material('shared-pipe', 'Water', { externalPort: { mode: 'pool', role: 'deposit', pool: 'red' } }),
  group('pipe-system', [material('shared-pipe', 'Water', { externalPort: { mode: 'pool', role: 'withdraw', pool: 'blue' } })], [], ['shared-pipe']),
] }), 'invalid-graph'));
for (const override of [{ role: 'withdraw', priority: 3 }, { role: 'deposit', priority: 9 }]) {
  check(`同一旧fold实体的角色/优先级不同不得被丢弃：${JSON.stringify(override)}`, rejects(document({ nodes: [
    material('shared', 'Water', { externalPort: { mode: 'pool', role: 'deposit', pool: 'blue', priority: 3 } }),
    group('shared-system', [material('shared', 'Water', { externalPort: { mode: 'pool', pool: 'blue', ...override } })], [], ['shared']),
  ] }), 'invalid-graph'));
}
const partialLegacyAlias = read(document({ nodes: [
  group('legacy-owner-system', [
    material('legacy-owner', 'Water', { transport: { channel: 'blue' } }),
    { id: 'legacy-consumer', position: { x: 0, y: 0 }, data: { kind: 'process', processId: 'legacy-consumer' } },
  ], [{ id: 'opposite-to-declaration', source: 'legacy-owner', target: 'legacy-consumer' }], ['legacy-owner']),
  material('legacy-owner', 'Water', { externalPort: { mode: 'pool', role: 'deposit', pool: 'blue', priority: 7 } }),
] }));
check('旧owner的明确角色不能被同ID无角色显示副本重新归入共享推断',
  (nodeData(partialLegacyAlias, 'legacy-owner').transport as { role: string; priority: number }).role === 'deposit'
  && (nodeData(partialLegacyAlias, 'legacy-owner').transport as { priority: number }).priority === 7
  && partialLegacyAlias.migration?.sharedTransportNodeIds.length === 0
  && partialLegacyAlias.migration.unresolvedTransportNodeIds.length === 0);
const independent = read(current([
  material('transport-breakpoint', 'Water', { transport: { channel: 'blue', role: 'deposit', priority: 9 }, externalPort: { mode: 'balance', dir: 'out' } }),
  material('transport-pin', 'Oxygen', { transport: { channel: 'blue', role: 'withdraw', priority: 1 }, externalPort: { mode: 'pin', value: 5 } }),
]));
check('新运输与显式断点、固定值正交并保留原条件',
  JSON.stringify(nodeData(independent, 'transport-breakpoint').externalPort) === '{"mode":"balance","dir":"out"}'
    && JSON.stringify(nodeData(independent, 'transport-pin').externalPort) === '{"mode":"pin","value":5}'
    && (nodeData(independent, 'transport-breakpoint').transport as { priority: number }).priority === 9
    && independent.migration === undefined);
check('v8先行保存的无角色transport按共享记录迁移，孤立角色保持待配置',
  read(document({ version: CANVAS_FILE_LEGACY_SOURCE_VERSION, nodes: [material('new-in-v8', 'Water', { transport: { channel: ' BLUE ' } })] }))
    .migration?.unresolvedTransportNodeIds.join(',') === 'new-in-v8');
check('当前版本不能夹带旧pool绕过版本迁移', rejects(current([
  material('illegal-pool', 'Water', { externalPort: { mode: 'pool', role: 'deposit' } }),
]), 'invalid-graph'));
for (const transport of [null, 'blue', [], {}, { channel: 7 }, { channel: '' }, { channel: ' ' },
  { channel: 'x'.repeat(129) }, { channel: 'a\nb' }, { channel: 'blue', role: 'both' }, { channel: 'blue', role: null },
  { channel: 'blue', priority: 0 }, { channel: 'blue', priority: 10 }, { channel: 'blue', priority: 1.5 },
  { channel: 'blue', priority: '5' }, { channel: 'blue', priority: null }, { channel: 'blue', extra: true }]) {
  check(`无效当前运输字段被拒绝：${JSON.stringify(transport)}`, rejects(current([material('bad-transport', 'Water', { transport })]), 'invalid-graph'));
}
check('运输频道接受合法128字符上限', read(current([material('long-channel', 'Water', { transport: { channel: 'x'.repeat(128) } })])).nodes.length === 1);
check('旧记录新旧频道互相矛盾时拒绝，不取第一份', rejects(document({ version: CANVAS_FILE_LEGACY_SOURCE_VERSION, nodes: [
  material('ambiguous-channel', 'Water', { transport: { channel: 'red' }, externalPort: { mode: 'pool', role: 'deposit', pool: 'blue' } }),
] }), 'invalid-graph'));
const transported = (id: string, condition: Record<string, unknown>, materialId = 'Water') => material(id, materialId, {
  transport: { channel: 'blue', role: 'deposit' }, ...condition,
});
check('同频道节点不同固定值独立保存，不拒绝或覆盖', read(current([
  transported('pin-a', { externalPort: { mode: 'pin', value: 1 } }),
  transported('pin-b', { externalPort: { mode: 'pin', value: 2 } }),
])).nodes.length === 2);
check('同频道节点固定值和平衡断点可以分别存在', read(current([
  transported('pin-a', { externalPort: { mode: 'pin', value: 1 } }),
  transported('bp-b', { externalPort: { mode: 'balance' } }),
])).nodes.length === 2);
check('同频道节点不同固定温度不再被当作共享条件冲突', read(current([
  transported('temperature-a', { temperature: { mode: 'fixed', valueC: 20 } }),
  transported('temperature-b', { temperature: { mode: 'fixed', valueC: 21 } }),
])).nodes.length === 2);
check('本地温度变量原名和旧ID保留供温度模型处理', read(current([
  transported('temperature-name-a', { temperature: { mode: 'variable', variableId: 'old-a', variableName: ' Te\u0301 ' } }),
  transported('temperature-name-b', { temperature: { mode: 'variable', variableId: 'old-b', variableName: 'Té' } }),
])).nodes.length === 2);
check('同频道本地温度变量同ID异名不在存档层广播或合并', read(current([
  transported('temperature-id-a', { temperature: { mode: 'variable', variableId: 'old', variableName: 'T1' } }),
  transported('temperature-id-b', { temperature: { mode: 'variable', variableId: 'old', variableName: 'T2' } }),
])).nodes.length === 2);
const separateConditions = read(current([
  transported('condition-owner', { externalPort: { mode: 'balance' }, temperature: { mode: 'fixed', valueC: 20 } }),
  transported('condition-view', { externalPort: { mode: 'balance', dir: 'out', priority: 9 }, temperature: { mode: 'solve' } }),
  transported('plain-view', {}),
]));
check('相同或未设置的本地条件也不复制、不去重', separateConditions.nodes.length === 3
  && nodeData(separateConditions, 'plain-view').externalPort === undefined
  && nodeData(separateConditions, 'plain-view').temperature === undefined);
const sourceA = flowToGsWithSource('Water', 100);
const sourceB = flowToGsWithSource('Water', 100 + 2 ** -46);
const distinctSources = read(current([
  transported('source-a', { externalPort: { mode: 'pin', value: sourceA.value, source: sourceA.source } }),
  transported('source-b', { externalPort: { mode: 'pin', value: sourceB.value, source: sourceB.source } }),
]));
check('raw流量相同但原输入事实不同的本地pin各自完整保留', sourceA.value === sourceB.value
  && JSON.stringify(nodeData(distinctSources, 'source-a').externalPort) === JSON.stringify({ mode: 'pin', value: sourceA.value, source: sourceA.source })
  && JSON.stringify(nodeData(distinctSources, 'source-b').externalPort) === JSON.stringify({ mode: 'pin', value: sourceB.value, source: sourceB.source }));
check('同频道同物品但不同有效主要元素不串货', read(current([
  transported('copper-tools', { itemMaterial: { primaryElementId: 'Copper', source: 'recipe' }, externalPort: { mode: 'pin', value: 1 } }, 'PowerStationTools'),
  transported('iron-tools', { itemMaterial: { primaryElementId: 'Iron', source: 'recipe' }, externalPort: { mode: 'pin', value: 2 } }, 'PowerStationTools'),
])).nodes.length === 2);
check('同频道不同物质的边界保持独立', read(current([
  transported('water-view', { externalPort: { mode: 'pin', value: 1 } }),
  transported('oxygen-view', { externalPort: { mode: 'pin', value: 2 } }, 'Oxygen'),
])).nodes.length === 2);

const processNode = (id: string) => ({ id, type: 'process', position: { x: 0, y: 0 }, data: { kind: 'process', processId: id } });
const sharedNodes = [
  material('made', 'Water', { transport: { channel: ' #AA22BB ' }, externalPort: { mode: 'pin', value: 1 }, temperature: { mode: 'fixed', valueC: 20 } }),
  material('used', 'Water', { transport: { channel: '#aa22bb' }, externalPort: { mode: 'pin', value: 2 }, temperature: { mode: 'fixed', valueC: 21 } }),
  material('recycled', 'Water', { transport: { channel: '#aa22bb' } }),
  material('isolated', 'Water', { transport: { channel: '#aa22bb' }, externalPort: { mode: 'pin', value: -5 } }),
  processNode('producer'), processNode('consumer'),
];
const sharedEdges = [
  { id: 'made-edge', source: 'producer', target: 'made', data: { rate: 0 } },
  { id: 'used-edge', source: 'used', target: 'consumer' },
  { id: 'recycled-in', source: 'recycled', target: 'producer' },
  { id: 'recycled-out', source: 'producer', target: 'recycled' },
  { id: 'not-active', source: 'producer', target: 'isolated', data: { pending: true } },
  { id: 'not-thermal-flow', source: 'producer', target: 'isolated', data: { thermalPending: true } },
  { id: 'not-boundary-flow', source: 'producer', target: 'isolated', data: { boundary: true } },
];
const sharedDocument = document({
  version: CANVAS_FILE_SHARED_VERSION, nodes: sharedNodes, edges: sharedEdges,
  migration: { legacyTransportNodeIds: ['forged'], inferredTransportNodeIds: ['isolated'] },
});
const shared = read(sharedDocument);
const transportOf = (doc: ReturnType<typeof read>, id: string) => nodeData(doc, id).transport as { channel: string; role?: string; priority?: number };
check('v9共享源图按真实生产/消费端口推断存入和取出，不依赖缓存速率',
  transportOf(shared, 'made').role === 'deposit' && transportOf(shared, 'used').role === 'withdraw'
  && transportOf(shared, 'made').priority === undefined && transportOf(shared, 'used').priority === undefined);
check('v9同一过程同材进出和孤立节点保留频道，绝不猜双向角色',
  ['recycled', 'isolated'].every((id) => transportOf(shared, id).channel === '#aa22bb' && transportOf(shared, id).role === undefined));
check('v9迁移明确区分成功推断与待配置节点，忽略文件伪造metadata',
  shared.migration?.legacyTransportNodeIds.length === 0
  && shared.migration.sharedTransportNodeIds.join(',') === 'made,used,recycled,isolated'
  && shared.migration.inferredTransportNodeIds.join(',') === 'made,used'
  && shared.migration.unresolvedTransportNodeIds.join(',') === 'recycled,isolated');
check('v9迁移保留全部真实连线和每个节点的固定/温度事实',
  JSON.stringify(shared.edges.map((edge) => (edge as Edge).id).sort()) === JSON.stringify(sharedEdges.map((edge) => edge.id).sort())
  && (nodeData(shared, 'made').externalPort as { value: number }).value === 1
  && (nodeData(shared, 'used').externalPort as { value: number }).value === 2
  && (nodeData(shared, 'made').temperature as { valueC: number }).valueC === 20
  && (nodeData(shared, 'used').temperature as { valueC: number }).valueC === 21);
const reversedShared = read({ ...sharedDocument, nodes: [...sharedNodes].reverse(), edges: [...sharedEdges].reverse() });
check('共享迁移方向不随节点或边数组顺序改变', ['made', 'used', 'recycled', 'isolated'].every((id) =>
  JSON.stringify(transportOf(shared, id)) === JSON.stringify(transportOf(reversedShared, id))));
const sharedSource = systemSourceFromView(shared.nodes as Node<AppNodeData>[], shared.edges as Edge[]);
const pendingRoundtrip = read(document({ ...sharedSource, version: CANVAS_FILE_VERSION, migration: shared.migration }));
check('迁移后的待配置状态在v10往返保持，不重复推断或信任旧提示',
  pendingRoundtrip.migration === undefined && transportOf(pendingRoundtrip, 'recycled').role === undefined
  && isDeepStrictEqual(pendingRoundtrip.nodes, shared.nodes));
const pendingCurrent = read(document({
  version: CANVAS_FILE_VERSION,
  nodes: [material('pending-choice', 'Water', { transport: { channel: 'blue', priority: 4 } }), processNode('ready-maker')],
  edges: [{ id: 'ready-flow', source: 'ready-maker', target: 'pending-choice' }],
}));
check('v10缺角色即使后来有单向实边，也保留用户待配置状态和优先级',
  transportOf(pendingCurrent, 'pending-choice').role === undefined
  && transportOf(pendingCurrent, 'pending-choice').priority === 4 && pendingCurrent.migration === undefined);
check('v9原本没有旧pool入口，不能靠新版本兼容逻辑偷偷接受', rejects(document({
  version: CANVAS_FILE_SHARED_VERSION,
  nodes: [material('forbidden-v9-pool', 'Water', { externalPort: { mode: 'pool', role: 'withdraw' } })],
}), 'invalid-graph'));
check('旧共享版本不接受未声明的新角色字段', rejects(document({
  version: CANVAS_FILE_SHARED_VERSION,
  nodes: [material('forbidden-v9-role', 'Water', { transport: { channel: 'blue', role: 'withdraw' } })],
}), 'invalid-graph'));
const nestedShared = read(document({
  version: CANVAS_FILE_SHARED_VERSION,
  nodes: [material('nested-material', 'Water', { transport: { channel: 'blue' } }), {
    id: 'outer-system', type: 'system', position: { x: 0, y: 0 }, data: { kind: 'system', name: 'outer', implementation: {
      nodes: [{ id: 'inner-system', type: 'system', position: { x: 0, y: 0 }, data: { kind: 'system', name: 'inner', implementation: {
        nodes: [processNode('inner-maker')], edges: [{ id: 'nested-production', source: 'inner-maker', target: 'nested-material' }],
        ports: [{ id: 'inner-port', materialNodeId: 'nested-material', direction: 'input', position: { x: 0, y: 0 } }],
      } } }], edges: [],
      ports: [{ id: 'outer-port', materialNodeId: 'nested-material', direction: 'input', position: { x: 0, y: 0 } }],
    } },
  }], edges: [],
}));
check('共享角色跨两层系统读取最内实边，不把视觉input端口当消费证据',
  transportOf(nestedShared, 'nested-material').role === 'deposit'
  && nestedShared.migration?.inferredTransportNodeIds.join(',') === 'nested-material');
const legacyRoleOverTopology = read(document({
  version: CANVAS_FILE_LEGACY_SOURCE_VERSION,
  nodes: [material('declared', 'Water', { externalPort: { mode: 'pool', role: 'withdraw', priority: 7 } }), processNode('counter-maker')],
  edges: [{ id: 'counter-flow', source: 'counter-maker', target: 'declared' }],
}));
check('旧pool声明的角色高于拓扑猜测，迁移不改写可能需要用户调整的原配置',
  transportOf(legacyRoleOverTopology, 'declared').role === 'withdraw'
  && transportOf(legacyRoleOverTopology, 'declared').priority === 7
  && legacyRoleOverTopology.migration?.inferredTransportNodeIds.length === 0);
const hiddenConversions = read(document({
  version: CANVAS_FILE_SHARED_VERSION,
  nodes: ['conversion-input', 'conversion-output', 'self-recycle', 'bad-ratio', 'zero-output'].map((id) =>
    material(id, 'Water', { transport: { channel: 'blue' } })),
  edges: [
    { id: 'hidden-conversion', source: 'conversion-input', target: 'conversion-output', data: { driver: { ratio: 2 } } },
    { id: 'hidden-zero-output', source: 'conversion-input', target: 'zero-output', data: { driver: { ratio: 0 } } },
    { id: 'hidden-net-zero', source: 'self-recycle', target: 'self-recycle', data: { driver: { ratio: 1 } } },
    { id: 'hidden-invalid-ratio', source: 'bad-ratio', target: 'bad-ratio', data: { driver: { ratio: 'unknown' } } },
  ],
}));
check('相变等真实隐藏过程的源端消费与目标端生产也参与角色迁移',
  transportOf(hiddenConversions, 'conversion-input').role === 'withdraw'
  && transportOf(hiddenConversions, 'conversion-output').role === 'deposit');
check('隐藏过程净零双向、零产出和无效比例均不伪造单向角色',
  ['self-recycle', 'zero-output', 'bad-ratio'].every((id) => transportOf(hiddenConversions, id).role === undefined));

console.log(failures === 0 ? '\n画布文档边界校验全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
