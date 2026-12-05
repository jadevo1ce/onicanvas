// 同系统、同物质、同方向多公开端口回归：不得默认连接第一个。
import type { Edge, Node } from '@xyflow/react';
import { materialSystemPortCandidates } from '../components/MaterialDetail';
import type { UserSystemTemplate } from '../data/userSystemTemplates';
import { useStore } from '../store';
import type { AppNodeData, FoldNodeData, MaterialNodeData } from '../types';

let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};
const st = () => useStore.getState();

function waterBoundary(id: string, x: number, temperatureC: number, child = false): Node<AppNodeData> {
  return {
    id,
    type: 'material',
    position: { x, y: 0 },
    data: {
      kind: 'material',
      materialId: 'Water',
      temperature: { mode: 'fixed', valueC: temperatureC },
      ...(child ? { foldPortDirection: 'output' as const } : {}),
    } as MaterialNodeData,
  };
}

const coldBoundary = waterBoundary('template-water-95', 160, 95);
const hotBoundary = waterBoundary('template-water-125', 160, 125);
const sourceGroup: Node<AppNodeData> = {
  id: 'template-multi-water-group',
  type: 'foldnode',
  position: { x: 0, y: 0 },
  data: {
    kind: 'group',
    name: '双温出水系统',
    subgraph: {
      nodes: [
        waterBoundary(coldBoundary.id, coldBoundary.position.x, 95, true),
        waterBoundary(hotBoundary.id, hotBoundary.position.x, 125, true),
      ],
      edges: [],
      boundaryNodeIds: [coldBoundary.id, hotBoundary.id],
    },
  } as FoldNodeData,
};
const foldEdges: Edge[] = [coldBoundary, hotBoundary].map((boundary) => ({
  id: `fold:${sourceGroup.id}:${boundary.id}:out`,
  source: sourceGroup.id,
  target: boundary.id,
  type: 'rate',
  data: { fold: true },
}));
const template: UserSystemTemplate = {
  schemaVersion: 1,
  id: 'multi-water-output-system',
  name: '双温出水系统',
  iconUrl: '/oni-icons/ui/tool/box.png',
  createdAt: 1,
  groupId: sourceGroup.id,
  publicPorts: [
    { boundaryNodeId: coldBoundary.id, materialId: 'Water', direction: 'output', temperatureC: 95 },
    { boundaryNodeId: hotBoundary.id, materialId: 'Water', direction: 'output', temperatureC: 125 },
  ],
  graph: { nodes: [sourceGroup, coldBoundary, hotBoundary], edges: foldEdges },
};

function reset(): void {
  st().resetCanvas();
  st().setAutoSolve(false);
  useStore.setState({ userSystemTemplates: [template], notice: null, historyPast: [], historyFuture: [] });
}

const visiblePortCandidates = materialSystemPortCandidates([], [template], 'Water', undefined, 'output');
check('物质面板把两个同类公开端口展开为两个可选候选',
  visiblePortCandidates.length === 2
  && visiblePortCandidates.every((candidate) => candidate.source === 'user' && candidate.matchingPortCount === 2)
  && visiblePortCandidates[0].port.temperatureC === 95
  && visiblePortCandidates[1].port.temperatureC === 125
  && visiblePortCandidates[0].source === 'user'
  && visiblePortCandidates[0].port.boundaryNodeId === coldBoundary.id
  && visiblePortCandidates[1].source === 'user'
  && visiblePortCandidates[1].port.boundaryNodeId === hotBoundary.id,
  JSON.stringify(visiblePortCandidates.map((candidate) => ({
    source: candidate.source,
    temperatureC: candidate.port.temperatureC,
    boundaryNodeId: candidate.source === 'user' ? candidate.port.boundaryNodeId : undefined,
    matchingPortIndex: candidate.matchingPortIndex,
    matchingPortCount: candidate.matchingPortCount,
  }))));

reset();
const ambiguousAnchor = st().addMaterialNode('Water', { x: 800, y: 0 });
const ambiguousNodesBefore = st().nodes.map((node) => node.id).sort();
const ambiguousEdgesBefore = st().edges.map((edge) => edge.id).sort();
const ambiguousResult = st().addUserSystemForMaterial(template.id, ambiguousAnchor, 'source');
check('没有指定端口时拒绝从两个同类公开端口中任取第一个',
  !ambiguousResult
  && st().notice?.includes('多个') === true
  && JSON.stringify(st().nodes.map((node) => node.id).sort()) === JSON.stringify(ambiguousNodesBefore)
  && JSON.stringify(st().edges.map((edge) => edge.id).sort()) === JSON.stringify(ambiguousEdgesBefore),
  JSON.stringify({ ambiguousResult, notice: st().notice }));

reset();
const hotAnchor = st().addMaterialNode('Water', { x: 800, y: 0 });
st().setMaterialTemperature(hotAnchor, { mode: 'fixed', valueC: 125 });
const connectedGroupId = st().addUserSystemForMaterial(
  template.id,
  hotAnchor,
  'source',
  hotBoundary.id,
);
const connectedGroup = connectedGroupId
  ? st().nodes.find((node) => node.id === connectedGroupId && node.data.kind === 'group')
  : undefined;
const connectedBoundaryIds = connectedGroup?.data.kind === 'group'
  ? (connectedGroup.data as FoldNodeData).subgraph.boundaryNodeIds
  : [];
const remainingOtherBoundary = st().nodes.find((node) => (
  node.data.kind === 'material'
  && node.id !== hotAnchor
  && (node.data as MaterialNodeData).materialId === 'Water'
));
check('显式选中第二个公开端口时保留该端口身份并连接它',
  !!connectedGroupId
  && connectedBoundaryIds.length === 2
  && connectedBoundaryIds[1] === hotAnchor
  && connectedBoundaryIds[0] !== hotAnchor
  && remainingOtherBoundary?.data.kind === 'material'
  && (remainingOtherBoundary.data as MaterialNodeData).temperature?.valueC === 95,
  JSON.stringify({ connectedGroupId, connectedBoundaryIds, remainingOtherBoundary: remainingOtherBoundary?.id, notice: st().notice }));

if (failures) process.exit(1);
console.log('\n多公开端口系统 store 回归全部通过 ✅');
