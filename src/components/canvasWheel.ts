import type { Viewport, XYPosition } from '@xyflow/react';

type CanvasWheelEvent = Pick<WheelEvent, 'deltaMode' | 'deltaX' | 'deltaY' | 'ctrlKey' | 'metaKey' | 'timeStamp'>;

/** WheelEvent 没有设备类型；按离散步进识别滚轮，并保留整段触控板手势。 */
export function createMouseWheelClassifier() {
  let lastTrackpadAt = -Infinity;

  return (event: CanvasWheelEvent): boolean => {
    // 捏合和原有的 ⌘/Ctrl + 滚轮缩放继续由 React Flow 处理。
    if (event.ctrlKey || event.metaKey) return false;
    if (event.deltaY === 0 && event.deltaX === 0) return false;
    if (event.deltaMode !== 0) return event.deltaY !== 0 && event.deltaX === 0;

    const delta = Math.abs(event.deltaY);
    const isTrackpad = event.deltaX !== 0 || delta < 40 || !Number.isInteger(delta);
    // 快速竖向滑动也可能产生较大的整数 delta，不能在手势中途改成缩放。
    if (isTrackpad || event.timeStamp - lastTrackpadAt < 250) {
      lastTrackpadAt = event.timeStamp;
      return false;
    }
    return true;
  };
}

export function mouseWheelViewport(
  viewport: Viewport,
  event: Pick<WheelEvent, 'deltaY' | 'deltaMode'>,
  pointer: XYPosition,
  minZoom: number,
  maxZoom: number,
): Viewport {
  // 与 React Flow 的滚轮缩放速度一致，按像素 / 行 / 页归一化。
  const unit = event.deltaMode === 1 ? 0.05 : event.deltaMode === 2 ? 1 : 0.002;
  const zoom = Math.min(maxZoom, Math.max(minZoom, viewport.zoom * 2 ** (-event.deltaY * unit)));
  const ratio = zoom / viewport.zoom;
  return {
    x: pointer.x - (pointer.x - viewport.x) * ratio,
    y: pointer.y - (pointer.y - viewport.y) * ratio,
    zoom,
  };
}
