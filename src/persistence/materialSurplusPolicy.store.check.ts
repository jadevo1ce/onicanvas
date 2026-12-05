import { CANVAS_PERSIST_KEY } from './canvasStorageKey';
import { CANVAS_FILE_FORMAT, CANVAS_FILE_VERSION, CANVAS_PERSIST_VERSION } from './canvasDocument';
import { compileSystemGraph } from '../systems/systemGraph';

const storage = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
};
(globalThis as { window?: unknown }).window = { localStorage };
(globalThis as { localStorage?: unknown }).localStorage = localStorage;
const { useStore, consumePersistenceHydrationError } = await import('../store');
const check = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
  console.log(`✅ ${message}`);
};
const material = (id: string, settlement: 'normal' | 'breakpoint' | 'all') => ({
  id, type: 'material', position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: 'Water', settlement,
    externalPort: { mode: 'pin', value: 10 } },
});
const canvas = {
  format: CANVAS_FILE_FORMAT, version: CANVAS_FILE_VERSION,
  nodes: [material('root-hold', 'normal'), {
    id: 'outer', type: 'system', position: { x: 20, y: 0 },
    data: { kind: 'system', name: 'outer', implementation: {
      nodes: [material('nested-hold', 'breakpoint'), {
        id: 'inner', type: 'system', position: { x: 30, y: 0 },
        data: { kind: 'system', name: 'inner', implementation: {
          nodes: [material('deep-all', 'all')], edges: [], ports: [],
        } },
      }], edges: [], ports: [],
    } },
  }], edges: [], moduleLabels: {},
};
const configuredMaterials = () => compileSystemGraph(useStore.getState().sourceGraph).nodes
  .flatMap((node) => node.data.kind === 'material' ? [{
    id: node.id, policy: node.data.settlement, externalPort: node.data.externalPort,
  }] : []).sort((left, right) => left.id.localeCompare(right.id));

useStore.getState().setAutoSolve(false);
useStore.getState().importCanvas(JSON.stringify(canvas));
const expected = configuredMaterials();
check(expected.length === 3 && expected.map((entry) => entry.policy).sort().join(',') === 'all,breakpoint,normal',
  '根层、子系统、嵌套子系统均恢复各自的余量方式');
const raw = storage.get(CANVAS_PERSIST_KEY);
check(!!raw && JSON.parse(raw).version === CANVAS_PERSIST_VERSION, '余量方式使用当前缓存版本保存');

useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });
storage.set(CANVAS_PERSIST_KEY, raw!);
await useStore.persist.rehydrate();
check(consumePersistenceHydrationError() == null, '含嵌套余量方式的缓存正常恢复');
check(JSON.stringify(configuredMaterials()) === JSON.stringify(expected),
  '缓存刷新完整保留 normal/breakpoint/all 与原数量条件');

const exported = useStore.getState().exportCanvas();
useStore.getState().importCanvas(exported);
check(JSON.stringify(configuredMaterials()) === JSON.stringify(expected),
  '文件导出再导入完整保留嵌套余量方式');

// Retired rules migrate once through both source files and old browser caches.
const retired = structuredClone(canvas);
retired.version = 14;
(retired.nodes[0].data as unknown as { surplusPolicy: string }).surplusPolicy = 'use';
useStore.getState().importCanvas(JSON.stringify(retired));
check(configuredMaterials().every((entry) => ['normal', 'breakpoint', 'all'].includes(entry.policy!)),
  '旧v14继续利用不覆盖明确的节点设置');
check(useStore.getState().notice?.includes('全部处理') === true, '导入旧继续利用后说明替代操作');
const legacyCache = JSON.parse(storage.get(CANVAS_PERSIST_KEY)!);
legacyCache.version = 15;
legacyCache.state.nodes[0].data.surplusPolicy = 'use';
storage.set(CANVAS_PERSIST_KEY, JSON.stringify(legacyCache));
await useStore.persist.rehydrate();
check(consumePersistenceHydrationError() == null && configuredMaterials().every((entry) => entry.policy !== ('use' as string)),
  '旧v15缓存中已退休的继续利用不被重新激活');
check(configuredMaterials().every((entry) => entry.externalPort?.mode === 'pin' && entry.externalPort.value === 10),
  '迁移不会更改任何已填需求数量');
