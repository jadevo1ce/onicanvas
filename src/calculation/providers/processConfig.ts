import type { Process, ProcPort } from '../../data/processes';
import { DEFAULT_CRITTER_CONFIG } from '../../data/critterModel';
import type { ProcessNodeData } from '../../types';
import type { ProcessIdentity } from '../runtime';

export type CatalogProcessSnapshot = Readonly<{
  identity: ProcessIdentity;
  inputs: readonly ProcPort[];
  outputs: readonly ProcPort[];
  continuous: boolean;
}>;

export type CatalogProviderConfig = Readonly<{
  process: CatalogProcessSnapshot;
  nodeData: ProcessNodeData;
  /** Flattened aliases let domain Providers normalize without importing Process. */
  critterId: string;
  critter?: ProcessNodeData['critter'];
}>;

export function processIdentity(process: Process): ProcessIdentity {
  return Object.freeze({
    processId: process.id,
    kind: process.kind,
    entityId: process.entityId,
    entityName: process.entityName,
    unitLabel: process.unitLabel,
    ...(process.scaleBasis ? { scaleBasis: process.scaleBasis } : {}),
  });
}

export function catalogProviderConfig(process: Process, nodeData?: Partial<ProcessNodeData>): CatalogProviderConfig {
  const critterPrefix = `c:${process.entityId}:`;
  const catalogFoodId = process.kind === 'critter' && process.id.startsWith(critterPrefix)
    ? process.id.slice(critterPrefix.length)
    : undefined;
  const catalogCritter = process.kind === 'critter' && !nodeData?.critter
      ? {
        ...DEFAULT_CRITTER_CONFIG,
        ...(catalogFoodId ? { foodIds: [catalogFoodId] } : {}),
      }
    : undefined;
  const completeNodeData: ProcessNodeData = Object.freeze({
    kind: 'process',
    processId: process.id,
    recipeIds: [process.id],
    ...(catalogCritter ? { critter: Object.freeze(catalogCritter) } : {}),
    ...nodeData,
  });
  return Object.freeze({
    process: Object.freeze({
      identity: processIdentity(process),
      inputs: Object.freeze(process.inputs.map((port) => Object.freeze({ ...port }))),
      outputs: Object.freeze(process.outputs.map((port) => Object.freeze({ ...port }))),
      continuous: process.continuous,
    }),
    nodeData: completeNodeData,
    critterId: process.entityId,
    ...(completeNodeData.critter ? { critter: completeNodeData.critter } : {}),
  });
}
