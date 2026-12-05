// 标签感知自动放置回归：node --import tsx src/graph/autoPlacement.check.ts
import type { Edge } from '@xyflow/react';
import type { AppNodeData } from '../types';
import {
  AUTO_PLACEMENT_COLLISION_GUARD,
  AUTO_PLACEMENT_MAX_CROSS_AXIS_SHIFT,
  AUTO_PLACEMENT_MAX_GAP,
  AUTO_PLACEMENT_LABEL_GUARD,
  AUTO_PLACEMENT_MIN_GAP,
  connectionBoxAt,
  layoutAutoPlacedNodes,
  requiredVisibleEdgeGap,
  type AutoPlacementNode,
} from './autoPlacement';

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-6;
const node = (
  id: string,
  type: 'material' | 'process',
  x: number,
  y: number,
  width: number,
  height: number,
  autoPlacement?: AutoPlacementNode['autoPlacement'],
): AutoPlacementNode => ({
  id,
  type,
  position: { x, y },
  measured: { width, height },
  data: (type === 'material'
    ? { kind: 'material', materialId: 'Water' }
    : { kind: 'process', processId: 'test' }) as AppNodeData,
  ...(autoPlacement ? { autoPlacement } : {}),
});
const edge = (id: string, source: string, target: string, label: string): Edge => ({
  id,
  source,
  target,
  data: { label },
});

check('保护区公式至少保留短边，并在长标签两侧各保留保护区',
  requiredVisibleEdgeGap(20) === AUTO_PLACEMENT_MIN_GAP
  && requiredVisibleEdgeGap(140) === 140 + AUTO_PLACEMENT_LABEL_GUARD * 2
  && requiredVisibleEdgeGap(1000) === AUTO_PLACEMENT_MAX_GAP);

const measuredBody = { x: 0, y: 0, width: 96, height: 84.5 };
const closedMaterialBox = connectionBoxAt('material', 20, 30, 96, 84.5, measuredBody);
check('物质按完整主体宽度连接，不把英文名称或温度的中心钳在左侧 24px',
  near(closedMaterialBox.x, 20)
  && near(closedMaterialBox.width, 96)
  && near(closedMaterialBox.cx, 68));
check('带温度的物质保留完整主体高度，下方箭头不会进入节点文字',
  near(closedMaterialBox.y, 30)
  && near(closedMaterialBox.height, 84.5)
  && near(closedMaterialBox.y + closedMaterialBox.height, 114.5));
const ordinaryMaterialBox = connectionBoxAt('material', 20, 30, 160, 92);
check('主体尚未测量的首帧保守排除附属图标，不使用完整外框',
  near(ordinaryMaterialBox.width, 48)
  && near(ordinaryMaterialBox.cx, 44)
  && near(ordinaryMaterialBox.height, 72)
  && near(ordinaryMaterialBox.cy, 76));
const processBox = connectionBoxAt('process', 20, 30, 180, 100, measuredBody);
check('物质主体测量不能改变非物质节点原有的全尺寸几何',
  near(processBox.width, 180)
  && near(processBox.height, 100)
  && near(processBox.cx, 110));

const closedAnchor = layoutAutoPlacedNodes(
  [
    node('upstream', 'process', -360, 0, 180, 90),
    node('closed', 'material', 0, 0, 96, 84.5),
    node('driver', 'process', 340, 0, 180, 90, { anchorId: 'closed', edgeId: 'closed-out', direction: 'right' }),
  ],
  [edge('closed-in', 'upstream', 'closed', '输入'), edge('closed-out', 'closed', 'driver', '输出')],
  new Map(), new Map([['closed', measuredBody]]),
);
check('自动放置与实际连线一致，从闭合主体真实右缘留出最小边距',
  near(closedAnchor.positions.get('driver')?.x, 96 + AUTO_PLACEMENT_MIN_GAP));

const closedChild = layoutAutoPlacedNodes(
  [
    node('driver', 'process', 400, 0, 180, 90),
    node('upstream', 'process', -360, 0, 180, 90),
    node('closed', 'material', 160, 0, 96, 84.5, { anchorId: 'driver', edgeId: 'closed-out', direction: 'left' }),
  ],
  [edge('closed-in', 'upstream', 'closed', '输入'), edge('closed-out', 'closed', 'driver', '输出')],
  new Map(), new Map([['closed', measuredBody]]),
);
check('左侧新增闭合物质按真实宽度定位，不把边距挤进物质标签内',
  near(closedChild.positions.get('closed')?.x, 400 - AUTO_PLACEMENT_MIN_GAP - 96));

const explicitPort = node('open', 'material', 0, 0, 160, 92);
explicitPort.data = { kind: 'material', materialId: 'Water', externalPort: { mode: 'balance', dir: 'out' } };
const explicitAnchor = layoutAutoPlacedNodes(
  [
    node('upstream', 'process', -360, 0, 180, 90),
    explicitPort,
    node('driver', 'process', 340, 0, 180, 90, { anchorId: 'open', edgeId: 'open-out', direction: 'right' }),
  ],
  [edge('open-in', 'upstream', 'open', '输入'), edge('open-out', 'open', 'driver', '输出')],
);
check('纯函数未提供主体测量时仍可使用保守框，不按闭合拓扑扩大',
  near(explicitAnchor.positions.get('driver')?.x, 48 + AUTO_PLACEMENT_MIN_GAP));

const right = layoutAutoPlacedNodes(
  [
    node('anchor', 'material', 0, 0, 96, 72),
    node('driver', 'process', 340, 0, 180, 90, { anchorId: 'anchor', edgeId: 'e1', direction: 'right' }),
  ],
  [edge('e1', 'anchor', 'driver', '流量')],
  new Map([['e1', 120]]),
);
check('右侧新节点按物质连接框右缘、标签宽度和保护区精确放置',
  near(right.positions.get('driver')?.x, 48 + 120 + AUTO_PLACEMENT_LABEL_GUARD * 2));

const left = layoutAutoPlacedNodes(
  [
    node('anchor', 'material', 400, 0, 96, 72),
    node('driver', 'process', 60, 0, 160, 90, { anchorId: 'anchor', edgeId: 'e1', direction: 'left' }),
  ],
  [edge('e1', 'driver', 'anchor', '短')],
  new Map([['e1', 40]]),
);
check('左侧新节点按自身真实宽度与最小保护距离放置',
  near(left.positions.get('driver')?.x, 400 - AUTO_PLACEMENT_MIN_GAP - 160));

const siblings = layoutAutoPlacedNodes(
  [
    node('driver', 'process', 200, 100, 180, 90),
    node('a', 'material', 520, 50, 80, 72, { anchorId: 'driver', edgeId: 'ea', direction: 'right' }),
    node('b', 'material', 520, 160, 80, 72, { anchorId: 'driver', edgeId: 'eb', direction: 'right' }),
  ],
  [edge('ea', 'driver', 'a', '短'), edge('eb', 'driver', 'b', '很长的边标签')],
  new Map([['ea', 60], ['eb', 150]]),
);
check('同侧多端口取最长标签距离并保持整列对齐',
  near(siblings.positions.get('a')?.x, 380 + 150 + AUTO_PLACEMENT_LABEL_GUARD * 2)
  && near(siblings.positions.get('a')?.x, siblings.positions.get('b')?.x ?? NaN));

const incrementalSibling = layoutAutoPlacedNodes(
  [
    node('driver', 'process', 200, 100, 180, 90),
    node('existing', 'material', 484, 20, 80, 72),
    node('added', 'material', 520, 70, 80, 72, { anchorId: 'driver', edgeId: 'e-added', direction: 'right' }),
  ],
  [edge('e-existing', 'driver', 'existing', '已有端口'), edge('e-added', 'driver', 'added', '新端口')],
  new Map([['e-added', 40]]),
);
check('节点建好后新增端口沿用已有列距，在竖向找空位而不是水平推远',
  near(incrementalSibling.positions.get('added')?.x, 484)
  && near(incrementalSibling.positions.get('added')?.y, 140));

const chained = layoutAutoPlacedNodes(
  [
    node('anchor', 'material', 0, 0, 96, 72),
    node('driver', 'process', 340, 0, 180, 90, { anchorId: 'anchor', edgeId: 'e1', direction: 'right' }),
    node('output', 'material', 660, 0, 80, 72, { anchorId: 'driver', edgeId: 'e2', direction: 'right' }),
  ],
  [edge('e1', 'anchor', 'driver', '输入'), edge('e2', 'driver', 'output', '输出')],
  new Map([['e1', 40], ['e2', 40]]),
);
check('两级生成链先放过程、再以过程的新位置放端口',
  near(chained.positions.get('driver')?.x, 48 + AUTO_PLACEMENT_MIN_GAP)
  && near(chained.positions.get('output')?.x, 48 + AUTO_PLACEMENT_MIN_GAP + 180 + AUTO_PLACEMENT_MIN_GAP));

const collided = layoutAutoPlacedNodes(
  [
    node('anchor', 'material', 0, 0, 96, 72),
    node('obstacle', 'process', 150, 0, 180, 90),
    node('driver', 'process', 340, 0, 160, 90, { anchorId: 'anchor', edgeId: 'e1', direction: 'right' }),
  ],
  [edge('e1', 'anchor', 'driver', '输入')],
  new Map([['e1', 40]]),
);
check('理想位置碰撞时只把新节点向外推过既有节点保护区',
  (collided.positions.get('driver')?.x ?? 0) >= 330 + AUTO_PLACEMENT_COLLISION_GUARD * 2);

const distantSibling = layoutAutoPlacedNodes(
  [
    node('anchor', 'process', 100, 100, 180, 90),
    node('existing', 'material', 1800, 80, 80, 72),
    node('added', 'material', 420, 180, 80, 72, { anchorId: 'anchor', edgeId: 'e-added', direction: 'right' }),
  ],
  [edge('e-existing', 'anchor', 'existing', '已有端口'), edge('e-added', 'anchor', 'added', '新端口')],
  new Map([['e-added', 40]]),
);
check('新增端口不会继承被用户拖得过远的既有端口列距',
  (distantSibling.positions.get('added')?.x ?? Infinity) <= 280 + AUTO_PLACEMENT_MAX_GAP);

const blockedUntilFarAway = layoutAutoPlacedNodes(
  [
    node('anchor', 'material', 0, 100, 96, 72),
    node('wide-obstacle', 'process', 120, 40, 620, 180),
    node('driver', 'process', 340, 100, 160, 90, { anchorId: 'anchor', edgeId: 'e1', direction: 'right' }),
  ],
  [edge('e1', 'anchor', 'driver', '输入')],
  new Map([['e1', 40]]),
);
const boundedPosition = blockedUntilFarAway.positions.get('driver');
check('水平障碍过宽时改为有界上下避让，不会把新图标推到远端',
  !!boundedPosition
  && boundedPosition.x <= 48 + AUTO_PLACEMENT_MAX_GAP
  && Math.abs(boundedPosition.y - 100) <= AUTO_PLACEMENT_MAX_CROSS_AXIS_SHIFT);

if (failures) process.exit(1);
console.log('\n标签感知自动放置回归全部通过 ✅');
