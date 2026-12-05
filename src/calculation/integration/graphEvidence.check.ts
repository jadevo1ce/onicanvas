import type { Edge, Node } from '@xyflow/react';
import { DEFAULT_CRITTER_CONFIG } from '../../data/critterModel';
import { processById } from '../../data/processes';
import { MIMIKA_TENDING_ID, SWEETLE_TENDING_ID } from '../../data/virtualResources';
import { useStore } from '../../store';
import type { AppNodeData, MaterialNodeData, ProcessNodeData } from '../../types';
import {
  bindCalculationEvidenceRefs,
  bindMissingCalculationEvidenceRefs,
  edgeCalculationEvidenceRef,
  resolveGraphPortEvidence,
} from './graphEvidence';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function materialId(nodes: readonly Node<AppNodeData>[], id: string): string | undefined {
  const node = nodes.find((candidate) => candidate.id === id);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
}

function processEdge(processNodeId: string, wanted: string, direction: 'input' | 'output'): Edge {
  const { nodes, edges } = useStore.getState();
  const edge = edges.find((candidate) => direction === 'input'
    ? candidate.target === processNodeId && materialId(nodes, candidate.source) === wanted
    : candidate.source === processNodeId && materialId(nodes, candidate.target) === wanted);
  if (!edge) throw new Error(`Missing ${direction}/${wanted}`);
  return edge;
}

useStore.getState().resetCanvas();
const critterNodeId = useStore.getState().addProcessNode('c:Squirrel:ForestTree', { x: 0, y: 0 });
useStore.getState().setCritterConfig(critterNodeId, { ...DEFAULT_CRITTER_CONFIG, happiness: 5 });
{
  const { nodes, edges } = useStore.getState();
  const storedEggEdge = processEdge(critterNodeId, 'SquirrelEgg', 'output');
  check('配置对账会自动把稳定引用写到新蛋边', edgeCalculationEvidenceRef(storedEggEdge)?.portKey
    === 'reproduction/output/SquirrelEgg/self-net');
  const bound = bindCalculationEvidenceRefs(nodes, edges, critterNodeId);
  const eggEdge = bound.find((candidate) => candidate.id === storedEggEdge.id)!;
  const ref = edgeCalculationEvidenceRef(eggEdge);
  check('蛋边只持久化稳定 Provider/版本/portKey 引用', !!ref
    && ref.providerId === 'critter'
    && ref.portKey === 'reproduction/output/SquirrelEgg/self-net'
    && !JSON.stringify(ref).includes('trace')
    && !JSON.stringify(ref).includes('0.189'), ref);
  const resolution = resolveGraphPortEvidence(nodes, eggEdge);
  check('稳定引用可回到同一个原生蛋端口', resolution.ok
    && resolution.port.playerValue.exact.kind === 'quantity'
    && resolution.bundle.evidence.evidence(resolution.port.playerValue.evidenceKey).kind === 'formula');

  const staleEdge: Edge = {
    ...eggEdge,
    data: {
      ...(eggEdge.data as object),
      calculationEvidence: { ...ref!, providerVersion: Math.max(1, ref!.providerVersion - 1) },
    },
  };
  const stale = resolveGraphPortEvidence(nodes, staleEdge);
  check('Provider 版本变化会把持久化引用标为 stale', !stale.ok
    && stale.state === 'stale'
    && stale.reason === 'version-mismatch', stale);

  const changedMaterialNodes = nodes.map((node) => node.id === eggEdge.target && node.data.kind === 'material'
    ? { ...node, data: { ...node.data, materialId: 'Meat' } as MaterialNodeData }
    : node);
  const changedMaterial = resolveGraphPortEvidence(changedMaterialNodes, eggEdge);
  check('持久化 portKey 仍会校验当前边的材料与方向', !changedMaterial.ok
    && changedMaterial.state === 'stale'
    && changedMaterial.reason === 'port-not-found', changedMaterial);

  const staleRef = edgeCalculationEvidenceRef(staleEdge)!;
  const preserved = bindMissingCalculationEvidenceRefs(nodes, edges.map((candidate) => (
    candidate.id === staleEdge.id ? staleEdge : candidate
  )));
  const reboundRef = edgeCalculationEvidenceRef(preserved.edges.find((candidate) => candidate.id === staleEdge.id)!);
  const reboundResolution = resolveGraphPortEvidence(nodes, preserved.edges.find((candidate) => candidate.id === staleEdge.id)!);
  check('加载迁移会安全重绑定语义未变化的旧 Provider 版本',
    reboundRef?.providerVersion === ref?.providerVersion
    && reboundRef?.providerVersion !== staleRef.providerVersion
    && reboundResolution.ok, { staleRef, reboundRef, reboundResolution });

  const incompatible = bindMissingCalculationEvidenceRefs(changedMaterialNodes, edges.map((candidate) => (
    candidate.id === staleEdge.id ? staleEdge : candidate
  )));
  const incompatibleRef = edgeCalculationEvidenceRef(incompatible.edges.find((candidate) => candidate.id === staleEdge.id)!);
  check('材料或方向不再匹配时不会静默重绑定旧引用',
    incompatibleRef?.providerVersion === staleRef.providerVersion);

  const futureVersionEdge: Edge = {
    ...eggEdge,
    data: {
      ...(eggEdge.data as object),
      calculationEvidence: { ...ref!, providerVersion: ref!.providerVersion + 1 },
    },
  };
  const futureVersion = bindMissingCalculationEvidenceRefs(nodes, edges.map((candidate) => (
    candidate.id === futureVersionEdge.id ? futureVersionEdge : candidate
  )));
  const preservedFutureVersion = edgeCalculationEvidenceRef(
    futureVersion.edges.find((candidate) => candidate.id === futureVersionEdge.id)!,
  );
  check('未来 Provider 版本不会被当前版本静默降级',
    preservedFutureVersion?.providerVersion === ref!.providerVersion + 1);

  const futureSchemaEdge: Edge = {
    ...eggEdge,
    data: {
      ...(eggEdge.data as object),
      calculationEvidence: { ...ref!, schemaVersion: 2 },
    },
  };
  const futureSchema = bindMissingCalculationEvidenceRefs(nodes, edges.map((candidate) => (
    candidate.id === futureSchemaEdge.id ? futureSchemaEdge : candidate
  )));
  const preservedFutureData = (
    futureSchema.edges.find((candidate) => candidate.id === futureSchemaEdge.id)?.data
  ) as { calculationEvidence?: { schemaVersion?: number } } | undefined;
  const preservedFutureValue = preservedFutureData?.calculationEvidence;
  const futureResolution = resolveGraphPortEvidence(nodes, futureSchemaEdge);
  check('未知引用 schema 在加载时保持原值并明确标为 stale', preservedFutureValue?.schemaVersion === 2
    && !futureResolution.ok
    && futureResolution.state === 'stale'
    && futureResolution.reason === 'invalid-reference', { preservedFutureValue, futureResolution });

  const strippedEdges = edges.map((candidate) => {
    const data = { ...(candidate.data as Record<string, unknown> | undefined) };
    delete data.calculationEvidence;
    return { ...candidate, data };
  });
  const group: Node<AppNodeData> = {
    id: 'evidence-fold', type: 'foldnode', position: { x: 0, y: 0 },
    data: {
      kind: 'group',
      name: '树鼠模块',
      subgraph: { nodes: [...nodes], edges: strippedEdges, boundaryNodeIds: [] },
    },
  };
  const nested = bindMissingCalculationEvidenceRefs([group], []);
  const nestedData = nested.nodes[0].data;
  const nestedEgg = nestedData.kind === 'group'
    ? nestedData.subgraph.edges.find((candidate) => candidate.id === eggEdge.id)
    : undefined;
  check('折叠图补引用时保存稳定 groupPath', edgeCalculationEvidenceRef(nestedEgg!)?.groupPath?.[0] === group.id);
}

useStore.getState().resetCanvas();
const pollinatedTreeId = useStore.getState().addProcessNode('p:ForestTree', { x: 0, y: 0 });
useStore.getState().setPlantConfig(pollinatedTreeId, {
  wild: false,
  mutation: null,
  pollination: 'mimika',
});
{
  const { nodes } = useStore.getState();
  const tending = processEdge(pollinatedTreeId, MIMIKA_TENDING_ID, 'input');
  const resolution = resolveGraphPortEvidence(nodes, tending);
  check('拟蛾照料普通物质边会写入稳定引用',
    !(tending.data as { link?: boolean } | undefined)?.link
    && edgeCalculationEvidenceRef(tending)?.portKey === `plant/input/${MIMIKA_TENDING_ID}/material/2`
    && resolution.ok
    && resolution.port.role === 'material');
}

useStore.getState().setPlantConfig(pollinatedTreeId, {
  wild: false,
  mutation: null,
  pollination: 'sweetle',
});
{
  const { nodes, edges } = useStore.getState();
  const tending = processEdge(pollinatedTreeId, SWEETLE_TENDING_ID, 'input');
  const rebound = bindCalculationEvidenceRefs(nodes, edges, pollinatedTreeId)
    .find((edge) => edge.id === tending.id);
  check('切换照料来源仍生成普通物质边及稳定证据',
    !!rebound
    && !(rebound.data as { pollLink?: boolean; link?: boolean } | undefined)?.pollLink
    && !(rebound.data as { pollLink?: boolean; link?: boolean } | undefined)?.link
    && edgeCalculationEvidenceRef(rebound)?.portKey === `plant/input/${SWEETLE_TENDING_ID}/material/2`);
}

// 用户截图回归：植物 Provider 升级后，米虱木泥土输入的端口语义未变，
// 载入时应从旧版本引用安全重绑到当前版本，而不是显示“公式引用已失效”。
useStore.getState().resetCanvas();
const mealwoodId = useStore.getState().addProcessNode('p:BasicSingleHarvestPlant', { x: 0, y: 0 });
useStore.getState().setPlantConfig(mealwoodId, { wild: false, mutation: null });
{
  const { nodes, edges } = useStore.getState();
  const dirt = processEdge(mealwoodId, 'Dirt', 'input');
  const currentRef = edgeCalculationEvidenceRef(dirt)!;
  const oldVersionEdge: Edge = {
    ...dirt,
    data: {
      ...(dirt.data as object),
      calculationEvidence: {
        ...currentRef,
        providerVersion: Math.max(1, currentRef.providerVersion - 1),
      },
    },
  };
  const rebound = bindMissingCalculationEvidenceRefs(nodes, edges.map((candidate) => (
    candidate.id === dirt.id ? oldVersionEdge : candidate
  )));
  const reboundEdge = rebound.edges.find((candidate) => candidate.id === dirt.id)!;
  const reboundRef = edgeCalculationEvidenceRef(reboundEdge);
  check('米虱木泥土边的旧植物公式引用会在载入时恢复',
    reboundRef?.providerVersion === currentRef.providerVersion
    && reboundRef?.portKey === currentRef.portKey
    && resolveGraphPortEvidence(nodes, reboundEdge).ok,
  { currentRef, reboundRef });
}

useStore.getState().resetCanvas();
const staticNodeId = useStore.getState().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
useStore.getState().addRecipeToProcess(staticNodeId, 'b:Electrolyzer#0');
{
  const { nodes, edges } = useStore.getState();
  const storedOxygen = processEdge(staticNodeId, 'Oxygen', 'output');
  check('放置固定配方时自动写入稳定引用', edgeCalculationEvidenceRef(storedOxygen)?.providerId === 'static-recipe');
  const bound = bindCalculationEvidenceRefs(nodes, edges, staticNodeId);
  const oxygen = bound.find((candidate) => candidate.id === storedOxygen.id)!;
  const ref = edgeCalculationEvidenceRef(oxygen);
  check('固定配方边获得 static-recipe 稳定引用', ref?.providerId === 'static-recipe'
    && ref.portKey.includes('/output/Oxygen/'));
}

useStore.getState().resetCanvas();
const transitionNodeId = useStore.getState().addProcessNode('t:Water>Steam', { x: 0, y: 0 });
useStore.getState().setTransitionConfig(transitionNodeId, { heatMode: 'normal' });
{
  const pendingHeat = processEdge(transitionNodeId, 'Heat', 'input');
  const ref = edgeCalculationEvidenceRef(pendingHeat);
  const resolution = resolveGraphPortEvidence(useStore.getState().nodes, pendingHeat);
  check('待求热量边也持久化稳定公式引用', ref?.providerId === 'thermal-transition'
    && resolution.ok
    && resolution.bundle.evidence.evidence(resolution.port.playerValue.evidenceKey).kind === 'formula');
}

const byEntity = new Map<string, typeof processById extends Map<string, infer P> ? P[] : never>();
for (const process of processById.values()) {
  if (process.calculation.providerId !== 'static-recipe') continue;
  const rows = byEntity.get(process.entityId) ?? [];
  rows.push(process);
  byEntity.set(process.entityId, rows);
}
let ambiguousPair: { first: (typeof processById extends Map<string, infer P> ? P : never); second: (typeof processById extends Map<string, infer P> ? P : never); direction: 'input' | 'output'; materialId: string } | undefined;
for (const rows of byEntity.values()) {
  for (let i = 0; i < rows.length && !ambiguousPair; i += 1) {
    for (let j = i + 1; j < rows.length && !ambiguousPair; j += 1) {
      for (const direction of ['input', 'output'] as const) {
        const firstPorts = direction === 'input' ? rows[i].inputs : rows[i].outputs;
        const secondPorts = direction === 'input' ? rows[j].inputs : rows[j].outputs;
        const shared = firstPorts.find((port) => secondPorts.some((candidate) => candidate.materialId === port.materialId));
        if (shared) ambiguousPair = { first: rows[i], second: rows[j], direction, materialId: shared.materialId };
      }
    }
  }
}
if (ambiguousPair) {
  const processNode: Node<AppNodeData> = {
    id: 'multi-process', type: 'process', position: { x: 0, y: 0 },
    data: {
      kind: 'process',
      processId: ambiguousPair.first.id,
      recipeIds: [ambiguousPair.first.id, ambiguousPair.second.id],
    } as ProcessNodeData,
  };
  const materialNode: Node<AppNodeData> = {
    id: 'multi-material', type: 'material', position: { x: 0, y: 0 },
    data: { kind: 'material', materialId: ambiguousPair.materialId },
  };
  const edge: Edge = ambiguousPair.direction === 'input'
    ? { id: 'multi-edge', source: materialNode.id, target: processNode.id }
    : { id: 'multi-edge', source: processNode.id, target: materialNode.id };
  const resolution = resolveGraphPortEvidence([processNode, materialNode], edge, null);
  check('多个活动配方共享同端口时不会猜第一个 Provider 端口', !resolution.ok
    && resolution.state === 'ambiguous', { pair: ambiguousPair, resolution });
} else {
  check('目录存在可审计的多配方歧义样本', false);
}

useStore.getState().resetCanvas();
if (failures > 0) process.exit(1);
console.log('\n画布稳定证据引用检查全部通过 ✅');
