import { useUnitPreferences } from '../units/useUnitPreferences';
import { presentQuantityText } from '../units/presentation';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  SelectionMode,
  useReactFlow,
  useStore as useRFStore,
  useViewport,
  type Node,
  type Edge,
  type NodeChange,
} from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { selectedNodesDeep, useStore, type AppNode } from '../store';
import type { AppNodeData, FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { processById } from '../data/processes';
import { materialNodeDisplayName } from '../data/itemMaterialDisplay';
import { processNodeDisplayName } from '../data/testNodes';
import { MaterialNode } from './nodes/MaterialNode';
import { ProcessNode } from './nodes/ProcessNode';
import { FoldNode } from './nodes/FoldNode';
import { RateEdge } from './edges/RateEdge';
import {
  buildLegacyEdgeTextTerms,
  localizeLegacyEdgeText,
  type LegacyEdgeTextTerms,
} from './edges/localizeLegacyEdgeText';
import { DND_MIME, type DndPayload } from './Palette';
import { meaningfulEdgePriorityIds } from '../priorityRules';
import { materialPriorityUpdate } from '../utils/materialPriorityUpdate';
import { resolveCanvasDeletion } from './canvasDeletion';
import { clearNativeTextSelection } from '../nativeTextSelection';
import { layoutAutoPlacedNodes } from '../graph/autoPlacement';
import { validMaterialBodyBounds, type MaterialBodyBounds } from '../graph/materialBodyGeometry';
import { driverEdgeCutEndAt } from './driverEdgeCutEnd';
import { materialMergeTarget, type MaterialMergeBody } from './materialMergeTarget';
import { canvasPanDeltaForKey } from '../canvasShortcuts';
import type { SupportedLocale } from '../i18n';
import { localizedSystemNodeName } from '../data/systemTemplates';
import { AutoSolveToggle } from './AutoSolveToggle';
import { useResolvedTheme } from '../theme/themePreference';
import { canvasFlowThemeStyle } from '../theme/canvasPalette';
import { projectDriverPortVisibility } from '../driverPortState';
import { createMouseWheelClassifier, mouseWheelViewport } from './canvasWheel';

const CANVAS_MIN_ZOOM = 0.1;
const CANVAS_MAX_ZOOM = 4;
const KEYBOARD_PAN_SPEED = 720;
const KEYBOARD_PAN_INITIAL_SPEED = 220;
const KEYBOARD_PAN_RESPONSE_MS = 70;
const KEYBOARD_PAN_STOP_EPSILON = 1;

function visibleMaterialMergeTarget(root: HTMLElement | null, nodeId: string, nodes: readonly AppNode[]) {
  if (!root) return;
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const bodies: MaterialMergeBody[] = [];
  root.querySelectorAll<HTMLElement>('[data-oni-material-body]').forEach(element => {
    const id = element.dataset.oniMaterialBody;
    const node = id ? nodeById.get(id) : undefined;
    if (!id || node?.hidden || node?.data.kind !== 'material') return;
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) bodies.push({ id, materialId: node.data.materialId, rect });
  });
  return materialMergeTarget(nodeId, bodies);
}

function clickedDriverEnd(event: MouseEvent, edge: Edge) {
  if (!edge.data?.driver) return;
  const element = event.target as Element | null;
  const path = element instanceof SVGPathElement ? element
    : element?.closest('.react-flow__edge')?.querySelector<SVGPathElement>('.react-flow__edge-interaction');
  const matrix = path?.getScreenCTM();
  if (!path || !matrix) return;
  const start = path.getPointAtLength(0), end = path.getPointAtLength(path.getTotalLength());
  return driverEdgeCutEndAt({ x: event.clientX, y: event.clientY },
    new DOMPoint(start.x, start.y).matrixTransform(matrix), new DOMPoint(end.x, end.y).matrixTransform(matrix));
}

function CanvasWheelGestures() {
  const root = useRFStore((state) => state.domNode);
  const { getViewport, setViewport } = useReactFlow();

  useEffect(() => {
    if (!root) return;
    const isMouseWheel = createMouseWheelClassifier();
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('.nowheel')) return;
      // 原生非 passive 捕获监听避免横滑触发浏览器前进 / 后退。
      if (event.deltaX !== 0) event.preventDefault();
      if (!isMouseWheel(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const bounds = root.getBoundingClientRect();
      void setViewport(mouseWheelViewport(getViewport(), event, {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      }, CANVAS_MIN_ZOOM, CANVAS_MAX_ZOOM));
    };
    root.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => root.removeEventListener('wheel', onWheel, true);
  }, [root, getViewport, setViewport]);

  return null;
}

const entityOf = (n: Node<AppNodeData>) =>
  n.data.kind === 'process' ? processById.get((n.data as ProcessNodeData).processId)?.entityId : undefined;

function useSettleAutoPlacement(nodes: AppNode[], edges: Edge[], getViewport: () => { zoom: number }) {
  useLayoutEffect(() => {
    if (!nodes.some((node) => !!node.autoPlacement && !node.hidden)) return;
    const zoom = Math.max(getViewport().zoom || 1, 1e-6);
    const measuredLabelWidths = new Map<string, number>();
    const flowRoot = document.querySelector<HTMLElement>('.oni-main-flow');
    flowRoot?.querySelectorAll<HTMLElement>('[data-oni-edge-label]').forEach((element) => {
      const edgeId = element.dataset.oniEdgeLabel;
      if (edgeId) measuredLabelWidths.set(edgeId, element.getBoundingClientRect().width / zoom);
    });
    const materialBodies = new Map<string, MaterialBodyBounds>();
    flowRoot?.querySelectorAll<HTMLElement>('[data-oni-material-body]').forEach((element) => {
      const nodeId = element.dataset.oniMaterialBody;
      const nodeElement = element.closest<HTMLElement>('.react-flow__node');
      if (!nodeId || !nodeElement) return;
      const outer = nodeElement.getBoundingClientRect();
      const body = element.getBoundingClientRect();
      // 与 React Flow 的 handleBounds 一致：位置消除缩放，宽高用布局尺寸。
      const bounds = { x: (body.x - outer.x) / zoom, y: (body.y - outer.y) / zoom,
        width: element.offsetWidth, height: element.offsetHeight };
      if (validMaterialBodyBounds(bounds)) materialBodies.set(nodeId, bounds);
    });
    // 不要在正文尚未渲染/测量时以首帧兜底框永久收口自动放置。
    if (nodes.some((node) => node.type === 'material' && !node.hidden && !materialBodies.has(node.id))) return;
    const result = layoutAutoPlacedNodes(nodes, edges, measuredLabelWidths, materialBodies);
    if (result.settledNodeIds.size === 0) return;
    // 这是生成动作的渲染期收口，不应额外制造一条撤销记录。
    useStore.setState((state) => ({
      nodes: state.nodes.map((node) => {
        if (!result.settledNodeIds.has(node.id)) return node;
        const { autoPlacement: _autoPlacement, ...rest } = node;
        return { ...rest, position: result.positions.get(node.id) ?? node.position } as AppNode;
      }),
    }));
  }, [edges, getViewport, nodes]);
}

const visibleNodeKeyOf = (nodes: AppNode[]) => nodes.filter((n) => !n.hidden).map((n) => n.id).join('|');

function viewportStatus(s: { nodeLookup: Map<string, any>; width: number; height: number; transform: [number, number, number] }, visibleNodeKey: string): 'empty' | 'pending' | 'onscreen' | 'offscreen' {
  const ids = visibleNodeKey ? visibleNodeKey.split('|') : [];
  if (ids.length === 0) return 'empty';
  if (!s.width || !s.height) return 'pending';
  const [tx, ty, zoom] = s.transform;
  let measured = 0;
  for (const id of ids) {
    const n = s.nodeLookup.get(id);
    if (!n) continue;
    const rawW = n.measured?.width ?? 0;
    const rawH = n.measured?.height ?? 0;
    if (rawW <= 0 || rawH <= 0) continue;
    measured += 1;
    const w = rawW * zoom;
    const h = rawH * zoom;
    const x = n.internals.positionAbsolute.x * zoom + tx;
    const y = n.internals.positionAbsolute.y * zoom + ty;
    if (x + w > 0 && x < s.width && y + h > 0 && y < s.height) return 'onscreen';
  }
  return measured > 0 ? 'offscreen' : 'pending';
}

// 画布底部中央只保留一个纯文字主操作：内容滚出视口时优先回到内容；否则才显示待执行的手动计算。
function CanvasCenterAction() {
  const { t } = useTranslation('canvas');
  const { fitView } = useReactFlow();
  const visibleNodeKey = useStore((st) => visibleNodeKeyOf(st.nodes));
  const offscreen = useRFStore((s) => viewportStatus(s, visibleNodeKey) === 'offscreen');
  const autoSolve = useStore((st) => st.autoSolve);
  const solveDirty = useStore((st) => st.solveDirty);
  const solveStatus = useStore((st) => st.solveStatus);
  const solveIncomplete = useStore((st) => st.solveIncomplete);
  const calculateNow = useStore((st) => st.calculateNow);

  if (offscreen) {
    return (
      <button
        type="button"
        onClick={() => fitView({ duration: 0, padding: 0.2, maxZoom: 1.2 })}
        className="oni-canvas-center-action oni-scroll-back"
      >
        {t('controls.scrollBack')}
      </button>
    );
  }
  if (solveStatus === 'running') {
    return (
      <button type="button" disabled aria-busy className="oni-canvas-center-action oni-solve-now-text">
        {t('controls.calculating')}
      </button>
    );
  }
  if (solveIncomplete) {
    return (
      <div
        role="status"
        aria-live="polite"
        title={t('controls.incompleteTitle', {
          explored: solveIncomplete.exploredNodes,
          budget: solveIncomplete.nodeBudget,
        })}
        className="oni-canvas-center-action oni-solve-incomplete-text"
      >
        {t('controls.incomplete')}
      </div>
    );
  }
  if (autoSolve || !solveDirty) return null;

  return (
    <button
      type="button"
      onClick={() => calculateNow()}
      className="oni-canvas-center-action oni-solve-now-text"
    >
      {t('controls.startCalculation')}
    </button>
  );
}

function ZoomControls({ showAutoSolve = false, touchscreen = false, children }: {
  showAutoSolve?: boolean;
  touchscreen?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation('canvas');
  const { zoomIn, zoomOut, zoomTo } = useReactFlow();
  const { zoom } = useViewport();
  const zoomPercent = Math.round(zoom * 100);
  const showAutoSolveControl = useStore((state) => state.showAutoSolveControl);

  return (
    <div className={`oni-zoom nodrag nopan ${showAutoSolve ? 'oni-main-zoom' : ''} ${touchscreen ? 'oni-touch-zoom' : ''}`} role="toolbar" aria-label={showAutoSolve ? t('controls.toolbarWithCalculate') : t('controls.toolbar')}>
      {children}
      {showAutoSolve && showAutoSolveControl && (
        <>
          <AutoSolveToggle />
          <span className="oni-auto-solve-divider" aria-hidden="true" />
        </>
      )}
      <button
        type="button"
        className="oni-zoom-step"
        onClick={() => void zoomOut({ duration: 0 })}
        disabled={zoom <= CANVAS_MIN_ZOOM + Number.EPSILON}
        aria-label={t('controls.zoomOut')}
        title={t('controls.zoomOut')}
      >
        −
      </button>
      <button
        type="button"
        className="oni-zoom-reset"
        onClick={() => void zoomTo(1, { duration: 0 })}
        aria-label={t('controls.currentZoom', { percent: zoomPercent })}
        title={t('controls.resetZoom')}
      >
        {zoomPercent}%
      </button>
      <button
        type="button"
        className="oni-zoom-step"
        onClick={() => void zoomIn({ duration: 0 })}
        disabled={zoom >= CANVAS_MAX_ZOOM - Number.EPSILON}
        aria-label={t('controls.zoomIn')}
        title={t('controls.zoomIn')}
      >
        +
      </button>
    </div>
  );
}

function AutoScrollBackOnEnter() {
  const { fitView } = useReactFlow();
  const checkedRef = useRef(false);
  const visibleNodeKey = useStore((st) => visibleNodeKeyOf(st.nodes));
  const status = useRFStore((s) => viewportStatus(s, visibleNodeKey));

  useEffect(() => {
    if (checkedRef.current || status === 'pending') return;
    checkedRef.current = true;
    if (status === 'empty') return;
    const timer = window.setTimeout(() => {
      fitView({ duration: 0, padding: 0.2, maxZoom: 1.2 });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [fitView, status]);

  return null;
}

const nodeTypes = { material: MaterialNode, process: ProcessNode, foldnode: FoldNode };
const edgeTypes = { rate: RateEdge };
// Excalidraw 式手画箭头：自定义 SVG marker(粗描边、微弧、圆头开口 V)，stroke=context-stroke 跟随边色。
const defaultEdgeOptions = { markerEnd: 'oni-arrow' }; // React Flow 自动包成 url('#oni-arrow')

const sameGroupPath = (left: readonly string[] | undefined, right: readonly string[]) => {
  const normalized = left ?? [];
  return normalized.length === right.length && normalized.every((id, index) => id === right[index]);
};

const focusedEdgeId = (target: EventTarget | null): string | undefined =>
  target instanceof Element
    ? target.closest<SVGGElement>('.react-flow__edge')?.dataset.id
    : undefined;

const edgeDisplayLabel = (
  edge: Edge,
  locale: string,
  terms: LegacyEdgeTextTerms,
): string => {
  const persisted = String((edge.data as { label?: unknown } | undefined)?.label || edge.id);
  return presentQuantityText(localizeLegacyEdgeText(persisted, locale, terms) ?? persisted);
};

function useHasTouchscreen() {
  const [hasTouchscreen, setHasTouchscreen] = useState(false);

  useEffect(() => {
    const coarsePointer = window.matchMedia('(any-pointer: coarse)');
    const update = () => setHasTouchscreen(navigator.maxTouchPoints > 0 || coarsePointer.matches);
    update();
    if (coarsePointer.addEventListener) coarsePointer.addEventListener('change', update);
    else coarsePointer.addListener(update);
    return () => {
      if (coarsePointer.removeEventListener) coarsePointer.removeEventListener('change', update);
      else coarsePointer.removeListener(update);
    };
  }, []);

  return hasTouchscreen;
}

function clearPreviewSelection(node: AppNode): AppNode {
  if (node.data.kind !== 'group') return { ...node, selected: false };
  const data = node.data as FoldNodeData;
  return {
    ...node,
    selected: false,
    data: {
      ...data,
      subgraph: {
        ...data.subgraph,
        nodes: (data.subgraph.nodes as AppNode[]).map(clearPreviewSelection),
      },
    } as FoldNodeData,
  };
}

function mapPreviewSelection(nodes: AppNode[], groupPath: readonly string[], selectedId: string, depth = 0): AppNode[] {
  return nodes.map((node) => {
    const selected = depth === groupPath.length && node.id === selectedId;
    if (node.data.kind !== 'group') return { ...node, selected };
    const data = node.data as FoldNodeData;
    const followsPath = depth < groupPath.length && node.id === groupPath[depth];
    return {
      ...node,
      selected,
      data: {
        ...data,
        subgraph: {
          ...data.subgraph,
          nodes: followsPath
            ? mapPreviewSelection(data.subgraph.nodes as AppNode[], groupPath, selectedId, depth + 1)
            : (data.subgraph.nodes as AppNode[]).map(clearPreviewSelection),
        },
      } as FoldNodeData,
    };
  });
}

function foldTrailAtPath(
  nodes: readonly AppNode[],
  groupPath: readonly string[],
  locale: SupportedLocale,
) {
  let graphNodes = nodes;
  let group: AppNode | undefined;
  const names: string[] = [];
  for (const groupId of groupPath) {
    group = graphNodes.find((node) => node.id === groupId && node.data.kind === 'group');
    if (!group || group.data.kind !== 'group') return null;
    const data = group.data as FoldNodeData;
    names.push(localizedSystemNodeName(data, locale) || group.id);
    graphNodes = data.subgraph.nodes as AppNode[];
  }
  return group ? { group, names } : null;
}

function PreviewFitView({ expanded, focusNodeId, focusRevision }: { expanded: boolean; focusNodeId?: string; focusRevision?: number }) {
  const { fitView } = useReactFlow();
  const didFitRef = useRef(false);
  const nodeKey = useRFStore((s) => [...s.nodeLookup.keys()].join('|'));

  useEffect(() => {
    didFitRef.current = false;
  }, [expanded, nodeKey, focusNodeId, focusRevision]);

  useEffect(() => {
    if (didFitRef.current) return;
    const timer = window.setTimeout(() => {
      didFitRef.current = true;
      fitView({ ...(focusNodeId ? { nodes: [{ id: focusNodeId }] } : {}),
        duration: 0, padding: expanded ? 0.18 : 0.22, maxZoom: expanded ? 1.15 : 1.05 });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [expanded, fitView, nodeKey, focusNodeId, focusRevision]);

  return null;
}

function FoldPreviewPane({ expanded, setExpanded }: { expanded: boolean; setExpanded: (expanded: boolean | ((value: boolean) => boolean)) => void }) {
  const units = useUnitPreferences();
  const { t } = useTranslation('interaction');
  const { t: tCalculation, i18n } = useTranslation('calculation');
  const resolvedTheme = useResolvedTheme();
  const edgeLocale = i18n.resolvedLanguage ?? i18n.language;
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const legacyTextTerms = useMemo(() => buildLegacyEdgeTextTerms(tCalculation), [tCalculation]);
  const previewGroup = useStore((s) => s.previewGroup);
  const setPreviewGroup = useStore((s) => s.setPreviewGroup);
  const setFoldPreviewPositions = useStore((s) => s.setFoldPreviewPositions);
  const mergeMaterialNodes = useStore((s) => s.mergeMaterialNodes);
  const previewPane = useRef<HTMLDivElement>(null);
  const beginHistoryBatch = useStore((s) => s.beginHistoryBatch);
  const endHistoryBatch = useStore((s) => s.endHistoryBatch);
  const tool = useStore((s) => s.tool);
  const inspectedEdge = useStore((s) => s.inspectedEdge);
  const activateEdge = useStore((s) => s.activateEdge);
  const clearInspectedEdge = useStore((s) => s.clearInspectedEdge);
  const nodes = useStore((s) => s.nodes);
  const [previewPath, setPreviewPath] = useState<string[]>([]);
  const diagnosticFocus = useStore((s) => s.diagnosticFocus);
  const requestedPath = previewGroup && previewPath[0] === previewGroup ? previewPath : previewGroup ? [previewGroup] : [];
  const requestedTrail = foldTrailAtPath(nodes, requestedPath, locale);
  const activePath = requestedTrail ? requestedPath : previewGroup ? [previewGroup] : [];
  const trail = requestedTrail ?? foldTrailAtPath(nodes, activePath, locale);
  const group = trail?.group;
  const trailTitle = trail?.names.join(' / ') ?? '';

  useEffect(() => {
    setPreviewPath(previewGroup ? [previewGroup] : []);
    if (!previewGroup) setExpanded(false);
  }, [previewGroup, setExpanded]);

  useEffect(() => {
    if (diagnosticFocus?.groupPath.length && diagnosticFocus.groupPath[0] === previewGroup) {
      setPreviewPath(diagnosticFocus.groupPath);
    }
  }, [diagnosticFocus]);

  const preview = useMemo(() => {
    if (!previewGroup || !group || group.data.kind !== 'group') return null;
    const subgraph = (group.data as FoldNodeData).subgraph;
    const directedPairs = new Set(subgraph.edges.map((edge) => `${edge.source}\0${edge.target}`));
    const scopedPriorityIds = meaningfulEdgePriorityIds(subgraph.nodes as AppNode[], subgraph.edges);
    const previewNodes = (subgraph.nodes as AppNode[])
      .map((n) => ({
        ...n,
        hidden: false,
        selected: n.selected,
        draggable: true,
      }));
    const previewEdges = subgraph.edges
      .map((e) => ({
        ...e,
        hidden: false,
        selected: inspectedEdge?.edgeId === e.id && sameGroupPath(inspectedEdge.groupPath, activePath),
        selectable: false,
        focusable: tool === 'hand' || tool === 'cut',
        ariaRole: tool === 'hand' || tool === 'cut' ? 'button' as const : 'img' as const,
        ariaLabel: tool === 'hand'
          ? e.data?.streamInlet ? i18n.t('detail:material.streams.title') + ' ' + edgeDisplayLabel(e, edgeLocale, legacyTextTerms)
          : e.data?.driver
            ? tCalculation('edgeSettings.open', { label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) })
            : t('canvas.inspectInternalEdge', { label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) })
          : tool === 'cut' ? t('canvas.cutEdge', { label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) })
          : t('canvas.internalEdgeInactive', { label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) }),
        interactionWidth: 24,
        data: {
          ...(e.data ?? {}),
          inspectionPath: [...activePath],
          scopedHasReverse: directedPairs.has(`${e.target}\0${e.source}`),
          scopedPriorityMeaningful: scopedPriorityIds.has(e.id),
        },
      }));
    return { name: localizedSystemNodeName(group.data as FoldNodeData, locale), trailTitle, ...projectDriverPortVisibility(previewNodes, previewEdges) };
  }, [units, activePath, edgeLocale, group, inspectedEdge, legacyTextTerms, locale, t, tool, trailTitle]);

  const onPreviewNodesChange = useCallback((changes: NodeChange<AppNode>[]) => {
    if (activePath.length === 0) return;
    const positions: Record<string, { x: number; y: number }> = {};
    for (const change of changes) {
      if (change.type === 'position' && change.position) positions[change.id] = change.position;
    }
    if (Object.keys(positions).length > 0) setFoldPreviewPositions(activePath, positions);
  }, [activePath, setFoldPreviewPositions]);

  const onPreviewNodeClick = useCallback((_e: MouseEvent, node: Node) => {
    clearInspectedEdge();
    useStore.setState((s) => ({
      nodes: mapPreviewSelection(s.nodes, activePath, node.id),
      edges: s.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
    }));
  }, [activePath, clearInspectedEdge]);

  const onPreviewNodeDragStop = useCallback((_event: unknown, node: AppNode) => {
    try {
      if (node.data.kind !== 'material') return;
      const hit = visibleMaterialMergeTarget(previewPane.current, node.id, preview?.nodes ?? []);
      if (hit) mergeMaterialNodes(hit, node.id, activePath);
    } finally {
      endHistoryBatch();
    }
  }, [activePath, endHistoryBatch, mergeMaterialNodes, preview]);

  const onPreviewNodeDoubleClick = useCallback((_e: MouseEvent, node: Node) => {
    if ((node.data as AppNodeData)?.kind !== 'group') return;
    clearInspectedEdge();
    setPreviewPath([...activePath, node.id]);
  }, [activePath, clearInspectedEdge]);

  const onPreviewEdgeClick = useCallback((event: MouseEvent, edge: Edge) => {
    activateEdge({ edgeId: edge.id, groupPath: activePath }, tool === 'cut' ? clickedDriverEnd(event, edge) : undefined);
  }, [activateEdge, activePath, tool]);

  const onPreviewKeyDownCapture = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((event.key !== 'Enter' && event.key !== ' ') || (tool !== 'hand' && tool !== 'cut') || activePath.length === 0) return;
    const edgeId = focusedEdgeId(event.target);
    if (!edgeId) return;
    event.preventDefault();
    event.stopPropagation();
    activateEdge({ edgeId, groupPath: activePath });
  }, [activateEdge, activePath, tool]);

  if (!previewGroup || !preview) return null;
  const paneClass = expanded
    ? 'oni-floating-panel absolute left-[496px] right-3 top-[112px] bottom-[108px] z-30 flex flex-col overflow-hidden border border-divider bg-paper shadow-[var(--shadow-panel)]'
    : 'oni-floating-panel absolute right-3 top-[112px] z-30 flex h-[440px] w-[720px] flex-col overflow-hidden border border-divider bg-paper shadow-[var(--shadow-panel)]';
  return (
    <div ref={previewPane} className={`oni-fold-preview ${tool === 'cut' ? 'oni-cut' : ''} ${paneClass}`}
      style={{ top: 'max(112px, var(--oni-diagnostic-bottom, 112px))',
        maxHeight: 'calc(100% - max(112px, var(--oni-diagnostic-bottom, 112px)) - 108px)',
        ...(tool === 'cut' ? { ['--cut-cur']: 'image-set(url("/oni-icons/ui/tool/scissors-cursor.png") 1x, url("/oni-icons/ui/tool/scissors-cursor@2x.png") 2x) 8 19' } : {}),
      } as CSSProperties}
      onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <div className="oni-fold-preview-canvas relative min-h-0 flex-1">
        <div className="oni-fold-preview-title nodrag nopan" title={preview.trailTitle}>
          {activePath.length > 1 && (
            <button type="button" onClick={() => { clearInspectedEdge(); setPreviewPath(activePath.slice(0, -1)); }}
              aria-label={t('canvas.backToParentFold')} title={t('canvas.backToParent')}
              className="oni-fold-preview-control">←</button>
          )}
          <span className="min-w-0 truncate text-[12px] font-bold text-ink">{preview.name}</span>
          {activePath.length > 1 && (
            <span className="shrink-0 text-[10px] font-semibold text-ink-soft">{t('canvas.foldDepth', { count: activePath.length })}</span>
          )}
        </div>
        <div className="oni-fold-preview-actions nodrag nopan" role="toolbar" aria-label={t('canvas.pictureInPictureActions')}>
          <button type="button" onClick={() => setExpanded((v) => !v)} title={expanded ? t('canvas.shrinkPictureInPicture') : t('canvas.expandPictureInPicture')}
            aria-label={expanded ? t('canvas.shrinkPictureInPicture') : t('canvas.expandPictureInPicture')} className="oni-fold-preview-control oni-fold-preview-expand">
            {expanded ? '▱' : '⛶'}
          </button>
          <button type="button" onClick={() => { setExpanded(false); setPreviewGroup(null); }} title={t('canvas.closePictureInPicture')}
            aria-label={t('canvas.closePictureInPicture')}
            className="oni-desktop-panel-close oni-floating-close oni-fold-preview-control">✕</button>
        </div>
        <ReactFlowProvider>
          <ReactFlow<AppNode>
            colorMode={resolvedTheme}
            style={canvasFlowThemeStyle(resolvedTheme)}
            nodes={preview.nodes}
            edges={preview.edges}
            minZoom={CANVAS_MIN_ZOOM}
            maxZoom={CANVAS_MAX_ZOOM}
            onNodesChange={onPreviewNodesChange}
            onNodeClick={onPreviewNodeClick}
            onNodeDoubleClick={onPreviewNodeDoubleClick}
            onEdgeClick={onPreviewEdgeClick}
            onKeyDownCapture={onPreviewKeyDownCapture}
            ariaLabelConfig={{ 'edge.a11yDescription.default': t('canvas.openInternalEdgeKeyboard') }}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            defaultEdgeOptions={defaultEdgeOptions}
            nodesDraggable
            nodesConnectable={false}
            elementsSelectable
            onNodeDragStart={beginHistoryBatch}
            onNodeDragStop={onPreviewNodeDragStop}
            deleteKeyCode={[]}
            panOnScroll
            zoomActivationKeyCode={['Meta', 'Control']}
            fitView
            fitViewOptions={{ padding: expanded ? 0.18 : 0.22, maxZoom: expanded ? 1.15 : 1.05, duration: 0 }}
            proOptions={{ hideAttribution: true }}
          >
            <CanvasWheelGestures />
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="var(--color-grid)" />
            <ZoomControls />
            <PreviewFitView expanded={expanded}
              focusNodeId={diagnosticFocus?.groupPath.join('/') === activePath.join('/') ? diagnosticFocus.nodeId : undefined}
              focusRevision={diagnosticFocus?.revision} />
          </ReactFlow>
        </ReactFlowProvider>
      </div>
      <button type="button" onClick={() => { setExpanded(false); setPreviewGroup(null); }} className="oni-mobile-primary-action oni-mobile-panel-action oni-mobile-only">{t('canvas.done')}</button>
    </div>
  );
}

export function Canvas({ placement = null, onPlacementComplete }: { placement?: DndPayload | null; onPlacementComplete?: () => void }) {
  const units = useUnitPreferences();
  const mainFlow = useRef<HTMLDivElement>(null);
  const { t } = useTranslation('interaction');
  const { t: tCalculation, i18n } = useTranslation('calculation');
  const resolvedTheme = useResolvedTheme();
  const edgeLocale = i18n.resolvedLanguage ?? i18n.language;
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const legacyTextTerms = useMemo(() => buildLegacyEdgeTextTerms(tCalculation), [tCalculation]);
  const nodes = useStore((s) => s.nodes);
  const edges = useStore((s) => s.edges);
  const tool = useStore((s) => s.tool);
  const priorityLevel = useStore((s) => s.priorityLevel);
  const inspectedEdge = useStore((s) => s.inspectedEdge);
  const priorityEdgeIds = useMemo(() => meaningfulEdgePriorityIds(nodes, edges), [nodes, edges]);
  // 拖手模式下边可选中并打开解释面板；剪刀/优先度模式仍执行各自的边操作。
  const displayEdges = useMemo(() => {
    return projectDriverPortVisibility(nodes, edges).edges.map((e) => ({
      ...e,
      selected: inspectedEdge?.edgeId === e.id && sameGroupPath(inspectedEdge.groupPath, []),
      selectable: tool === 'cut' || (tool === 'priority' && priorityEdgeIds.has(e.id)),
      focusable: tool === 'hand' || tool === 'cut' || (tool === 'priority' && priorityEdgeIds.has(e.id)),
      ariaRole: (tool === 'hand' || tool === 'cut' || (tool === 'priority' && priorityEdgeIds.has(e.id))) ? 'button' as const : 'img' as const,
      ariaLabel: tool === 'hand'
        ? e.data?.streamInlet ? i18n.t('detail:material.streams.title') + ' ' + edgeDisplayLabel(e, edgeLocale, legacyTextTerms)
        : e.data?.driver
          ? tCalculation('edgeSettings.open', { label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) })
          : t('canvas.inspectEdge', { label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) })
        : tool === 'cut'
          ? t('canvas.cutEdge', { label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) })
          : tool === 'priority' && priorityEdgeIds.has(e.id)
            ? t('canvas.setEdgePriority', { priority: priorityLevel, label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) })
            : t('canvas.graphEdge', { label: edgeDisplayLabel(e, edgeLocale, legacyTextTerms) }),
      interactionWidth: 24,
      data: {
        ...(e.data ?? {}),
        inspectionPath: [],
      },
    }));
  }, [units, edgeLocale, edges, inspectedEdge, legacyTextTerms, nodes, priorityEdgeIds, priorityLevel, t, tool]);
  const displayNodes = useMemo(() => projectDriverPortVisibility(nodes, edges).nodes, [nodes, edges]);
  const onNodesChange = useStore((s) => s.onNodesChange);
  const onEdgesChange = useStore((s) => s.onEdgesChange);
  const onConnect = useStore((s) => s.onConnect);
  const addMaterialNode = useStore((s) => s.addMaterialNode);
  const addProcessNode = useStore((s) => s.addProcessNode);
  const addSystemTemplate = useStore((s) => s.addSystemTemplate);
  const addUserSystemTemplate = useStore((s) => s.addUserSystemTemplate);
  const mergeProcessNodes = useStore((s) => s.mergeProcessNodes);
  const mergeMaterialNodes = useStore((s) => s.mergeMaterialNodes);
  const activateEdge = useStore((s) => s.activateEdge);
  const clearInspectedEdge = useStore((s) => s.clearInspectedEdge);
  const setExternalPort = useStore((s) => s.setExternalPort);
  const setMaterialTransport = useStore((s) => s.setMaterialTransport);
  const setPreviewGroup = useStore((s) => s.setPreviewGroup);
  const deselectAll = useStore((s) => s.deselectAll);
  const beginHistoryBatch = useStore((s) => s.beginHistoryBatch);
  const endHistoryBatch = useStore((s) => s.endHistoryBatch);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const hasTouchscreen = useHasTouchscreen();
  const selectedNodeIds = useMemo(() => selectedNodesDeep(nodes).map((node) => node.id), [nodes]);
  const { screenToFlowPosition, getIntersectingNodes, getViewport, setViewport, deleteElements, zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();
  const diagnosticFocus = useStore((s) => s.diagnosticFocus);
  useEffect(() => {
    if (!diagnosticFocus) return;
    const frame = requestAnimationFrame(() => {
      void fitView({ nodes: [{ id: diagnosticFocus.groupPath[0] ?? diagnosticFocus.nodeId }],
        padding: 0.5, maxZoom: 1, duration: 180 });
    });
    return () => cancelAnimationFrame(frame);
  }, [diagnosticFocus, fitView]);
  useSettleAutoPlacement(displayNodes, displayEdges, getViewport);
  const touchPanProbe = useRef<{
    startX: number;
    startY: number;
    latestX: number;
    latestY: number;
    viewportX: number;
    viewportY: number;
    zoom: number;
    mode: 'probing' | 'native' | 'fallback';
    frame: number | null;
  } | null>(null);
  const suppressPlacementClickUntil = useRef(0);

  useEffect(() => {
    const pressedPanKeys = new Set<string>();
    let panFrame: number | null = null;
    let lastFrameAt = 0;
    let velocityX = 0;
    let velocityY = 0;

    const stopKeyboardPan = () => {
      pressedPanKeys.clear();
      velocityX = 0;
      velocityY = 0;
      lastFrameAt = 0;
      if (panFrame != null) cancelAnimationFrame(panFrame);
      panFrame = null;
    };

    const stepKeyboardPan = (now: number) => {
      panFrame = null;
      if (document.querySelector('[data-escape-layer]')) {
        stopKeyboardPan();
        return;
      }

      const elapsedMs = lastFrameAt === 0 ? 0 : Math.min(now - lastFrameAt, 32);
      lastFrameAt = now;
      const horizontal = (pressedPanKeys.has('a') ? 1 : 0) - (pressedPanKeys.has('d') ? 1 : 0);
      const vertical = (pressedPanKeys.has('w') ? 1 : 0) - (pressedPanKeys.has('s') ? 1 : 0);
      const length = Math.hypot(horizontal, vertical);
      const targetX = length > 0 ? (horizontal / length) * KEYBOARD_PAN_SPEED : 0;
      const targetY = length > 0 ? (vertical / length) * KEYBOARD_PAN_SPEED : 0;
      const response = elapsedMs > 0 ? 1 - Math.exp(-elapsedMs / KEYBOARD_PAN_RESPONSE_MS) : 0;
      velocityX += (targetX - velocityX) * response;
      velocityY += (targetY - velocityY) * response;

      if (elapsedMs > 0 && (Math.abs(velocityX) >= KEYBOARD_PAN_STOP_EPSILON || Math.abs(velocityY) >= KEYBOARD_PAN_STOP_EPSILON)) {
        const viewport = getViewport();
        void setViewport({
          x: viewport.x + velocityX * elapsedMs / 1000,
          y: viewport.y + velocityY * elapsedMs / 1000,
          zoom: viewport.zoom,
        }, { duration: 0 });
      }

      if (length > 0 || Math.abs(velocityX) >= KEYBOARD_PAN_STOP_EPSILON || Math.abs(velocityY) >= KEYBOARD_PAN_STOP_EPSILON) {
        panFrame = requestAnimationFrame(stepKeyboardPan);
      } else {
        velocityX = 0;
        velocityY = 0;
        lastFrameAt = 0;
      }
    };

    const ensureKeyboardPanFrame = () => {
      if (panFrame == null) panFrame = requestAnimationFrame(stepKeyboardPan);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        if (event.key === 'Meta' || event.key === 'Control' || event.key === 'Alt') stopKeyboardPan();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (event.key === 'Shift') {
        stopKeyboardPan();
        return;
      }
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        stopKeyboardPan();
        return;
      }
      if (document.querySelector('[data-escape-layer]')) {
        stopKeyboardPan();
        return;
      }
      const key = event.key.toLowerCase();
      const panDelta = event.shiftKey ? null : canvasPanDeltaForKey(key);
      if (panDelta) {
        event.preventDefault();
        const wasIdle = pressedPanKeys.size === 0
          && Math.abs(velocityX) < KEYBOARD_PAN_STOP_EPSILON
          && Math.abs(velocityY) < KEYBOARD_PAN_STOP_EPSILON;
        pressedPanKeys.add(key);
        // 即使是很轻的一次点按，也先给动画一个小初速度，避免 keyup 早于首帧时完全没有反馈。
        if (wasIdle) {
          const initialDirection = canvasPanDeltaForKey(key, 1);
          velocityX = (initialDirection?.x ?? 0) * KEYBOARD_PAN_INITIAL_SPEED;
          velocityY = (initialDirection?.y ?? 0) * KEYBOARD_PAN_INITIAL_SPEED;
        }
        ensureKeyboardPanFrame();
      } else if (key === 'f' && !event.repeat) {
        event.preventDefault();
        void zoomTo(1, { duration: 0 });
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        void zoomIn({ duration: 0 });
      } else if (event.key === '-' || event.key === '−') {
        event.preventDefault();
        void zoomOut({ duration: 0 });
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (!canvasPanDeltaForKey(key)) return;
      pressedPanKeys.delete(key);
      ensureKeyboardPanFrame();
    };
    const onVisibilityChange = () => {
      if (document.hidden) stopKeyboardPan();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopKeyboardPan);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopKeyboardPan);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopKeyboardPan();
    };
  }, [getViewport, setViewport, zoomIn, zoomOut, zoomTo]);

  // Chrome 设备模拟和部分触屏浏览器偶尔不会把单指 touch 拖动交给 d3-zoom。
  // 先让 React Flow 正常处理；一帧后若视口完全未动，才启用单指平移兜底，避免正常设备发生双倍位移。
  const onCanvasTouchStartCapture = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    if (tool !== 'hand' || event.touches.length !== 1) return;
    const target = event.target;
    // 只有从画布空白处起手才允许平移兜底。节点拖拽、连线点击和浮层控件必须保留各自交互。
    if (target instanceof Element && target.closest('.react-flow__node, .react-flow__edge, button, input, textarea, select, [contenteditable="true"], .nodrag, .nopan')) {
      touchPanProbe.current = null;
      return;
    }
    const touch = event.touches[0];
    const viewport = getViewport();
    suppressPlacementClickUntil.current = 0;
    touchPanProbe.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      latestX: touch.clientX,
      latestY: touch.clientY,
      viewportX: viewport.x,
      viewportY: viewport.y,
      zoom: viewport.zoom,
      mode: 'probing',
      frame: null,
    };
  }, [getViewport, tool]);

  const onCanvasTouchMoveCapture = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    const probe = touchPanProbe.current;
    if (!probe || event.touches.length !== 1 || probe.mode === 'native') return;
    const touch = event.touches[0];
    probe.latestX = touch.clientX;
    probe.latestY = touch.clientY;
    if (probe.frame != null) return;
    probe.frame = window.requestAnimationFrame(() => {
      const current = touchPanProbe.current;
      if (!current) return;
      current.frame = null;
      const dx = current.latestX - current.startX;
      const dy = current.latestY - current.startY;
      if (Math.hypot(dx, dy) >= 8) suppressPlacementClickUntil.current = performance.now() + 700;
      if (Math.hypot(dx, dy) < 2) return;
      if (current.mode === 'probing') {
        const viewport = getViewport();
        if (Math.abs(viewport.x - current.viewportX) > 0.5 || Math.abs(viewport.y - current.viewportY) > 0.5) {
          current.mode = 'native';
          return;
        }
        current.mode = 'fallback';
      }
      void setViewport({ x: current.viewportX + dx, y: current.viewportY + dy, zoom: current.zoom }, { duration: 0 });
    });
  }, [getViewport, setViewport]);

  const onCanvasTouchEndCapture = useCallback(() => {
    const probe = touchPanProbe.current;
    if (probe?.frame != null) window.cancelAnimationFrame(probe.frame);
    touchPanProbe.current = null;
  }, []);

  // 剪刀=对边操作、优先度=对边操作,都走 onEdgeClick:
  //  · 剪刀:点一条边 → 把它的物质端从共享枢纽剪下来,单独成一个同名节点(splitEdge,一次一条)。
  //  · 优先度:点一条边 → 把当前级别刷到它(setEdgePriority,=5 清除)。
  const onEdgeClick = useCallback(
    (event: MouseEvent, edge: Edge) => {
      const eventTarget = event.target as Element | null;
      const path = eventTarget instanceof SVGPathElement
        ? eventTarget
        : eventTarget?.closest('.react-flow__edge')?.querySelector<SVGPathElement>('.react-flow__edge-interaction');
      const matrix = path?.getScreenCTM();
      const pathLength = path?.getTotalLength() ?? 0;
      const sourcePathPoint = path?.getPointAtLength(0);
      const targetPathPoint = path?.getPointAtLength(pathLength);
      const sourcePoint = sourcePathPoint && matrix
        ? new DOMPoint(sourcePathPoint.x, sourcePathPoint.y).matrixTransform(matrix)
        : undefined;
      const targetPoint = targetPathPoint && matrix
        ? new DOMPoint(targetPathPoint.x, targetPathPoint.y).matrixTransform(matrix)
        : undefined;
      const cutEnd = tool === 'cut'
        && !!(edge.data as { driver?: unknown } | undefined)?.driver
        && sourcePoint
        && targetPoint
        ? driverEdgeCutEndAt(
            { x: event.clientX, y: event.clientY },
            { x: sourcePoint.x, y: sourcePoint.y },
            { x: targetPoint.x, y: targetPoint.y },
          )
        : undefined;
      activateEdge({ edgeId: edge.id, groupPath: [] }, cutEnd);
    },
    [activateEdge, tool],
  );

  const onEdgeKeyDownCapture = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const edgeId = focusedEdgeId(event.target);
    if (!edgeId) return;
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    activateEdge({ edgeId, groupPath: [] });
  }, [activateEdge]);

  // 运输口和本地外部输入可同时存在；点击各自标记只改变对应端口。
  const onNodeClick = useCallback(
    (event: MouseEvent, node: Node) => {
      if (tool === 'hand') {
        clearInspectedEdge();
        return;
      }
      if (tool !== 'priority') return;
      if ((node.data as AppNodeData)?.kind !== 'material') return;
      const clickedPort = event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-material-priority-target]')?.dataset.materialPriorityTarget
        : undefined;
      const target = clickedPort === 'transport' || clickedPort === 'external' ? clickedPort : undefined;
      const update = materialPriorityUpdate(node.data as MaterialNodeData, priorityLevel, target);
      if (update?.target === 'transport') setMaterialTransport(node.id, update.transport);
      else if (update?.target === 'external') setExternalPort(node.id, update.externalPort);
    },
    [clearInspectedEdge, priorityLevel, setExternalPort, setMaterialTransport, tool],
  );

  const placePayload = useCallback((p: DndPayload, x: number, y: number) => {
    const pos = screenToFlowPosition({ x, y });
    if (p.kind === 'process') addProcessNode(p.id, pos);
    else if (p.kind === 'system') {
      if (p.source === 'user') addUserSystemTemplate(p.id, pos);
      else addSystemTemplate(p.id, pos);
    } else addMaterialNode(p.id, pos);
  }, [addMaterialNode, addProcessNode, addSystemTemplate, addUserSystemTemplate, screenToFlowPosition]);

  const onPaneClick = useCallback((event: MouseEvent) => {
    clearNativeTextSelection();
    clearInspectedEdge();
    if (placement) {
      if (performance.now() < suppressPlacementClickUntil.current) return;
      placePayload(placement, event.clientX, event.clientY);
      onPlacementComplete?.();
    }
  }, [clearInspectedEdge, onPlacementComplete, placement, placePayload]);

  const onNodeDoubleClick = useCallback(
    (_e: MouseEvent, node: Node) => {
      if ((node.data as AppNodeData)?.kind !== 'group') return;
      setPreviewGroup(node.id);
      setPreviewExpanded(true);
    },
    [setPreviewGroup],
  );

  // 拖拽放置:从左侧库拖瓦片到画布松手 → 在落点建节点(驱动=裸节点,配方在详情里再选)。
  const onDragOver = useCallback((e: DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);
  const onDrop = useCallback((e: DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DND_MIME);
    if (!raw) return;
    let p: DndPayload;
    try { p = JSON.parse(raw); } catch { return; }
    placePayload(p, e.clientX, e.clientY);
  }, [placePayload]);

  // 删除逻辑(多系统模型,**不允许把图删成不合理状态**):
  //   · 删驱动（含折叠后的自定义驱动）→ 删它 + 它的所有进出边,**并连带删因此变孤立的相连物质**;
  //     仍连着别的存活驱动的物质保留。
  //   · **禁止单独删「还连着某存活驱动」的物质**(输入会让驱动缺料、输出会变没人产的悬空)——物质绑在驱动上,
  //     要去掉它请「删/改那个驱动」(删整只 / 在配置里取消对应端口或连接);拦下时给 toast 说明。
  //   · 不连任何驱动的纯物质 / 已连带被删的物质 → 照常可删。
  //   · **禁止直接删边**(只选边按 Delete → 拦下)。
  const onBeforeDelete = useCallback(async ({ nodes: dn }: { nodes: Node[]; edges: Edge[] }) => {
    const { nodes, edges } = useStore.getState();
    const resolution = resolveCanvasDeletion(nodes, edges, new Set(dn.map((node) => node.id)));
    if (resolution.kind === 'reject') return false; // 只选了边 → 拦下
    if (resolution.kind === 'blocked') {
      const stuck = nodes.find((node) => node.id === resolution.materialNodeId)!;
      const survivingDriver = nodes.find((node) => node.id === resolution.survivingDriverId);
      const drvName = survivingDriver?.data.kind === 'process'
        ? processNodeDisplayName(
          survivingDriver.data as ProcessNodeData,
          processById.get((survivingDriver.data as ProcessNodeData).processId),
        )
        : survivingDriver?.data.kind === 'group'
          ? localizedSystemNodeName(survivingDriver.data as FoldNodeData, locale)
          : t('canvas.someDriver');
      const matName = materialNodeDisplayName(stuck.data as MaterialNodeData);
      useStore.getState().setNotice(t('canvas.cannotDeleteBoundMaterial', { material: matName, driver: drvName }));
      return false;
    }
    // React Flow 会先触发删边、再触发删节点；若分别交给 Store，每一步的 solve 会在驱动仍
    // 存活时重建刚删掉的端口。这里由 Store 一次移除完整删除集，只在最终图上求解。
    useStore.getState().deleteCanvasElements(
      resolution.nodes.map((node) => node.id),
      resolution.edges.map((edge) => edge.id),
    );
    return false;
  }, [locale, t]);

  const deleteSelectedNodes = useCallback(async () => {
    if (selectedNodeIds.length === 0) return;
    const result = await deleteElements({ nodes: selectedNodeIds.map((id) => ({ id })) });
    if (result.deletedNodes.length > 0) deselectAll();
  }, [deleteElements, deselectAll, selectedNodeIds]);

  // 拖到另一个节点上松手 → 合并(被拖的并入落点的那个):
  //   · 驱动 → 同【实体】驱动:配方并入。
  //   · 物质 → 同【名】物质:只合并本次拖动的这一对，其余同名节点保持独立。
  const onNodeDragStop = useCallback(
    (_e: unknown, node: AppNode) => {
      try {
        if (node.data.kind === 'process') {
          const ent = entityOf(node);
          if (!ent) return;
          const hit = getIntersectingNodes(node).find((n) => n.id !== node.id && !n.hidden && entityOf(n as AppNode) === ent);
          if (hit) mergeProcessNodes(hit.id, node.id);
        } else if (node.data.kind === 'material') {
          const hit = visibleMaterialMergeTarget(mainFlow.current, node.id, useStore.getState().nodes);
          if (hit) mergeMaterialNodes(hit, node.id);
        }
      } finally {
        endHistoryBatch();
      }
    },
    [endHistoryBatch, getIntersectingNodes, mergeProcessNodes, mergeMaterialNodes],
  );
  const toolCursorStyle = tool === 'priority'
    ? ({ ['--prio-cur']: `image-set(url("/oni-icons/ui/priority/cursor/${priorityLevel}.png") 1x, url("/oni-icons/ui/priority/cursor/${priorityLevel}@2x.png") 2x) 8 12` } as CSSProperties)
    : tool === 'cut'
      ? ({ ['--cut-cur']: 'image-set(url("/oni-icons/ui/tool/scissors-cursor.png") 1x, url("/oni-icons/ui/tool/scissors-cursor@2x.png") 2x) 8 19' } as CSSProperties)
      : undefined;

  return (
    <div className="flex h-full w-full flex-col">
      <div
        className={`relative flex-1 ${tool === 'cut' ? 'oni-cut' : ''} ${tool === 'priority' ? 'oni-prio' : ''} ${tool === 'box' ? 'oni-box' : ''}`}
        // 把 image-set 光标写到 CSS 变量里:Vite 对 CSS 内 public image-set 会误报未解析,内联变量则干净。
        style={toolCursorStyle}
      >
        {/* Excalidraw 式手画箭头 marker：粗描边 + 微弧 + 圆头开口 V；context-stroke 让箭头跟随边的颜色 */}
        <svg width="0" height="0" className="absolute" aria-hidden="true">
          <defs>
            <marker id="oni-arrow" viewBox="0 0 13 12" refX="11" refY="6" markerWidth="14" markerHeight="13" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
              {/* 箭头用 context-stroke 跟随**边线自身的颜色**(默认灰、优先级染色时跟着变红/蓝…) → 箭头与边浑然一体。
                  适当短一点 → 贴着曲线末端、跟线角度一致(箭头 auto 跟随路径末端切线，太长会偏离弯曲处)。 */}
              <path d="M1 3.6 Q 6.5 4.7 11 6 Q 6.5 7.3 1 8.4" fill="none" stroke="context-stroke" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>
        </svg>
        <ReactFlow
          ref={mainFlow}
          className="oni-main-flow"
          colorMode={resolvedTheme}
          style={canvasFlowThemeStyle(resolvedTheme)}
          minZoom={CANVAS_MIN_ZOOM}
          maxZoom={CANVAS_MAX_ZOOM}
          onTouchStartCapture={onCanvasTouchStartCapture}
          onTouchMoveCapture={onCanvasTouchMoveCapture}
          onTouchEndCapture={onCanvasTouchEndCapture}
          onTouchCancelCapture={onCanvasTouchEndCapture}
          nodes={displayNodes}
          edges={displayEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          // 关掉手动拖连(从卡片左右把手拉线建边)——容易连出不合理的计算图;边只由驱动 I/O 自动生成。
          nodesConnectable={false}
          onEdgeClick={onEdgeClick}
          onKeyDownCapture={onEdgeKeyDownCapture}
          ariaLabelConfig={{
            'edge.a11yDescription.default': tool === 'hand'
              ? t('canvas.openEdgeKeyboard')
              : tool === 'cut'
                ? t('canvas.cutEdgeKeyboard')
                : t('canvas.edgeActionKeyboard'),
          }}
          onNodeClick={onNodeClick}
          onNodeDoubleClick={onNodeDoubleClick}
          onNodeDragStart={beginHistoryBatch}
          onPaneClick={onPaneClick}
          onSelectionStart={clearNativeTextSelection}
          onNodeDragStop={onNodeDragStop}
          onBeforeDelete={onBeforeDelete}
          onDrop={onDrop}
          onDragOver={onDragOver}
          deleteKeyCode={['Backspace', 'Delete']}
          // 框选工具激活 → 普通拖动即框选(panOnDrag 关);其它模式 → 普通拖动平移、按住 Shift 拖动框选。
          //  框选都用「部分相交即选中」。
          selectionOnDrag={tool === 'box'}
          panOnDrag={tool !== 'box'}
          selectionKeyCode="Shift"
          selectionMode={SelectionMode.Partial}
          // 鼠标滚轮由 CanvasWheelGestures 缩放；触控板仍交给 React Flow 平移 / 捏合。
          panOnScroll
          zoomActivationKeyCode={['Meta', 'Control']}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultEdgeOptions={defaultEdgeOptions}
          elevateNodesOnSelect={false}
          proOptions={{ hideAttribution: true }}
        >
          <CanvasWheelGestures />
          {/* Excalidraw 式轻盈点阵 */}
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.6} color="var(--color-grid)" />
          {/* 电脑与平板的选中操作和计算、缩放共用一条工具行。 */}
          <ZoomControls showAutoSolve touchscreen={hasTouchscreen}>
            {selectedNodeIds.length > 0 && (
              <div className="oni-selection-controls" role="group" aria-label={t('canvas.nodeActions')}>
                <button type="button" onClick={() => void deleteSelectedNodes()} className="oni-selection-control danger">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                    <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" />
                  </svg>
                  {t('canvas.delete')}
                </button>
                <button type="button" onClick={deselectAll} className="oni-selection-control" aria-label={t('canvas.clearSelection')} title={t('canvas.clearSelection')}>
                  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" focusable="false">
                    <path d="m5 5 10 10M15 5 5 15" />
                  </svg>
                </button>
                <span className="oni-auto-solve-divider" aria-hidden="true" />
              </div>
            )}
          </ZoomControls>
        </ReactFlow>
        <FoldPreviewPane expanded={previewExpanded} setExpanded={setPreviewExpanded} />
        <AutoScrollBackOnEnter />
        {/* 回到内容优先；画布仍在视口内时，手动计算复用同一纯文字位置。 */}
        <CanvasCenterAction />
      </div>
    </div>
  );
}
