import { strict as assert } from 'node:assert';
import { createMouseWheelClassifier, mouseWheelViewport } from './canvasWheel';

const wheel = (overrides: Partial<WheelEvent> = {}) => ({
  deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false, metaKey: false, timeStamp: 1000,
  ...overrides,
});

for (const deltaMode of [0, 1, 2]) {
  const isMouseWheel = createMouseWheelClassifier();
  const deltaY = deltaMode === 0 ? 100 : 3;
  assert.ok(isMouseWheel(wheel({ deltaMode, deltaY })), `向下滚轮，deltaMode=${deltaMode}`);
  assert.ok(isMouseWheel(wheel({ deltaMode, deltaY: -deltaY })), `向上滚轮，deltaMode=${deltaMode}`);
}

for (const event of [
  wheel({ deltaY: 0 }),
  wheel({ deltaY: 12 }),
  wheel({ deltaY: 64.5 }),
  wheel({ deltaX: 7 }),
  wheel({ deltaX: 100, deltaY: 0 }),
  wheel({ ctrlKey: true }),
  wheel({ metaKey: true }),
]) {
  assert.equal(createMouseWheelClassifier()(event), false, JSON.stringify(event));
}

const isMouseWheel = createMouseWheelClassifier();
assert.equal(isMouseWheel(wheel({ deltaY: 8, timeStamp: 1000 })), false);
assert.equal(isMouseWheel(wheel({ deltaY: 100, timeStamp: 1016 })), false, '快速竖向触控板滑动保持平移');
assert.equal(isMouseWheel(wheel({ deltaY: 80, timeStamp: 1200 })), false, '连续滑动延长手势识别');
assert.equal(isMouseWheel(wheel({ deltaY: 40, timeStamp: 1400 })), false, '触控板惯性滚动保持平移');
assert.equal(isMouseWheel(wheel({ timeStamp: 1700 })), true, '手势结束后可切回鼠标滚轮');

const viewport = { x: -120, y: 80, zoom: 1.5 };
const pointer = { x: 360, y: 240 };
for (const deltaY of [-100, 100]) {
  const next = mouseWheelViewport(viewport, wheel({ deltaY }), pointer, 0.1, 4);
  assert.equal(next.zoom > viewport.zoom, deltaY < 0, '上滚放大，下滚缩小');
  assert.ok(Math.abs((pointer.x - next.x) / next.zoom - (pointer.x - viewport.x) / viewport.zoom) < 1e-10);
  assert.ok(Math.abs((pointer.y - next.y) / next.zoom - (pointer.y - viewport.y) / viewport.zoom) < 1e-10);
}
assert.equal(mouseWheelViewport(viewport, wheel({ deltaY: -1e6 }), pointer, 0.1, 4).zoom, 4);
assert.equal(mouseWheelViewport(viewport, wheel({ deltaY: 1e6 }), pointer, 0.1, 4).zoom, 0.1);
assert.deepEqual(mouseWheelViewport(viewport, wheel({ deltaY: 0 }), pointer, 0.1, 4), viewport);
assert.equal(
  mouseWheelViewport(viewport, wheel({ deltaY: 4, deltaMode: 1 }), pointer, 0.1, 4).zoom,
  mouseWheelViewport(viewport, wheel({ deltaY: 100 }), pointer, 0.1, 4).zoom,
  '行单位与像素单位使用相同缩放速度',
);

console.log('✅ 鼠标滚轮识别、触控板手势保持、光标中心缩放及缩放边界全部通过');
