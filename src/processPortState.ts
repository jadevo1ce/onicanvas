import type { IgnoredProcessPort, ProcessNodeData } from './types';
import { itemMaterialIdentityKey } from './data/itemPhaseModel';

export function processPortKey(port: IgnoredProcessPort): string {
  return `${port.direction}:${itemMaterialIdentityKey(port.materialId, port.itemMaterial)}`;
}

export function isProcessPortIgnored(data: Pick<ProcessNodeData, 'ignoredPorts'>, port: IgnoredProcessPort): boolean {
  return data.ignoredPorts?.some((ignored) => ignored.direction === port.direction
    && ignored.materialId === port.materialId
    && (!ignored.itemMaterial || !port.itemMaterial
      || ignored.itemMaterial.primaryElementId === port.itemMaterial.primaryElementId)) ?? false;
}
