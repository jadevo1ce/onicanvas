import { canvasHintMode, hasConnectedDriverPair } from './canvasHintPriority';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
};

const base = {
  hasNotice: false,
  hasPlacement: false,
  hasBlockingError: false,
  showEmptyCanvas: false,
  showConnectionOnboarding: false,
  paletteOpen: false,
  hasPanelSelection: false,
  materialSelected: false,
};

check(
  '节点详情保持打开时，阻断错误仍优先显示',
  canvasHintMode({
    ...base,
    hasBlockingError: true,
    paletteOpen: true,
    hasPanelSelection: true,
  }) === 'blocking-error',
);

check(
  '空闲建造菜单不能覆盖阻断错误',
  canvasHintMode({
    ...base,
    hasBlockingError: true,
    paletteOpen: true,
  }) === 'blocking-error',
);

check(
  '空画布入口取代普通快捷键提示',
  canvasHintMode({
    ...base,
    showEmptyCanvas: true,
  }) === 'empty-canvas',
);

check(
  '阻断错误仍优先于空画布入口',
  canvasHintMode({
    ...base,
    hasBlockingError: true,
    showEmptyCanvas: true,
  }) === 'blocking-error',
);

check(
  '尚未形成驱动链时引导优先于建造菜单和物质合并提示',
  canvasHintMode({
    ...base,
    showConnectionOnboarding: true,
    paletteOpen: true,
    materialSelected: true,
  }) === 'connection-onboarding',
);

check(
  '阻断错误仍优先于连接引导',
  canvasHintMode({
    ...base,
    hasBlockingError: true,
    showConnectionOnboarding: true,
  }) === 'blocking-error',
);

check(
  '节点详情打开且无错误时，不显示建造菜单提示',
  canvasHintMode({
    ...base,
    paletteOpen: true,
    hasPanelSelection: true,
  }) === 'shortcuts',
);

check(
  '真正可见的建造菜单仍显示放置说明',
  canvasHintMode({
    ...base,
    paletteOpen: true,
  }) === 'palette',
);

check(
  '正在放置对象时保留操作提示',
  canvasHintMode({
    ...base,
    hasPlacement: true,
    hasBlockingError: true,
  }) === 'placement',
);

check(
  '瞬时通知仍拥有最高优先级',
  canvasHintMode({
    ...base,
    hasNotice: true,
    hasPlacement: true,
    hasBlockingError: true,
  }) === 'notice',
);

const material = { id: 'mat', data: { kind: 'material' } };
const driverA = { id: 'a', data: { kind: 'process' } };
const driverB = { id: 'b', data: { kind: 'process' } };

check(
  '一个驱动即使已经连接物质也尚未完成入门链路',
  !hasConnectedDriverPair(
    [driverA, material],
    [{ source: 'a', target: 'mat' }],
  ),
);

check(
  '两个孤立驱动不算已经建立联系',
  !hasConnectedDriverPair([driverA, driverB], []),
);

check(
  '两个驱动经由物质节点连接后结束入门提示',
  hasConnectedDriverPair(
    [driverA, material, driverB],
    [{ source: 'a', target: 'mat' }, { source: 'mat', target: 'b' }],
  ),
);

check(
  '折叠系统内部已有驱动链时不重复显示入门提示',
  hasConnectedDriverPair([
    {
      id: 'group',
      data: {
        kind: 'group',
        subgraph: {
          nodes: [driverA, material, driverB],
          edges: [{ source: 'a', target: 'mat' }, { source: 'mat', target: 'b' }],
        },
      },
    },
  ], []),
);

check('未完成的计算在普通提示之前显示', canvasHintMode({ ...base, hasReview: true }) === 'review-results');
check('阻断问题优先于未完成提示', canvasHintMode({ ...base, hasReview: true, hasBlockingError: true }) === 'blocking-error');
check('空画布不展示上次计算的提示', canvasHintMode({ ...base, hasReview: true, showEmptyCanvas: true }) === 'empty-canvas');

if (failures > 0) process.exitCode = 1;
