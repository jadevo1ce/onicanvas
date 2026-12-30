export type PersistenceStorageFailure = Readonly<{
  reason: 'storage' | 'conflict';
  message: string;
  occurredAt: number;
}>;

type Listener = (failure: PersistenceStorageFailure) => void;

let latestFailure: PersistenceStorageFailure | null = null;
const listeners = new Set<Listener>();

export function reportPersistenceStorageFailure(error: unknown, reason: PersistenceStorageFailure['reason'] = 'storage'): void {
  const detail = error instanceof Error ? error.message : String(error);
  latestFailure = {
    reason,
    message: `本地存储写入失败，本次修改仅保留在当前页面内存中${detail ? `：${detail}` : ''}`,
    occurredAt: Date.now(),
  };
  for (const listener of listeners) listener(latestFailure);
}

export function getPersistenceStorageFailure(): PersistenceStorageFailure | null {
  return latestFailure;
}

export function subscribePersistenceStorageFailure(listener: Listener): () => void {
  listeners.add(listener);
  // 启动恢复可能早于 React effect 注册订阅；立即回放，避免内存降级无提示。
  if (latestFailure) listener(latestFailure);
  return () => listeners.delete(listener);
}
