// 物质主体连接框回归：pnpm exec tsx src/graph/materialConnectionGeometry.check.ts
import type { Edge } from '@xyflow/react';
import { connectionBoxAt, layoutAutoPlacedNodes, AUTO_PLACEMENT_MIN_GAP, type AutoPlacementNode } from './autoPlacement';

let failures = 0;
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-6;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const body = { x: 0, y: 0, width: 96, height: 84.5 };
for (const [label, outerWidth] of [
  ['无附属口', 96],
  ['整数盈余自动输出', 220],
  ['显式外部输出', 180],
  ['折叠系统输出', 160],
  ['物流输出', 280],
] as const) {
  const box = connectionBoxAt('material', 20, 30, outerWidth, 84.5, body);
  check(`${label}都只连接同一个实际物质主体，不连接右侧附属标记`,
    near(box.x, 20) && near(box.width, 96) && near(box.cx, 68)
    && near(box.y, 30) && near(box.height, 84.5));
}

const tallIndicator = connectionBoxAt('material', 20, 30, 240, 120,
  { x: 0, y: 32, width: 60, height: 56 });
check('附属说明更高时，连线跟随主体真实的垂直位置和高度',
  near(tallIndicator.x, 20) && near(tallIndicator.y, 62)
  && near(tallIndicator.cx, 50) && near(tallIndicator.cy, 90)
  && near(tallIndicator.height, 56));

const processBox = connectionBoxAt('process', 20, 30, 180, 100, body);
check('非物质节点继续使用完整外框，不采用物质测量',
  near(processBox.width, 180) && near(processBox.height, 100) && near(processBox.cx, 110));

const node = (id: string, type: 'material' | 'process', x: number, width: number,
  autoPlacement?: AutoPlacementNode['autoPlacement']): AutoPlacementNode => ({
  id, type, position: { x, y: 0 }, measured: { width, height: 90 },
  data: type === 'material'
    ? { kind: 'material', materialId: 'Water' }
    : { kind: 'process', processId: 'test' },
  ...(autoPlacement ? { autoPlacement } : {}),
});
const edge = (id: string, source: string, target: string): Edge => ({ id, source, target, data: { label: '100%' } });
const bodyBounds = new Map([['material', { x: 0, y: 10, width: 60, height: 70 }]]);
const ordinaryMaterial = node('material', 'material', 0, 240);
const externalMaterial = { ...ordinaryMaterial,
  data: { kind: 'material' as const, materialId: 'Water', externalPort: { mode: 'balance' as const, dir: 'out' as const } } };
for (const [label, material] of [['自动盈余', ordinaryMaterial], ['显式输出', externalMaterial]] as const) {
  const result = layoutAutoPlacedNodes([
    node('source', 'process', -360, 180), material,
    node('sink', 'process', 400, 180, { anchorId: 'material', edgeId: 'out', direction: 'right' }),
  ], [edge('in', 'source', 'material'), edge('out', 'material', 'sink')], new Map(), bodyBounds);
  check(`${label}的下游自动放置都从主体右缘计算边距`,
    near(result.positions.get('sink')?.x, 60 + AUTO_PLACEMENT_MIN_GAP));
}

const child = layoutAutoPlacedNodes([
  node('source', 'process', -360, 180), node('sink', 'process', 400, 180),
  node('material', 'material', 160, 240, { anchorId: 'sink', edgeId: 'out', direction: 'left' }),
], [edge('in', 'source', 'material'), edge('out', 'material', 'sink')], new Map(), bodyBounds);
check('左侧新增物质也按主体右缘定位，而非输出标记的右缘',
  near(child.positions.get('material')?.x, 400 - AUTO_PLACEMENT_MIN_GAP - 60));

const siblings = layoutAutoPlacedNodes([
  node('source', 'process', -360, 180), ordinaryMaterial,
  node('existing', 'process', 280, 180),
  node('added', 'process', 600, 180, { anchorId: 'material', edgeId: 'new-out', direction: 'right' }),
], [edge('in', 'source', 'material'), edge('out', 'material', 'existing'), edge('new-out', 'material', 'added')],
new Map(), bodyBounds);
check('同侧新增节点按同一个主体框继承已有列距，不因输出标记扩宽而错列',
  near(siblings.positions.get('added')?.x, 280));

console.log(failures === 0 ? '\n物质主体连接框回归全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
