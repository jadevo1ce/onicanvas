import { useStore, type AppNode } from '../store';
import { Palette } from './Palette';
import { MaterialDetail } from './MaterialDetail';
import { SelectionPanel } from './SelectionPanel';
import { DriverPanel } from './detail/DriverPanel';
import { FoldPanel } from './detail/FoldPanel';
import type { FoldNodeData } from '../types';
import type { CatKey } from './CategoryBar';
import type { PlacementSelection } from './Palette';

// 左侧浮动面板：默认建造菜单(Palette)；选中节点 → 该节点的配置面板。
//  **多选(框选 ≥2)→ SelectionPanel 列出所有选中节点**;单选 → 该节点专属面板:
//  物质 → MaterialDetail(I/O 账本)；驱动(建筑/小动物/植物/复制人/仿生人) → DriverPanel(统一)。
type SelectedNodeContext = { node: AppNode; groupPath: string[] };

function selectedNodeContextsDeep(nodes: readonly AppNode[], groupPath: readonly string[] = []): SelectedNodeContext[] {
  const selected: SelectedNodeContext[] = [];
  for (const node of nodes) {
    if (node.selected) selected.push({ node, groupPath: [...groupPath] });
    if (node.data.kind !== 'group') continue;
    const data = node.data as FoldNodeData;
    selected.push(...selectedNodeContextsDeep(data.subgraph.nodes as AppNode[], [...groupPath, node.id]));
  }
  return selected;
}

export function LeftPanel({ cat, setCat, mobile, mobileDetailOpen, paletteOpen, onClosePalette, onPlace }: {
  cat: CatKey;
  setCat: (cat: CatKey) => void;
  mobile: boolean;
  mobileDetailOpen: boolean;
  paletteOpen: boolean;
  onClosePalette: () => void;
  onPlace: (selection: PlacementSelection) => void;
}) {
  // 选原始 nodes(稳定引用,变更才重渲染),在体内过滤选中项(避免新数组 selector 触发无限重渲染)。
  const nodes = useStore((s) => s.nodes);
  const previewGroup = useStore((s) => s.previewGroup);
  const inspectedEdge = useStore((s) => s.inspectedEdge);
  const deselectAll = useStore((s) => s.deselectAll);
  // 节点详情面板的 ✕ = **关闭整个 LeftPanel**(取消选中 + 关掉建造菜单),而非「取消选中后弹回建造菜单」。
  const closePanel = () => { deselectAll(); onClosePalette(); };
  const selectedContexts = selectedNodeContextsDeep(nodes)
    .filter(({ node }) => node.data.kind === 'material' || node.data.kind === 'process' || node.data.kind === 'group');
  const selected = selectedContexts.map(({ node }) => node);
  const selectedContext = selectedContexts.length === 1 ? selectedContexts[0] : undefined;
  const focusedPreviewProcess = selectedContext?.node.data.kind === 'process'
    && previewGroup != null
    && selectedContext.groupPath[0] === previewGroup
      ? selectedContext.node
      : undefined;
  const focusedPreviewContainerPath = focusedPreviewProcess
    ? selectedContext?.groupPath ?? []
    : [];
  const focusedPreviewGroupId = focusedPreviewContainerPath.at(-1);
  // 边说明与节点详情共用左侧栏；查看边时暂时收起底下的节点/建造面板。
  if (inspectedEdge) return null;
  // 手机端点选画中画里的节点时先只显示底部操作栏；明确点“配置”后，
  // 再回到折叠系统面板并定位同一张方卡。桌面端仍可直接打开详情。
  if (mobile && selected.length > 0 && !mobileDetailOpen) return null;
  if (previewGroup && focusedPreviewProcess && focusedPreviewGroupId) {
    const containingGroupPath = focusedPreviewContainerPath.slice(0, -1);
    return (
      <FoldPanel
        key={`${focusedPreviewContainerPath.join('/')}:${focusedPreviewProcess.id}`}
        nodeId={focusedPreviewGroupId}
        groupPath={containingGroupPath}
        focusNodeId={focusedPreviewProcess.id}
        onClose={closePanel}
      />
    );
  }
  if (selected.length > 1) return <SelectionPanel nodeIds={selected.map((n) => n.id)} onClose={closePanel} />;
  if (selected.length === 1) {
    const n = selected[0];
    if (n.data.kind === 'material') return (
      <MaterialDetail
        key={`${selectedContext?.groupPath.join('/') ?? ''}:${n.id}`}
        nodeId={n.id}
        foldGroupPath={selectedContext?.groupPath}
        mobile={mobile}
        onClose={closePanel}
      />
    );
    if (n.data.kind === 'group') return (
      <FoldPanel
        key={`${selectedContext?.groupPath.join('/') ?? ''}:${n.id}`}
        nodeId={n.id}
        groupPath={selectedContext?.groupPath}
        onClose={closePanel}
      />
    );
    return <DriverPanel key={n.id} nodeId={n.id} onClose={closePanel} />;
  }
  if (!paletteOpen) return null; // 建造菜单可关闭(底栏再次点该分类 / 面板打叉)
  return <Palette cat={cat} setCat={setCat} mobile={mobile} onClose={onClosePalette} onPlace={onPlace} />;
}
