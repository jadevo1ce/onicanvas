import type { Process } from '../../data/processes';
import { processNodeDisplayName } from '../../data/testNodes';
import type { SupportedLocale } from '../../i18n';
import { localizedProcessTitle, officialGameName } from '../../i18n/game';
import type { ProcessNodeData } from '../../types';

type FoldMemberProcess = Pick<
  Process,
  'id' | 'kind' | 'name' | 'entityId' | 'entityName' | 'inputs' | 'outputs'
>;

/**
 * Build the default name of a folded process from stable catalog identities.
 *
 * Transition titles are composites rather than official entity names, so the
 * English presentation is reconstructed from their stable material ports.
 * User-authored test-driver names are deliberately returned unchanged.
 */
export function localizedFoldMemberName(
  data: ProcessNodeData,
  process: FoldMemberProcess | undefined,
  locale: SupportedLocale,
): string {
  const currentName = processNodeDisplayName(data, process);
  if (!process || locale !== 'en' || data.testDriver) return currentName;

  if (process.kind === 'transition') {
    const sourceId = process.inputs[0]?.materialId;
    const destinationId = process.outputs[0]?.materialId;
    const sourceName = sourceId ? officialGameName(sourceId, { locale }) : null;
    const destinationName = destinationId ? officialGameName(destinationId, { locale }) : null;
    if (sourceName && destinationName) return `${sourceName} → ${destinationName}`;
  }

  return localizedProcessTitle(process, currentName, { locale });
}
