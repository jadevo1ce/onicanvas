// Every declared material capability must compile and survive the real store
// placement path. This catches drift between provider ports, adapter configs,
// graph reconciliation, and persisted evidence keys.
import { effectiveItemMaterialBinding } from '../../data/itemPhaseModel';
import { processes } from '../../data/processes';
import { useStore } from '../../store';
import type { MaterialNodeData } from '../../types';
import { edgeCalculationEvidenceRef } from '../integration/graphEvidence';
import { builtInCalculationProviders } from '../providers/registry';
import { catalogProviderConfig, processIdentity } from '../providers/processConfig';
import {
  clearMaterialCapabilityIndexForChecks,
  materialPlacementIntents,
  type MaterialPlacementIntent,
} from './materialCapabilities';

type Declaration = Readonly<{
  intentId: string;
  materialId: string;
  direction: 'input' | 'output';
}>;

const declarations: Declaration[] = [];
for (const process of processes) {
  if (process.canvasMode === 'driver') continue;
  const provider = builtInCalculationProviders.get(process.calculation.providerId);
  const capabilities = provider.capabilities?.(
    processIdentity(process),
    catalogProviderConfig(process),
  ) ?? [];
  for (const capability of capabilities) {
    if (capability.visibility === 'hidden') continue;
    capability.expose.forEach((selector, selectorIndex) => declarations.push(Object.freeze({
      intentId: [
        process.id,
        capability.capabilityId,
        selector.direction,
        selector.materialId,
        selectorIndex,
      ].join('::'),
      materialId: selector.materialId,
      direction: selector.direction,
    })));
  }
}

clearMaterialCapabilityIndexForChecks();
let compiled = 0;
let placed = 0;
const failures: Array<Readonly<Record<string, unknown>>> = [];
const state = () => useStore.getState();

function locateIntent(declaration: Declaration): MaterialPlacementIntent | undefined {
  return materialPlacementIntents(declaration.materialId, declaration.direction)
    .find((intent) => intent.intentId === declaration.intentId);
}

for (const declaration of declarations) {
  const intent = locateIntent(declaration);
  if (!intent) {
    failures.push({ ...declaration, stage: 'compile' });
    continue;
  }
  compiled += 1;

  state().resetCanvas();
  const materialNodeId = state().addMaterialNode(declaration.materialId, { x: 0, y: 0 });
  const processNodeId = state().addMaterialPlacementIntent(materialNodeId, intent);
  const edge = state().edges.find((candidate) => (
    declaration.direction === 'output'
      ? candidate.source === processNodeId && candidate.target === materialNodeId
      : candidate.source === materialNodeId && candidate.target === processNodeId
  ));
  const evidence = edge ? edgeCalculationEvidenceRef(edge) : undefined;
  const materialNode = state().nodes.find((node) => (
    node.id === materialNodeId && node.data.kind === 'material'
  ));
  const itemMaterial = materialNode?.data.kind === 'material'
    ? effectiveItemMaterialBinding(
      declaration.materialId,
      (materialNode.data as MaterialNodeData).itemMaterial,
    )
    : undefined;
  const itemMaterialOk = !intent.anchor.itemMaterial
    || itemMaterial?.primaryElementId === intent.anchor.itemMaterial.primaryElementId;
  const ok = (
    !!processNodeId
    && !!edge
    && !(edge.data as { pending?: boolean } | undefined)?.pending
    && evidence?.providerId === intent.providerId
    && evidence.portKey === intent.anchor.portKey
    && itemMaterialOk
    && state().edges.every((candidate) => (
      !(candidate.data as { pending?: boolean } | undefined)?.pending
    ))
  );
  if (ok) {
    placed += 1;
  } else {
    failures.push({
      ...declaration,
      stage: 'place',
      providerId: intent.providerId,
      capabilityId: intent.capabilityId,
      processNodeId,
      notice: state().notice,
      edgePending: (edge?.data as { pending?: boolean } | undefined)?.pending,
      evidence,
      expectedPortKey: intent.anchor.portKey,
      expectedItemMaterial: intent.anchor.itemMaterial,
      actualItemMaterial: itemMaterial,
    });
  }
}

const ok = (
  declarations.length > 0
  && compiled === declarations.length
  && placed === declarations.length
  && failures.length === 0
);
console.log(`${ok ? '✅' : '❌'} 全部 Material capability 均可编译并原子落图`);
console.log(`   declared=${declarations.length}, compiled=${compiled}, placed=${placed}, failures=${failures.length}`);
if (!ok) console.log(JSON.stringify(failures.slice(0, 30), null, 2));
process.exit(ok ? 0 : 1);
