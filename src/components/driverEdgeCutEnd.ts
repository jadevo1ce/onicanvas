export type DriverEdgeCutEnd = 'source' | 'target';

type Point = { x: number; y: number };

/** 驱动边以几何中点分区：靠 source 是输入端，靠 target 是输出端。 */
export function driverEdgeCutEndAt(pointer: Point, source: Point, target: Point): DriverEdgeCutEnd {
  const sourceDistance = Math.hypot(pointer.x - source.x, pointer.y - source.y);
  const targetDistance = Math.hypot(pointer.x - target.x, pointer.y - target.y);
  return sourceDistance <= targetDistance ? 'source' : 'target';
}
