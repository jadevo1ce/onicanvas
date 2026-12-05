import { canMoveRocketModule, orderRocketModules } from '../../data/rocketAssembly';
import { createRocketModuleInstance, type RocketModuleInstance } from '../../data/rocketModel';

/** New body modules go below the top modules, regardless of the input order. */
export function appendRocketModule(
  modules: readonly RocketModuleInstance[], moduleId: string, instanceId?: string,
): RocketModuleInstance[] {
  const usedIds = new Set(modules.map((module) => module.instanceId));
  let sequence = 1;
  while (usedIds.has(`module-${moduleId}-${sequence}`)) sequence += 1;
  const added = createRocketModuleInstance(moduleId, instanceId ?? `module-${moduleId}-${sequence}`);
  return orderRocketModules([...modules, added]);
}

/** Move using visual direction without regenerating instance identities or inventory values. */
export function moveRocketModule(
  modules: readonly RocketModuleInstance[], instanceId: string, direction: 'up' | 'down',
): RocketModuleInstance[] {
  const next = orderRocketModules(modules);
  if (!canMoveRocketModule(next, instanceId, direction)) return next;
  const from = next.findIndex((module) => module.instanceId === instanceId);
  const to = from + (direction === 'up' ? 1 : -1);
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export function patchRocketModuleLoad(
  modules: readonly RocketModuleInstance[], instanceId: string, loadAmount: number,
): RocketModuleInstance[] {
  return modules.map((module) => module.instanceId === instanceId ? { ...module, loadAmount } : module);
}
