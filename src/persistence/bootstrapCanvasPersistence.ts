import { createJSONStorage, type StateStorage } from 'zustand/middleware';
import { readCanvasCache } from './canvasStorageKey';
import { EMPTY_SOLVER_TRACE, useStore, consumePersistenceHydrationError } from '../store';
import {
  CANVAS_PERSIST_KEY,
  CanvasDocumentError,
  inspectPersistedEnvelope,
} from './canvasDocument';

export type PersistenceBootstrapResult = Readonly<{
  recovered: boolean;
  reason?: string;
  cachePreserved?: boolean;
  newerVersion?: number;
  pausedExperiment?: boolean;
}>;

let bootstrapPromise: Promise<PersistenceBootstrapResult> | null = null;
const OBSOLETE_CANVAS_STORAGE_KEYS = ['oni-canvas-recovery'] as const;

const emptyState = () => ({
  nodes: [],
  edges: [],
  moduleLabels: {},
  userSystemTemplates: [],
  balance: [],
  poolBalance: [],
  poolPorts: [],
  solveTrace: EMPTY_SOLVER_TRACE,
  conflict: null,
  diagnostics: [],
  undetermined: [],
  solveDirty: false,
  solveStatus: 'idle' as const,
  solveIncomplete: null,
  previewGroup: null,
  inspectedEdge: null,
});

function browserStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

type StorePersistStorage = NonNullable<ReturnType<typeof useStore.persist.getOptions>['storage']>;

function memoryPersistStorage(): StorePersistStorage | undefined {
  const values = new Map<string, string>();
  const storage: StateStorage = {
    getItem: (name) => values.get(name) ?? null,
    setItem: (name, value) => { values.set(name, value); },
    removeItem: (name) => { values.delete(name); },
  };
  return createJSONStorage(() => storage) as StorePersistStorage | undefined;
}

/**
 * 删除当前活动缓存。过旧的版本或损坏数据没有迁移、归档和恢复路径；
 * 更新版本的缓存单独保留，不能因程序回退而清除用户画布。
 * 启动门只负责阻止它进入 store，随后从可渲染的空状态继续。
 */
export function clearActiveCanvasCache(rejected?: string): boolean {
  const storage = browserStorage();
  if (!storage) return true;
  try {
    if (rejected === undefined) storage.removeItem(CANVAS_PERSIST_KEY);
    else {
      // A stale validation failure must not clear another page's newer
      // document. Clear the adapter's observed value along with the slot.
      const current = storage.getItem(CANVAS_PERSIST_KEY);
      if (current !== null && current !== rejected) return false;
      useStore.persist.clearStorage();
    }
    return storage.getItem(CANVAS_PERSIST_KEY) == null;
  } catch (error) {
    console.error('[persist] 无法清除活动画布缓存:', error);
    return false;
  }
}

function clearObsoleteCanvasStorage(storage: Storage | null): void {
  if (!storage) return;
  for (const key of OBSOLETE_CANVAS_STORAGE_KEYS) {
    try {
      storage.removeItem(key);
    } catch (error) {
      // 旧开发数据清理失败不能阻止当前画布启动，也不会重新启用任何恢复路径。
      console.warn(`[persist] 无法清理废弃的本地数据 ${key}:`, error);
    }
  }
}

async function hydrateEmptyCanvas(reason: string, raw: string | null): Promise<PersistenceBootstrapResult> {
  const cleared = raw == null || clearActiveCanvasCache(raw);
  if (!cleared) {
    // 浏览器拒绝清除时也不能让坏数据进入 store；本次会话完全脱离主存储。
    const memory = memoryPersistStorage();
    if (memory) useStore.persist.setOptions({ storage: memory });
  }
  useStore.setState(emptyState());
  consumePersistenceHydrationError();
  try {
    await useStore.persist.rehydrate();
  } catch (error) {
    console.error('[persist] 空画布恢复仍失败，已切换为纯内存状态:', error);
  }
  const fallbackError = consumePersistenceHydrationError();
  if (fallbackError || !useStore.persist.hasHydrated()) {
    console.error('[persist] 空画布 hydrate 未完成，已保持纯内存空画布:', fallbackError);
    const memory = memoryPersistStorage();
    if (memory) useStore.persist.setOptions({ storage: memory });
    useStore.setState(emptyState());
  }
  return {
    recovered: true,
    ...(!cleared ? { cachePreserved: true } : {}),
    reason: cleared
      ? `${reason}，已清除缓存并使用空白画布`
      : `${reason}；缓存已更改或无法清除，本次已使用内存空白画布`,
  };
}

async function runBootstrap(): Promise<PersistenceBootstrapResult> {
  const storage = browserStorage();
  clearObsoleteCanvasStorage(storage);
  let raw: string | null = null;
  try {
    raw = storage ? readCanvasCache(storage) : null;
  } catch (error) {
    console.error('[persist] 无法读取浏览器存储，已切换为内存存储:', error);
    const memory = memoryPersistStorage();
    if (memory) useStore.persist.setOptions({ storage: memory });
    await useStore.persist.rehydrate();
    return { recovered: true, reason: '浏览器禁止读写本地存储，本次改动仅保留在内存中' };
  }

  const inspection = inspectPersistedEnvelope(raw);
  if (!inspection.ok && inspection.newerVersion != null) {
    // Downgrading code does not downgrade a saved document. Keep its exact bytes
    // and detach writes before exposing an editable empty canvas in this session.
    const memory = memoryPersistStorage();
    if (memory) useStore.persist.setOptions({ storage: memory });
    useStore.setState(emptyState());
    consumePersistenceHydrationError();
    await useStore.persist.rehydrate();
    return { recovered: true, cachePreserved: true, newerVersion: inspection.newerVersion,
      reason: '本地画布由更新版本保存，原存档已保留；请使用更新版本打开。本次改动仅保留在内存中' };
  }
  if (!inspection.ok) return hydrateEmptyCanvas(inspection.reason, inspection.raw);

  consumePersistenceHydrationError();
  await useStore.persist.rehydrate();
  const hydrationError = consumePersistenceHydrationError();
  if (hydrationError || !useStore.persist.hasHydrated()) {
    if (hydrationError instanceof CanvasDocumentError && hydrationError.code === 'unsupported-quantity-reference') {
      // Pausing an experiment does not invalidate its saved graph. Keep the
      // exact archive and detach writes before exposing the fallback canvas.
      const memory = memoryPersistStorage();
      if (memory) useStore.persist.setOptions({ storage: memory });
      useStore.setState(emptyState());
      consumePersistenceHydrationError();
      await useStore.persist.rehydrate();
      return { recovered: true, cachePreserved: true, pausedExperiment: true,
        reason: '此存档含已暂停的数量关联实验，原存档已保留；请在实验分支解除关联后再打开。本次改动仅保留在内存中' };
    }
    // A runtime failure (including a partial development reload) is not evidence
    // that the user's saved graph is invalid. Detach storage before resetting state.
    if (!(hydrationError instanceof CanvasDocumentError)) return recoverUnexpectedBootstrapFailure(hydrationError);
    console.error('[persist] 本地画布恢复失败，已清除并回退为空白画布:', hydrationError);
    return hydrateEmptyCanvas('本地画布数据无法通过当前版本校验', raw);
  }
  // Even a same-schema snapshot from the legacy key needs its own durable slot
  // before an already-open older page can replace that legacy value.
  if (raw != null) useStore.setState({});
  return { recovered: false };
}

async function recoverUnexpectedBootstrapFailure(error: unknown): Promise<PersistenceBootstrapResult> {
  console.error('[persist] 画布启动发生意外错误，已保留原缓存并切换为内存空画布:', error);
  const memory = memoryPersistStorage();
  if (memory) useStore.persist.setOptions({ storage: memory });
  consumePersistenceHydrationError();
  useStore.setState(emptyState());
  return {
    recovered: true,
    cachePreserved: true,
    reason: '画布启动发生意外错误，原缓存已保留，本次改动仅保留在内存中',
  };
}

export function bootstrapCanvasPersistence(): Promise<PersistenceBootstrapResult> {
  bootstrapPromise ??= runBootstrap().catch(recoverUnexpectedBootstrapFailure);
  return bootstrapPromise;
}
