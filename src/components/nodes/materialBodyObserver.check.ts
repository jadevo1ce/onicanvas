// 共享主体监听回归：pnpm exec tsx src/components/nodes/materialBodyObserver.check.ts
import { observeMaterialBody } from './materialBodyObserver';

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};
const sameIds = (actual: string[] | undefined, expected: string[]) => (
  JSON.stringify(actual) === JSON.stringify(expected)
);

const instances: MockResizeObserver[] = [];
class MockResizeObserver implements ResizeObserver {
  readonly observed = new Set<Element>();
  readonly unobserved: Element[] = [];
  disconnects = 0;

  constructor(private readonly callback: ResizeObserverCallback) {
    instances.push(this);
  }

  observe(target: Element) {
    this.observed.add(target);
  }

  unobserve(target: Element) {
    this.observed.delete(target);
    this.unobserved.push(target);
  }

  disconnect() {
    this.observed.clear();
    this.disconnects += 1;
  }

  // Deliver even unobserved targets to simulate already queued native notifications.
  deliver(...targets: Element[]) {
    this.callback(targets.map((target) => ({ target }) as ResizeObserverEntry), this);
  }
}

const originalObserver = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  writable: true,
  value: MockResizeObserver,
});

try {
  // Functions mirror useStoreApi().getState: shared within a provider, distinct across providers.
  const rootScope = () => undefined;
  const previewScope = () => undefined;
  const element = (name: string) => ({ name }) as unknown as HTMLDivElement;
  const first = element('first');
  const second = element('second');
  const sameNode = element('same-node');
  const preview = element('preview');
  const unknown = element('unknown');
  const rootCalls: string[][] = [];
  const previewCalls: string[][] = [];
  const rootRefresh = (ids: string[]) => { rootCalls.push(ids); };
  const stopFirst = observeMaterialBody(rootScope, first, 'a', rootRefresh);
  const stopSecond = observeMaterialBody(rootScope, second, 'b', rootRefresh);
  const stopSameNode = observeMaterialBody(rootScope, sameNode, 'a', rootRefresh);
  const rootObserver = instances[0];

  check('同一 provider 的多个主体共享一个 ResizeObserver，挂载不逐节点强制刷新',
    instances.length === 1 && rootObserver.observed.size === 3 && rootCalls.length === 0);
  rootObserver.deliver(first, second, first, sameNode);
  check('首次原生通知完整保留，一批重复 entry/同名节点只公开刷新一次',
    rootCalls.length === 1 && sameIds(rootCalls[0], ['a', 'b']));
  rootObserver.deliver(second);
  check('后续主体变化继续按当前通知批次刷新，不跳过已见元素',
    rootCalls.length === 2 && sameIds(rootCalls[1], ['b']));

  const stopPreview = observeMaterialBody(previewScope, preview, 'a', (ids) => { previewCalls.push(ids); });
  const previewObserver = instances[1];
  previewObserver.deliver(first, preview);
  check('主图/预览按 getter 身份隔离，同名节点和跨 scope entry 不串用',
    instances.length === 2 && previewObserver !== rootObserver
    && previewCalls.length === 1 && sameIds(previewCalls[0], ['a']) && rootCalls.length === 2);

  stopFirst();
  rootObserver.deliver(first, preview, unknown);
  check('注销立即 unobserve；已注销、其它 provider 和未知元素的排队通知全部忽略',
    rootObserver.unobserved.length === 1 && rootObserver.unobserved[0] === first
    && rootObserver.disconnects === 0 && rootCalls.length === 2);
  rootObserver.deliver(first, second);
  check('混合通知批次只刷新仍注册的元素，并保持单次公开调用',
    rootCalls.length === 3 && sameIds(rootCalls[2], ['b']));
  stopFirst();
  check('重复 cleanup 幂等，不会重复 unobserve 或影响其它注册',
    rootObserver.unobserved.length === 1 && rootObserver.observed.size === 2);

  stopSecond();
  stopSameNode();
  rootObserver.deliver(first, second, sameNode);
  check('最后一个主体注销后 disconnect，旧观察器的排队通知不会再刷新',
    rootObserver.unobserved.length === 3 && rootObserver.disconnects === 1
    && rootObserver.observed.size === 0 && rootCalls.length === 3);
  previewObserver.deliver(preview);
  check('清理主图不会断开预览观察器或丢失预览通知',
    previewObserver.disconnects === 0 && previewCalls.length === 2);

  const replacementElement = element('replacement');
  const replacementCalls: string[][] = [];
  const stopOldEffect = observeMaterialBody(rootScope, replacementElement, 'old', rootRefresh);
  const freshObserver = instances[2];
  check('完全注销会删除 scope 记录，同一 provider 再挂载创建新观察器',
    instances.length === 3 && freshObserver !== rootObserver);
  freshObserver.deliver(replacementElement);
  check('重新挂载的首次通知仍刷新，兼容 HMR/StrictMode 生命周期',
    rootCalls.length === 4 && sameIds(rootCalls[3], ['old']));

  const stopNewEffect = observeMaterialBody(rootScope, replacementElement, 'new', (ids) => {
    replacementCalls.push(ids);
  });
  stopOldEffect();
  freshObserver.deliver(replacementElement);
  check('旧 effect cleanup 不会删掉同一元素的新注册，新回调收到最新 node id',
    instances.length === 3 && freshObserver.unobserved.length === 0
    && replacementCalls.length === 1 && sameIds(replacementCalls[0], ['new'])
    && rootCalls.length === 4);
  stopNewEffect();
  stopPreview();
  freshObserver.deliver(replacementElement);
  previewObserver.deliver(preview);
  check('新旧 scope 均能完整清理，注销后的回调不再产生公开刷新',
    freshObserver.disconnects === 1 && freshObserver.unobserved.length === 1
    && previewObserver.disconnects === 1
    && replacementCalls.length === 1 && previewCalls.length === 2);
} finally {
  if (originalObserver) Object.defineProperty(globalThis, 'ResizeObserver', originalObserver);
  else Reflect.deleteProperty(globalThis, 'ResizeObserver');
}

console.log(failures === 0
  ? '\n物质主体共享 ResizeObserver 回归全部通过 ✅'
  : `\n物质主体共享 ResizeObserver 回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
