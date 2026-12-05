import type { ManualWorkConfig } from '../types';
import type { Process } from './processes';

type AutomaticBatchRecipe = Pick<Process, 'id' | 'entityId' | 'batchSeconds'>;
type SupportKind = 'forge' | 'workshop';

export function automaticBatchSupportForEntity(entityId?: string): SupportKind | undefined {
  switch (entityId) {
    case 'Kiln':
    case 'UraniumCentrifuge': return 'forge';
    case 'RubberMaker': return 'workshop';
    default: return undefined;
  }
}

export function automaticBatchSupportOf(process: AutomaticBatchRecipe): SupportKind | undefined {
  if (process.batchSeconds !== 40 || !process.id.startsWith(`cr:${process.entityId}_`)) return undefined;
  return automaticBatchSupportForEntity(process.entityId);
}

export function automaticBatchDurationFactor(process: AutomaticBatchRecipe, config?: Partial<ManualWorkConfig>): number {
  return config?.fabricatorSupport === true && automaticBatchSupportOf(process) ? 0.85 : 1;
}
