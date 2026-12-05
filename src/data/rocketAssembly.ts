import { rocketModuleById } from './rocketCatalog';
import type { RocketModuleInstance } from './rocketModel';

/** Editor ordering, bottom to top. Keep every instance and the relative order
 * within each group; malformed imported configurations remain diagnosable. */
export function orderRocketModules(modules: readonly RocketModuleInstance[]): RocketModuleInstance[] {
  const body: RocketModuleInstance[] = [];
  const top: RocketModuleInstance[] = [];
  for (const instance of modules) {
    (rocketModuleById.get(instance.moduleId)?.topOnly ? top : body).push(instance);
  }
  return [...body, ...top];
}

export function canMoveRocketModule(
  modules: readonly RocketModuleInstance[], instanceId: string, direction: 'up' | 'down',
): boolean {
  const from = modules.findIndex((module) => module.instanceId === instanceId);
  const neighbor = modules[from + (direction === 'up' ? 1 : -1)];
  return from >= 0 && !!neighbor
    && !rocketModuleById.get(modules[from]!.moduleId)?.topOnly
    && !rocketModuleById.get(neighbor.moduleId)?.topOnly;
}
