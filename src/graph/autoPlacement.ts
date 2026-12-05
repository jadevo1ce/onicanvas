import type { Edge, Node, XYPosition } from '@xyflow/react';
import type { AppNodeData } from '../types';
import { validMaterialBodyBounds, type MaterialBodyBounds } from './materialBodyGeometry';

export const AUTO_PLACEMENT_MIN_GAP = 104;
export const AUTO_PLACEMENT_LABEL_GUARD = 24;
export const AUTO_PLACEMENT_COLLISION_GUARD = 24;
/**
 * 自动生成节点与锚点连接框之间允许的最大水平距离。
 *
 * 旧实现会为了避开画布中间的所有节点不断向外累加位移；大型画布上一次碰撞链
 * 就可能把新物质/过程推到视野之外。超过这个距离后改走有限的上下错位，不再继续
 * 拉长边。
 */
export const AUTO_PLACEMENT_MAX_GAP = 420;
export const AUTO_PLACEMENT_MAX_CROSS_AXIS_SHIFT = 320;

export type AutoPlacementDirection = 'left' | 'right';

export type AutoPlacementMeta = {
  anchorId: string;
  edgeId: string;
  direction: AutoPlacementDirection;
};

export type AutoPlacementNode = Node<AppNodeData> & {
  /** 仅存在于首次生成到首次测量完成之间；不会写入文件、历史或本地存储。 */
  autoPlacement?: AutoPlacementMeta;
};

export type ConnectionBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  halfWidth: number;
  halfHeight: number;
};

/**
 * RateEdge 与自动放置共用的“视觉连接框”。所有物质统一使用图标、名称与温度的
 * 主体实测框，不把右侧输出/物流标记算进连接区，也不按闭合拓扑猜测 DOM 布局。
 * 外框仍留给碰撞、框选和视口；主体未测量的首帧使用保守的旧尺寸兜底。
 */
export function connectionBoxAt(
  nodeType: string | undefined,
  x: number,
  y: number,
  measuredWidth: number,
  measuredHeight: number,
  materialBody?: MaterialBodyBounds,
): ConnectionBox {
  if (nodeType === 'material' && validMaterialBodyBounds(materialBody)) {
    return {
      x: x + materialBody.x,
      y: y + materialBody.y,
      width: materialBody.width,
      height: materialBody.height,
      cx: x + materialBody.x + materialBody.width / 2,
      cy: y + materialBody.y + materialBody.height / 2,
      halfWidth: materialBody.width / 2,
      halfHeight: materialBody.height / 2,
    };
  }
  if (nodeType === 'material') {
    const height = Math.min(measuredHeight, 72);
    const halfWidth = Math.min(measuredWidth / 2, 24);
    const width = halfWidth * 2;
    const top = y + (measuredHeight - height) / 2;
    return {
      x,
      y: top,
      width,
      height,
      cx: x + halfWidth,
      cy: top + height / 2,
      halfWidth,
      halfHeight: height / 2,
    };
  }
  return {
    x,
    y,
    width: measuredWidth,
    height: measuredHeight,
    cx: x + measuredWidth / 2,
    cy: y + measuredHeight / 2,
    halfWidth: measuredWidth / 2,
    halfHeight: measuredHeight / 2,
  };
}

function finiteSize(node: AutoPlacementNode): { width: number; height: number } | undefined {
  const width = node.measured?.width ?? node.width;
  const height = node.measured?.height ?? node.height;
  return Number.isFinite(width) && Number.isFinite(height) && Number(width) > 0 && Number(height) > 0
    ? { width: Number(width), height: Number(height) }
    : undefined;
}

function textWidthEstimate(text: string, fontSize: number): number {
  let width = 0;
  for (const char of text) {
    if (/\s/u.test(char)) width += fontSize * 0.34;
    else if (/[\u2e80-\u9fff\uf900-\ufaff]/u.test(char)) width += fontSize;
    else if (/[A-ZMW@%]/u.test(char)) width += fontSize * 0.78;
    else if (/[ilI1.,:·]/u.test(char)) width += fontSize * 0.34;
    else width += fontSize * 0.6;
  }
  return width;
}

/** DOM 尚未给出宽度时使用的保守估算；真实浏览器宽度始终优先。 */
export function estimateEdgeLabelWidth(edge: Edge): number {
  const data = edge.data as {
    label?: string;
    maxAlternative?: boolean;
    thermalSide?: string;
    driver?: { sub?: string; icon?: string; note?: string };
  } | undefined;
  const label = data?.label ? `${data.maxAlternative ? 'max ' : ''}${data.label}` : '';
  const thermal = data?.thermalSide ?? '';
  const sub = data?.driver?.sub ?? '';
  const note = data?.driver?.note ?? '';
  const textWidth = Math.max(
    textWidthEstimate(label, 11),
    textWidthEstimate(thermal, 10),
    textWidthEstimate(sub, 10),
    textWidthEstimate(note, 11),
  );
  const iconWidth = data?.driver?.icon ? 28 : 0;
  return Math.ceil(Math.max(textWidth, iconWidth) + (textWidth > 0 ? 8 : 0));
}

export function requiredVisibleEdgeGap(labelWidth: number): number {
  return Math.min(AUTO_PLACEMENT_MAX_GAP, Math.max(
    AUTO_PLACEMENT_MIN_GAP,
    Math.max(0, labelWidth) + AUTO_PLACEMENT_LABEL_GUARD * 2,
  ));
}

type Rect = { x: number; y: number; width: number; height: number };

function inflate(rect: Rect, amount: number): Rect {
  return {
    x: rect.x - amount,
    y: rect.y - amount,
    width: rect.width + amount * 2,
    height: rect.height + amount * 2,
  };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y;
}

function overlapArea(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function sideSiblingId(
  edge: Edge,
  anchorId: string,
  direction: AutoPlacementDirection,
): string | undefined {
  if (direction === 'right' && edge.source === anchorId) return edge.target;
  if (direction === 'left' && edge.target === anchorId) return edge.source;
  return undefined;
}

function visibleGapBetween(
  anchor: ConnectionBox,
  sibling: ConnectionBox,
  direction: AutoPlacementDirection,
): number {
  return direction === 'right'
    ? sibling.x - (anchor.x + anchor.width)
    : anchor.x - (sibling.x + sibling.width);
}

/**
 * 增量新端口优先与已有同侧端口保持同一列，再在竖向找最近的空位。
 * 这些旧端口不是需要“水平绕过”的障碍物，而是同一组的布局参考。
 */
function nearestFreeSiblingY(
  base: Rect,
  siblingRects: readonly Rect[],
  anchorCenterY: number,
): number {
  if (siblingRects.length === 0) return base.y;
  const separation = AUTO_PLACEMENT_COLLISION_GUARD * 2;
  const candidates = new Set<number>([base.y]);
  for (const sibling of siblingRects) {
    candidates.add(sibling.y - separation - base.height);
    candidates.add(sibling.y + sibling.height + separation);
  }
  const isFree = (y: number) => {
    const candidate = { ...base, y };
    return siblingRects.every((sibling) => !overlaps(candidate, inflate(sibling, separation)));
  };
  const preferUp = base.y + base.height / 2 <= anchorCenterY;
  const ordered = [...candidates].filter(isFree).sort((a, b) => {
    const distance = Math.abs(a - base.y) - Math.abs(b - base.y);
    if (Math.abs(distance) > 1e-6) return distance;
    return preferUp ? a - b : b - a;
  });
  return ordered.find((y) => Math.abs(y - base.y) <= AUTO_PLACEMENT_MAX_CROSS_AXIS_SHIFT) ?? base.y;
}

function withPosition(node: AutoPlacementNode, position: XYPosition): AutoPlacementNode {
  return { ...node, position };
}

export type AutoPlacementResult = {
  positions: Map<string, XYPosition>;
  settledNodeIds: Set<string>;
};

/**
 * 对本次新建节点做一次性收口：
 * - 单边间距 = 标签实际宽度 + 两侧保护区；
 * - 同一锚点同一侧的兄弟节点按最长标签整列对齐；
 * - 遇到既有节点只向外扩展，不移动用户已有节点；
 * - 支持“既有物质 → 新过程 → 新端口”的两级生成链。
 */
export function layoutAutoPlacedNodes(
  nodes: readonly AutoPlacementNode[],
  edges: readonly Edge[],
  measuredLabelWidths: ReadonlyMap<string, number> = new Map(),
  materialBodies: ReadonlyMap<string, MaterialBodyBounds> = new Map(),
): AutoPlacementResult {
  const marked = nodes.filter((node) => !!node.autoPlacement && !node.hidden);
  if (marked.length === 0) return { positions: new Map(), settledNodeIds: new Set() };

  const originalById = new Map(nodes.map((node) => [node.id, node] as const));
  const workingById = new Map(nodes.map((node) => [node.id, node] as const));
  const edgeById = new Map(edges.map((edge) => [edge.id, edge] as const));
  const markedIds = new Set(marked.map((node) => node.id));
  const positions = new Map<string, XYPosition>();
  const settledNodeIds = new Set<string>();
  const pending = new Set(markedIds);

  // 已经稳定的节点才参与碰撞；尚待布局的临时坐标不应把同一批新节点推得越来越远。
  const occupiedIds = new Set(nodes.filter((node) => !markedIds.has(node.id) && !node.hidden).map((node) => node.id));

  for (let pass = 0; pass <= marked.length && pending.size > 0; pass += 1) {
    const ready = [...pending].filter((nodeId) => {
      const anchorId = workingById.get(nodeId)?.autoPlacement?.anchorId;
      return !!anchorId && (!markedIds.has(anchorId) || settledNodeIds.has(anchorId));
    });
    if (ready.length === 0) break;

    const groups = new Map<string, string[]>();
    for (const nodeId of ready) {
      const meta = workingById.get(nodeId)!.autoPlacement!;
      const key = `${meta.anchorId}|${meta.direction}`;
      const ids = groups.get(key) ?? [];
      ids.push(nodeId);
      groups.set(key, ids);
    }

    for (const nodeIds of groups.values()) {
      const first = workingById.get(nodeIds[0])!;
      const meta = first.autoPlacement!;
      const anchor = workingById.get(meta.anchorId);
      const anchorSize = anchor ? finiteSize(anchor) : undefined;
      if (!anchor || !anchorSize || nodeIds.some((id) => !finiteSize(workingById.get(id)!))) continue;

      const anchorBox = connectionBoxAt(
        anchor.type,
        anchor.position.x,
        anchor.position.y,
        anchorSize.width,
        anchorSize.height,
        materialBodies.get(anchor.id),
      );
      const siblingIds = new Set(edges.flatMap((edge) => {
        const siblingId = sideSiblingId(edge, meta.anchorId, meta.direction);
        return siblingId && occupiedIds.has(siblingId) ? [siblingId] : [];
      }));
      const existingSiblingGaps = [...siblingIds].flatMap((siblingId) => {
        const sibling = workingById.get(siblingId);
        const siblingSize = sibling ? finiteSize(sibling) : undefined;
        if (!sibling || !siblingSize) return [];
        const siblingBox = connectionBoxAt(
          sibling.type,
          sibling.position.x,
          sibling.position.y,
          siblingSize.width,
          siblingSize.height,
          materialBodies.get(sibling.id),
        );
        const siblingGap = visibleGapBetween(anchorBox, siblingBox, meta.direction);
        return siblingGap >= 0 ? [siblingGap] : [];
      });
      const gap = Math.min(AUTO_PLACEMENT_MAX_GAP, Math.max(...nodeIds.map((id) => {
        const edgeId = workingById.get(id)!.autoPlacement!.edgeId;
        const edge = edgeById.get(edgeId);
        const labelWidth = measuredLabelWidths.get(edgeId) ?? (edge ? estimateEdgeLabelWidth(edge) : 0);
        return requiredVisibleEdgeGap(labelWidth);
      }), ...existingSiblingGaps));

      const basePositions = new Map<string, XYPosition>();
      const siblingRects: Rect[] = [...siblingIds].flatMap((siblingId) => {
        const sibling = workingById.get(siblingId);
        const siblingSize = sibling ? finiteSize(sibling) : undefined;
        return sibling && siblingSize ? [{
          x: sibling.position.x,
          y: sibling.position.y,
          width: siblingSize.width,
          height: siblingSize.height,
        }] : [];
      });
      for (const nodeId of nodeIds) {
        const node = workingById.get(nodeId)!;
        const size = finiteSize(node)!;
        const childBox = connectionBoxAt(
          node.type, node.position.x, node.position.y, size.width, size.height, materialBodies.get(node.id),
        );
        const x = meta.direction === 'right'
          ? anchorBox.x + anchorBox.width + gap - (childBox.x - node.position.x)
          : anchorBox.x - gap - childBox.width - (childBox.x - node.position.x);
        const y = nearestFreeSiblingY(
          { x, y: node.position.y, width: size.width, height: size.height },
          siblingRects,
          anchorBox.cy,
        );
        basePositions.set(nodeId, { x, y });
        siblingRects.push({ x, y, width: size.width, height: size.height });
      }

      const maxOutwardShift = Math.max(0, AUTO_PLACEMENT_MAX_GAP - gap);
      let outwardShift = 0;
      for (let collisionPass = 0; collisionPass < 24; collisionPass += 1) {
        let requiredShift = 0;
        for (const nodeId of nodeIds) {
          const node = workingById.get(nodeId)!;
          const size = finiteSize(node)!;
          const base = basePositions.get(nodeId)!;
          const candidate = inflate({
            x: base.x + (meta.direction === 'right' ? outwardShift : -outwardShift),
            y: base.y,
            width: size.width,
            height: size.height,
          }, AUTO_PLACEMENT_COLLISION_GUARD);
          for (const occupiedId of occupiedIds) {
            if (occupiedId === meta.anchorId) continue;
            const occupied = workingById.get(occupiedId);
            const occupiedSize = occupied ? finiteSize(occupied) : undefined;
            if (!occupied || !occupiedSize) continue;
            const obstacle = inflate({
              x: occupied.position.x,
              y: occupied.position.y,
              width: occupiedSize.width,
              height: occupiedSize.height,
            }, AUTO_PLACEMENT_COLLISION_GUARD);
            if (!overlaps(candidate, obstacle)) continue;
            const shift = meta.direction === 'right'
              ? obstacle.x + obstacle.width - candidate.x
              : candidate.x + candidate.width - obstacle.x;
            requiredShift = Math.max(requiredShift, shift + 1);
          }
        }
        if (requiredShift <= 0) break;
        outwardShift = Math.min(maxOutwardShift, outwardShift + requiredShift);
        if (outwardShift >= maxOutwardShift) break;
      }

      // 水平避让触及上限后，优先在锚点附近上下错位。候选点只来自障碍物边缘，
      // 因而不会逐像素扫描；若局部区域完全塞满，则选重叠面积最小的有界位置，
      // 也绝不再把节点抛到画布远端。
      const obstacles = [...occupiedIds].flatMap((occupiedId) => {
        if (occupiedId === meta.anchorId) return [];
        const occupied = workingById.get(occupiedId);
        const occupiedSize = occupied ? finiteSize(occupied) : undefined;
        return occupied && occupiedSize ? [inflate({
          x: occupied.position.x,
          y: occupied.position.y,
          width: occupiedSize.width,
          height: occupiedSize.height,
        }, AUTO_PLACEMENT_COLLISION_GUARD)] : [];
      });
      const verticalCandidates = new Set<number>([0]);
      for (const nodeId of nodeIds) {
        const node = workingById.get(nodeId)!;
        const size = finiteSize(node)!;
        const base = basePositions.get(nodeId)!;
        const candidate = inflate({
          x: base.x + (meta.direction === 'right' ? outwardShift : -outwardShift),
          y: base.y,
          width: size.width,
          height: size.height,
        }, AUTO_PLACEMENT_COLLISION_GUARD);
        for (const obstacle of obstacles) {
          verticalCandidates.add(obstacle.y - (candidate.y + candidate.height) - 1);
          verticalCandidates.add(obstacle.y + obstacle.height - candidate.y + 1);
        }
      }
      const boundedVerticalCandidates = [...verticalCandidates]
        .filter((shift) => Math.abs(shift) <= AUTO_PLACEMENT_MAX_CROSS_AXIS_SHIFT);
      const scoreVerticalShift = (verticalShift: number) => {
        let score = 0;
        for (const nodeId of nodeIds) {
          const node = workingById.get(nodeId)!;
          const size = finiteSize(node)!;
          const base = basePositions.get(nodeId)!;
          const candidate = inflate({
            x: base.x + (meta.direction === 'right' ? outwardShift : -outwardShift),
            y: base.y + verticalShift,
            width: size.width,
            height: size.height,
          }, AUTO_PLACEMENT_COLLISION_GUARD);
          for (const obstacle of obstacles) score += overlapArea(candidate, obstacle);
        }
        return score;
      };
      const preferUp = nodeIds.reduce((sum, nodeId) => {
        const node = workingById.get(nodeId)!;
        const size = finiteSize(node)!;
        return sum + basePositions.get(nodeId)!.y + size.height / 2;
      }, 0) / nodeIds.length <= anchorBox.cy;
      const verticalShift = boundedVerticalCandidates.sort((a, b) => {
        const score = scoreVerticalShift(a) - scoreVerticalShift(b);
        if (Math.abs(score) > 1e-6) return score;
        const distance = Math.abs(a) - Math.abs(b);
        if (Math.abs(distance) > 1e-6) return distance;
        return preferUp ? a - b : b - a;
      })[0] ?? 0;

      for (const nodeId of nodeIds) {
        const node = workingById.get(nodeId)!;
        const base = basePositions.get(nodeId)!;
        const position = {
          x: base.x + (meta.direction === 'right' ? outwardShift : -outwardShift),
          y: base.y + verticalShift,
        };
        positions.set(nodeId, position);
        workingById.set(nodeId, withPosition(node, position));
        settledNodeIds.add(nodeId);
        pending.delete(nodeId);
        occupiedIds.add(nodeId);
      }
    }
  }

  // 锚点或新节点尚未测量时继续保留标记，下一次 React Flow dimensions change 后再处理。
  for (const nodeId of [...settledNodeIds]) {
    if (!originalById.has(nodeId)) settledNodeIds.delete(nodeId);
  }
  return { positions, settledNodeIds };
}
