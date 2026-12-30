import { mergeIndeterminateReasons } from 'rattle-flow-engine';
import { presentQuantityText } from '../../units/presentation';
import { useUnitPreferences } from '../../units/useUnitPreferences';
// 浮动边：连到两端节点「边框上朝向对方的点」，直接走线 → 不再固定右出、大幅减少交错。
// 边统一灰(同过程)，只用箭头方向表达流向;外部未定边无箭头。
// 标签由统一策略生成：有规模过程显示每台/只/株等系数，无规模转化显示百分比。
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { temperatureLabel } from '../../units/temperature';
import { streamOutlet } from '../../graph/streamJunction';
import { materialTemperaturePresentation, processInletPresentation } from '../../utils/materialTemperaturePresentation';
import { useStreamHighlight } from '../streamHighlight';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, useInternalNode, useReactFlow, Position, type EdgeProps, type InternalNode } from '@xyflow/react';
import { priorityColor } from './priorityColor';
import { useCanvasPresentationStore as useStore } from '../canvasPresentationStore';
import { isMeaningfulEdgePriority } from '../../priorityRules';
import { connectionBoxAt } from '../../graph/autoPlacement';
import { materialBodyBoundsFromHandles } from '../../graph/materialBodyGeometry';
import { thermalEdgeTone } from './thermalTone';
import { driverEdgeCutEndAt } from '../driverEdgeCutEnd';
import { buildLegacyEdgeTextTerms, localizeLegacyEdgeText } from './localizeLegacyEdgeText';
import { useResolvedTheme } from '../../theme/themePreference';
import { CANVAS_THEME_PALETTES, canvasPaletteFor, canvasPriorityColor } from '../../theme/canvasPalette';
import { foldGraphAtPath } from '../foldGraphContext';
import { edgeTouchesConflictedClosedLedger } from '../nodes/closedMaterialLedgerPresentation';
import { withSolverStatusTitle } from '../../i18n/solverStatus';

const EMPTY_NODE_IDS: readonly string[] = [];

// 连接框：物质节点把连接区收成「图标+名称」一个整体(不含右侧更宽/更高的净流标)。
// → 从下方/侧下方进来的边连到「名称下方」而非穿过文字(否则箭头被名称挡住)；也不连到净流标那一头(看着脱节)。
// 主体框由当前 React Flow 实测，外部口或自动盈余的出现不会改变连接规则。
function box(node: InternalNode) {
  const px = node.internals.positionAbsolute.x, py = node.internals.positionAbsolute.y;
  const fw = node.measured?.width ?? 0, fh = node.measured?.height ?? 0;
  const body = materialBodyBoundsFromHandles(node.internals.handleBounds?.target);
  const bounds = connectionBoxAt(node.type, px, py, fw, fh, body);
  return { cx: bounds.cx, cy: bounds.cy, w: bounds.halfWidth, h: bounds.halfHeight };
}
// 本节点连接框中心→对方连接框中心 的连线与本框边的交点(把框当矩形)
function intersect(bounds: ReturnType<typeof box>, other: ReturnType<typeof box>) {
  const { cx, cy, w, h } = bounds;
  if (w < 1 || h < 1) return { x: cx, y: cy };
  const xx1 = (other.cx - cx) / (2 * w) - (other.cy - cy) / (2 * h);
  const yy1 = (other.cx - cx) / (2 * w) + (other.cy - cy) / (2 * h);
  const a = 1 / (Math.abs(xx1) + Math.abs(yy1) || 1);
  return { x: w * (a * xx1 + a * yy1) + cx, y: h * (-a * xx1 + a * yy1) + cy };
}
function sideOf(b: ReturnType<typeof box>, px: number, py: number): Position {
  if (px <= b.cx - b.w + 1) return Position.Left;
  if (px >= b.cx + b.w - 1) return Position.Right;
  if (py <= b.cy - b.h + 1) return Position.Top;
  return Position.Bottom;
}

type RateEdgeData = {
  streamInlet?: boolean;
  label?: string;
  pending?: boolean;
  thermalPending?: boolean;
  dir?: 'input' | 'output';
  undetermined?: boolean;
  priority?: number;
  temperatureC?: number;
  thermalSide?: string;
  temperatureChange?: { fromC?: number; toC?: number };
  /** 多种食物是互相替代的上限输入，不表示各项会同时消耗。 */
  maxAlternative?: boolean;
  driver?: { ratio: number; sub?: string; icon?: string; note?: string };
  inspectionPath?: readonly string[];
  /** 画中画按当前子图预先计算，避免自定义边误查主图的反向边。 */
  scopedHasReverse?: boolean;
  scopedPriorityMeaningful?: boolean;
  retiredBiologicalHeat?: boolean;
};

export function RateEdge({ id, source, target, markerStart, markerEnd, data, selected, interactionWidth }: EdgeProps) {
  useUnitPreferences();
  const { t: translate, i18n } = useTranslation('calculation');
  const { t: thermalText } = useTranslation('thermal');
  const resolvedTheme = useResolvedTheme();
  const canvasPalette = canvasPaletteFor(resolvedTheme);
  const localMarkerId = `oni-edge-arrow-${useId().replace(/:/g, '')}`;
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  const d = data as RateEdgeData | undefined;
  const highlighted = useStreamHighlight(st => st.edgeId === id);
  const solveDirty = useStore((st) => st.solveDirty);
  const traceEdge = useStore((st) => st.solveTrace.edges[id]);
  const nodeReasons = useStore((st) => st.solveTrace.nodeReasons);
  const indeterminateReason = traceEdge?.indeterminateReason
    ?? (d?.undetermined ? mergeIndeterminateReasons([nodeReasons?.[source], nodeReasons?.[target]]) : undefined);
  const rootNodes = useStore((st) => st.nodes);
  const rootEdges = useStore((st) => st.edges);
  const conflictedNodeIds = useStore((st) => st.conflict?.nodeIds ?? EMPTY_NODE_IDS);
  const scopedGraph = d?.inspectionPath?.length
    ? foldGraphAtPath(rootNodes, rootEdges, d.inspectionPath)
    : { nodes: rootNodes, edges: rootEdges };
  const localResultOnly = !!scopedGraph && edgeTouchesConflictedClosedLedger(
    scopedGraph.nodes,
    scopedGraph.edges,
    { source, target, data },
    new Set(conflictedNodeIds),
  );
  // 存在反向边(目标→源)→ 两节点间是双向:把这条弓成弧。反向那条的 si→ti 向量相反,同一公式自然弓向相反侧,
  //  两条就分成一个对称的「眼形/环」,两边速率标签都看得见(否则两条重合,只看得到一边)。
  const rootHasReverse = useStore((st) => st.edges.some((e) => e.source === target && e.target === source));
  const hasReverse = d?.scopedHasReverse ?? rootHasReverse;
  const tool = useStore((st) => st.tool);
  const priorityTool = tool === 'priority';
  const priorityLevel = useStore((st) => st.priorityLevel);
  const rootPriorityMeaningful = useStore((st) => isMeaningfulEdgePriority(st.nodes, st.edges, { id, source, target, data }));
  const priorityMeaningful = d?.scopedPriorityMeaningful ?? rootPriorityMeaningful;
  const activateEdge = useStore((st) => st.activateEdge);
  const { screenToFlowPosition } = useReactFlow();
  if (!s || !t) return null;
  const sourceBox = box(s);
  const targetBox = box(t);
  const si = intersect(sourceBox, targetBox);
  const ti = intersect(targetBox, sourceBox);
  let path: string, labelX: number, labelY: number;
  if (hasReverse) {
    const mx = (si.x + ti.x) / 2, my = (si.y + ti.y) / 2;
    const dx = ti.x - si.x, dy = ti.y - si.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;            // 单位法向
    const off = Math.min(46, len * 0.28);           // 弓出量:短边按比例、长边封顶
    labelX = mx + nx * off; labelY = my + ny * off; // 标签落在弧的中点(已离开重合线)
    path = `M ${si.x},${si.y} Q ${mx + nx * off * 2},${my + ny * off * 2} ${ti.x},${ti.y}`;
  } else {
    [path, labelX, labelY] = getBezierPath({
      sourceX: si.x, sourceY: si.y, sourcePosition: sideOf(sourceBox, si.x, si.y),
      targetX: ti.x, targetY: ti.y, targetPosition: sideOf(targetBox, ti.x, ti.y),
    });
  }

  if (d?.retiredBiologicalHeat) {
    return <>
      <BaseEdge id={id} path={path} interactionWidth={interactionWidth ?? 24}
        style={{ stroke: selected ? canvasPalette.edgeSelected : canvasPalette.edge, strokeWidth: 1.6, strokeDasharray: '5 4' }} />
      <EdgeLabelRenderer>
        <span data-oni-edge-label={id} data-oni-edge-result="inactive"
          className="nodrag nopan absolute whitespace-nowrap bg-paper px-1 text-[11px] font-semibold text-ink-soft"
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>
          {thermalText('retiredEdge')}
        </span>
      </EdgeLabelRenderer>
    </>;
  }

  // 配置已变化但尚未手动计算时，旧标签只能作为缓存存在，不能继续伪装成当前结果。
  const legacyTextTerms = buildLegacyEdgeTextTerms(translate);
  const localizeLegacyText = (text: string | undefined) => localizeLegacyEdgeText(
    text,
    i18n.resolvedLanguage ?? i18n.language,
    legacyTextTerms,
  );
  const producer = scopedGraph?.nodes.find(n=>n.id===source)?.data;
  const material = scopedGraph?.nodes.find(n=>n.id===target)?.data;
  const outlet = scopedGraph && material?.kind==='material' && producer?.kind==='process'
    ? streamOutlet(scopedGraph.nodes,scopedGraph.edges,target,material) : undefined;
  const inlet = outlet?.kind==='mix' && outlet.incoming.find(e=>e.id===id);
  const inletTemperature = d?.streamInlet && scopedGraph
    ? materialTemperaturePresentation(scopedGraph.nodes, scopedGraph.edges, source, solveDirty)
    : inlet && producer && material ? processInletPresentation(inlet,producer,material,solveDirty) : undefined;
  const inletText = inletTemperature?.visible && inletTemperature.valueC != null
    ? temperatureLabel(inletTemperature.valueC)
    : inletTemperature?.visible && inletTemperature.minimumC != null
      ? '≥' + temperatureLabel(inletTemperature.minimumC)
      : (inletTemperature?.visible && inletTemperature.variableName) || translate('edge.pending');
  const label = solveDirty && !d?.pending && !localResultOnly
    ? translate('edge.pending')
    : presentQuantityText(localizeLegacyText(d?.label) ?? '');
  const thermalSide = d?.thermalSide;
  const thermalTone = thermalEdgeTone(s.data, t.data, thermalSide);
  // thermalSide 只作为冷热方向与颜色元数据，不再复述在边标签上。
  // 边只显示数值与单位；具体是“液体加热器产热”“冷端吸热”等，由节点配置与公式详情解释。
  const thermalValue = !!thermalTone && !!label && /(?:M|k)?DTU\//.test(label);
  const thermalTotalClass = thermalTone === 'hot' ? 'text-codex-hot' : 'text-codex-cool';
  // 蛋转化驱动边:第二行=每蛋产量(肉 kcal/个、壳 kg/个),在转化名下方小一号淡显。
  const sub = localizeLegacyText(d?.driver?.sub);
  // 带 icon/note 的轻量驱动边:边中间显**图标 + 注记**(替代文字转化名)。
  const drvIcon = d?.driver?.icon;
  const drvNote = presentQuantityText(localizeLegacyText(d?.driver?.note) ?? '');
  const drvHeating = !!drvIcon && (
    d?.temperatureChange?.fromC != null && d.temperatureChange.toC != null
      ? d.temperatureChange.toC >= d.temperatureChange.fromC
      : (drvIcon.includes('temp_up') || drvIcon.includes('sublimation'))
  );
  // 待配(pending)连接边:从物质目录加进来、还没选配方覆盖 → **红虚线、无标签、无优先级**。
  const pending = !!d?.pending;
  const thermalPending = !!d?.thermalPending;
  // 优先级渲染:普通流量边(非待配)按优先级**染色**(5=灰、非5=冷暖色);
  //  优先度工具激活时,边上**显数字**(含灰色5,照搬游戏);工具关时只染色不显数字。
  const priority = d?.priority ?? 5;
  const isFlow = !pending && !thermalPending;          // 真·物质流量边(可设优先级)
  const showPri = priorityTool && isFlow && priorityMeaningful;
  const priColored = isFlow && priorityMeaningful && priority !== 5;
  const priorityStroke = canvasPriorityColor(resolvedTheme, priorityColor(priority));
  // 染色:待配=红;普通流量边非5→优先色;否则选中=maroon、默认=灰。
  // SVG stroke 使用明确色值。html-to-image / Safari 的 foreignObject 会偶发丢失 SVG 内的
  // CSS 变量作用域，曾出现“箭头仍在、线身消失”；明确色值也让独立导出 SVG 可直接复用。
  const stroke = pending ? canvasPalette.danger
    : priColored ? priorityStroke
    : selected ? canvasPalette.edgeSelected : canvasPalette.edge;
  // iOS Safari 对跨 SVG marker 引用及 context-stroke 支持不稳定。
  // 箭头使用与本边同属一个 SVG 的唯一 marker，并写入显式颜色，避免手机端只剩线而没有箭头。
  const markerStroke = priColored ? priorityStroke
    : selected ? canvasPalette.edgeSelected : canvasPalette.edge;
  const localMarkerUrl = `url(#${localMarkerId})`;
  const strokeW = highlighted ? 3 : selected ? 2.2 : priColored ? 2 : 1.6;
  const inspectionPath = d?.inspectionPath ?? [];
  const insidePreview = inspectionPath.length > 0;
  const labelActionEnabled = tool === 'hand'
    || tool === 'cut'
    || (!insidePreview && tool === 'priority' && priorityMeaningful);
  const labelActionTitle = tool === 'hand'
    ? d?.streamInlet ? i18n.t('detail:material.streams.title')
      : translate(d?.driver ? 'edgeSettings.title' : 'edge.actions.viewFormula')
    : tool === 'cut'
      ? translate('edge.actions.cut')
      : !insidePreview && tool === 'priority' && priorityMeaningful
        ? translate('edge.actions.setPriority', { priority: priorityLevel })
        : undefined;
  const labelCursor = tool === 'cut'
    ? 'var(--cut-cur), crosshair'
    : tool === 'priority'
      ? 'var(--prio-cur), crosshair'
      : 'pointer';

  return (
    <>
      <defs>
        <marker id={localMarkerId} viewBox="0 0 13 12" refX="11" refY="6" markerWidth="14" markerHeight="13"
          orient="auto-start-reverse" markerUnits="userSpaceOnUse">
          <path d="M1 3.6 Q 6.5 4.7 11 6 Q 6.5 7.3 1 8.4" fill="none" stroke={markerStroke}
            strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>
      {/* 外部边：输入/输出=单向灰箭头；未定向=双向箭头(store 在两端都挂了 marker)。
          pending=红虚线无箭头；其余实线。 */}
      <BaseEdge id={id} path={path}
        data-oni-edge-tone={pending ? 'danger' : priColored ? 'priority' : selected ? 'selected' : 'default'}
        data-oni-edge-priority={priColored ? priority : undefined}
        interactionWidth={interactionWidth ?? 24}
        markerStart={pending || !markerStart ? undefined : localMarkerUrl}
        markerEnd={pending || !markerEnd ? undefined : localMarkerUrl}
        style={{ stroke: highlighted ? canvasPalette.edgeSelected : stroke, strokeWidth: strokeW, strokeDasharray: pending ? '6 4' : undefined }} />
      {showPri && (
        <EdgeLabelRenderer>
          <div
            style={{ position: 'absolute', transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY + 14}px)`, pointerEvents: 'none' }}
            className="nodrag nopan"
          >
            {/* 优先级=游戏原生风格化数字图标(冷蓝→暖红渐变,5 已改灰=默认/中性);
                drop-shadow 加纸面描边光晕 + 浅阴影,保证浅底画布上可读、与边线分离 */}
            <img src={`/oni-icons/ui/priority/${priority}.png`} alt={translate('edge.priority', { priority })} title={translate('edge.priority', { priority })}
              className="h-[18px] w-auto object-contain"
              data-oni-export-filter={CANVAS_THEME_PALETTES.light.priorityIconFilter}
              style={{ filter: canvasPalette.priorityIconFilter }} />
          </div>
        </EdgeLabelRenderer>
      )}
      {(label || drvIcon) && (
        <EdgeLabelRenderer>
          <span
            aria-hidden="true"
            data-oni-edge-label={id}
            data-oni-edge-result={localResultOnly ? 'local' : 'final'}
            title={withSolverStatusTitle(labelActionTitle, !solveDirty && !localResultOnly ? indeterminateReason : undefined)}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              if (!labelActionEnabled) return;
              event.stopPropagation();
              const cutEnd = tool === 'cut' && !!d?.driver
                ? driverEdgeCutEndAt(
                    screenToFlowPosition({ x: event.clientX, y: event.clientY }),
                    { x: si.x, y: si.y },
                    { x: ti.x, y: ti.y },
                  )
                : undefined;
              activateEdge({ edgeId: id, groupPath: inspectionPath }, cutEnd);
            }}
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: labelActionEnabled ? 'auto' : 'none',
              cursor: labelCursor,
            }}
            className="nodrag nopan"
          >
            {/* 欠定边=斜体淡;其余=常规墨色。蛋转化:转化名上、每蛋产量下(两行居中)。
                汇流分支就地显示来料温度，其他温度由相邻物质节点承载。 */}
            <span className="flex flex-col items-center leading-tight">
              {inletTemperature && (
                <span title={i18n.t('detail:material.streams.title')}
                  onClick={event=>{
                    if (tool!=='hand') return;
                    event.stopPropagation();
                    activateEdge({edgeId:id, groupPath:inspectionPath},undefined,true);
                  }}
                  className={`whitespace-nowrap bg-paper px-1 text-[12px] font-bold ${inletTemperature?.visible && inletTemperature.status === 'resolved' ? 'text-blue-600' : 'text-purple-700'}`}
                  data-stream-inlet-temperature={id}>{inletText}</span>
              )}
              {drvIcon && (
                <>
                  <img src={drvIcon} alt="" className="oni-mat-icon h-7 w-7 object-contain" onError={(e) => (e.currentTarget.style.display = 'none')} />
                  {drvNote && <span className={`text-[11px] font-bold leading-none ${drvHeating ? 'text-codex-hot' : 'text-codex-cool'}`}
                    style={{ textShadow: '0 1px 2px var(--color-paper), 0 0 3px var(--color-paper)' }}>{drvNote}</span>}
                </>
              )}
              {thermalValue ? (
                <span className={`whitespace-nowrap rounded-[3px] bg-paper px-1 text-[11px] ${localResultOnly ? 'font-medium italic text-danger opacity-75' : `font-bold ${thermalTotalClass}`}`}>{label}</span>
              ) : (
                <>
                  {label && <span className={`whitespace-nowrap rounded-[3px] bg-paper px-1 text-[11px] ${d?.undetermined || solveDirty || localResultOnly ? 'font-medium italic text-ink-soft opacity-70' : 'font-semibold text-ink-soft'}`}>{d?.maxAlternative ? translate('edge.maximum', { label }) : label}</span>}
                </>
              )}
              {localResultOnly && label && (
                <span className="whitespace-nowrap rounded-[3px] bg-paper px-1 text-[9px] font-black text-danger opacity-80">
                  {translate('edge.localResult')}
                </span>
              )}
              {sub && <span className="whitespace-nowrap rounded-[3px] bg-paper px-1 text-[10px] font-medium text-ink-soft opacity-70">{sub}</span>}
            </span>
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
