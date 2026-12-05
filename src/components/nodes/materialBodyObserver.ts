type MaterialBodyRegistration = {
  nodeId: string;
  refresh: (ids: string[]) => void;
};

type MaterialBodyObserver = {
  observer: ResizeObserver;
  registrations: Map<Element, MaterialBodyRegistration>;
};

// The stable store getter identifies one ReactFlowProvider, including nested previews.
const observers = new WeakMap<object, MaterialBodyObserver>();

/** Batch body measurements through the provider's public updateNodeInternals(ids) API. */
export function observeMaterialBody(
  scope: object,
  element: HTMLDivElement,
  nodeId: string,
  refresh: (ids: string[]) => void,
): () => void {
  let shared = observers.get(scope);
  if (!shared) {
    const registrations = new Map<Element, MaterialBodyRegistration>();
    const observer = new ResizeObserver((entries) => {
      const ids = new Set<string>();
      let batchRefresh: MaterialBodyRegistration['refresh'] | undefined;
      for (const entry of entries) {
        const registration = registrations.get(entry.target);
        if (!registration) continue; // Unobserved targets may still have queued notifications.
        ids.add(registration.nodeId);
        batchRefresh ??= registration.refresh;
      }
      // Keep the first native notification: initial mounts and HMR need fresh handle bounds.
      // Every registration in this scope refreshes the same provider; one public call suffices.
      if (ids.size > 0) batchRefresh?.([...ids]);
    });
    shared = { observer, registrations };
    observers.set(scope, shared);
  }

  const registration = { nodeId, refresh };
  shared.registrations.set(element, registration);
  shared.observer.observe(element);

  return () => {
    // An older effect's cleanup must not remove a replacement registration for this element.
    if (shared.registrations.get(element) !== registration) return;
    shared.registrations.delete(element);
    shared.observer.unobserve(element);
    if (shared.registrations.size === 0) {
      shared.observer.disconnect();
      observers.delete(scope);
    }
  };
}
