import { CANVAS_PERSIST_KEY } from './canvasStorageKey';
// 启动门故障路径回归：当前版本 envelope 内含深层坏数据，且浏览器拒绝删除缓存。
// 结果必须是可操作的内存空画布；坏缓存既不能进入 store，也不能被新状态覆盖。

const values = new Map<string, string>();
const { CANVAS_PERSIST_VERSION } = await import('./canvasDocument');
const invalidRaw = JSON.stringify({
  state: { nodes: 'not-an-array', edges: [] },
  version: CANVAS_PERSIST_VERSION,
});
values.set(CANVAS_PERSIST_KEY, invalidRaw);

const shim = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: () => { throw new Error('simulated remove denial'); },
  clear: () => values.clear(),
  key: (index: number) => [...values.keys()][index] ?? null,
  get length() { return values.size; },
};
(globalThis as { window?: unknown }).window = { localStorage: shim };
(globalThis as { localStorage?: unknown }).localStorage = shim;

const { useStore } = await import('../store');
const { bootstrapCanvasPersistence } = await import('./bootstrapCanvasPersistence');

let fails = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) fails++;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};

const result = await bootstrapCanvasPersistence();
check('深层坏缓存不会让启动门抛错', result.recovered);
check('清除被拒绝时明确进入内存模式', result.reason?.includes('内存空白画布') === true);
check('坏缓存没有进入可渲染状态', useStore.getState().nodes.length === 0 && useStore.getState().edges.length === 0);
check('浏览器中的坏缓存未被误写覆盖', values.get(CANVAS_PERSIST_KEY) === invalidRaw);

useStore.getState().addMaterialNode('Water', { x: 0, y: 0 });
check('后续操作可在内存画布继续', useStore.getState().nodes.length === 1);
check('内存操作不会触碰被拒绝的主存储', values.get(CANVAS_PERSIST_KEY) === invalidRaw);

console.log(fails === 0 ? '\n启动门故障路径全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
