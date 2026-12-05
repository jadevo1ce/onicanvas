// 外部端口 UI presentation 纯函数回归：
// pnpm exec tsx src/utils/materialExternalPortPresentation.check.ts
import {
  BALANCE_BREAKPOINT_ICON_FILL,
  BALANCE_BREAKPOINT_ICON_INK,
  BALANCE_BREAKPOINT_TEXT,
  materialExternalPortPresentation,
} from './materialExternalPortPresentation';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `\n   ${JSON.stringify(detail)}`}`);
};

const relativeLuminance = (hex: string): number => {
  const channels = hex.match(/[0-9a-f]{2}/gi)?.map((part) => parseInt(part, 16) / 255) ?? [];
  const linear = channels.map((channel) => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
};
const contrastRatio = (first: string, second: string): number => {
  const bright = Math.max(relativeLuminance(first), relativeLuminance(second));
  const dark = Math.min(relativeLuminance(first), relativeLuminance(second));
  return (bright + 0.05) / (dark + 0.05);
};

const idleLegacy = materialExternalPortPresentation({
  externalPort: { mode: 'balance' },
  actualDirection: null,
  storagePhase: 'liquid',
});
check('旧档平衡断点空闲时恢复对应相态仓储图标并默认放在输出侧',
  idleLegacy.visible
  && idleLegacy.idle
  && idleLegacy.state === 'idle'
  && idleLegacy.iconSrc.endsWith('/storage-liquid.png')
  && idleLegacy.placementDirection === 'out'
  && idleLegacy.actualDirection === null,
  idleLegacy);

const idleInput = materialExternalPortPresentation({
  externalPort: { mode: 'balance', dir: 'in' },
  actualDirection: null,
  configuredDirection: 'in',
  storagePhase: 'gas',
});
check('输入配置只决定空闲断点位置，不伪造实际输入',
  idleInput.idle
  && idleInput.placementDirection === 'in'
  && idleInput.actualDirection === null
  && idleInput.state === 'idle'
  && idleInput.iconSrc.endsWith('/storage-gas.png'),
  idleInput);

const fallbackInput = materialExternalPortPresentation({
  externalPort: { mode: 'balance', dir: 'out' },
  actualDirection: 'in',
  storagePhase: 'solid',
});
check('默认输出断点获准反向兜底后按真实方向显示橙色输入图标',
  !fallbackInput.idle
  && fallbackInput.state === 'input'
  && fallbackInput.placementDirection === 'in'
  && fallbackInput.iconSrc.endsWith('/balance-input.svg')
  && fallbackInput.valueClassName === 'text-amber-700',
  fallbackInput);

const activeOutput = materialExternalPortPresentation({
  externalPort: { mode: 'balance', dir: 'in' },
  actualDirection: 'out',
  storagePhase: 'solid',
});
check('真实输出覆盖配置方向并使用橙色输出图标',
  activeOutput.state === 'output'
  && activeOutput.placementDirection === 'out'
  && activeOutput.iconSrc.endsWith('/balance-output.svg'),
  activeOutput);

const fixedOutput = materialExternalPortPresentation({
  externalPort: { mode: 'pin', value: 12 },
  actualDirection: 'out',
  storagePhase: 'liquid',
});
check('固定值端保持普通图标与蓝色语义，不借用断点橙色',
  fixedOutput.visible
  && fixedOutput.tone === 'fixed'
  && fixedOutput.valueClassName === 'text-blue-600'
  && fixedOutput.iconSrc.endsWith('/output.png'),
  fixedOutput);

const implicitInput = materialExternalPortPresentation({
  externalPort: undefined,
  actualDirection: 'in',
  storagePhase: 'gas',
});
check('普通隐式输入保持原输入图标与红色语义',
  implicitInput.visible
  && implicitInput.tone === 'input'
  && implicitInput.iconSrc.endsWith('/input.png')
  && implicitInput.valueClassName === 'text-rose-700',
  implicitInput);

const implicitOutput = materialExternalPortPresentation({
  externalPort: undefined,
  actualDirection: 'out',
  storagePhase: 'liquid',
});
check('普通隐式输出保持原输出图标并使用适合小字的深绿色',
  implicitOutput.visible
  && implicitOutput.tone === 'output'
  && implicitOutput.iconSrc.endsWith('/output.png')
  && implicitOutput.valueClassName === 'text-emerald-700',
  implicitOutput);

const closed = materialExternalPortPresentation({
  externalPort: undefined,
  actualDirection: null,
  storagePhase: 'solid',
});
check('没有端口且无外部流量时不制造标记', !closed.visible && closed.state === 'hidden', closed);

for (const direction of ['in', 'out'] as const) {
  for (const externalPort of [undefined, { mode: 'pin' as const, value: direction === 'in' ? -12 : 12 }]) {
    const breakpoint = materialExternalPortPresentation({
      externalPort, settlement: 'breakpoint', actualDirection: direction, storagePhase: 'solid',
    });
    check(`新版断点 ${direction} 在${externalPort ? '填写数量' : '自动计算'}时保留橙色图标与数值`,
      breakpoint.visible && !breakpoint.idle && breakpoint.tone === 'balance'
      && breakpoint.placementDirection === direction && breakpoint.actualDirection === direction
      && breakpoint.iconSrc.endsWith(direction === 'in' ? '/balance-input.svg' : '/balance-output.svg')
      && breakpoint.valueClassName === 'text-amber-700', breakpoint);
  }
}

for (const settlement of ['normal', 'all'] as const) {
  const cancelled = materialExternalPortPresentation({
    externalPort: { mode: 'balance', dir: 'in' }, settlement, actualDirection: 'in', storagePhase: 'gas',
  });
  check(`${settlement} 不因兼容的外部补入口误显示断点颜色`,
    cancelled.tone === 'input' && cancelled.iconSrc.endsWith('/input.png'), cancelled);
}

const pool = materialExternalPortPresentation({
  externalPort: { mode: 'pool', role: 'deposit' },
  actualDirection: null,
  storagePhase: 'solid',
});
check('旧运输设置无外部流量时只显示运输标记，不制造外部端口', !pool.visible && pool.state === 'hidden', pool);

for (const role of ['deposit', 'withdraw'] as const) {
  const legacy = materialExternalPortPresentation({
    externalPort: { mode: 'pool', role, pool: '#58a65c', priority: 9 },
    actualDirection: 'out',
    storagePhase: 'liquid',
  });
  check(`旧运输 ${role} 不覆盖普通外部净额，也不把运输角色解释为外部方向`,
    JSON.stringify(legacy) === JSON.stringify(implicitOutput), legacy);
}

check('断点颜色令牌固定为橙色填充、深墨底与 amber-700 正文',
  BALANCE_BREAKPOINT_ICON_FILL === '#f59e0b'
  && BALANCE_BREAKPOINT_ICON_INK === '#2b2b29'
  && BALANCE_BREAKPOINT_TEXT === '#b45309');
check('断点橙色在深墨底、断点正文在纸面上都达到小图形/小字对比要求',
  contrastRatio(BALANCE_BREAKPOINT_ICON_FILL, BALANCE_BREAKPOINT_ICON_INK) >= 4.5
  && contrastRatio(BALANCE_BREAKPOINT_TEXT, '#fcfcfa') >= 4.5,
  {
    icon: contrastRatio(BALANCE_BREAKPOINT_ICON_FILL, BALANCE_BREAKPOINT_ICON_INK),
    text: contrastRatio(BALANCE_BREAKPOINT_TEXT, '#fcfcfa'),
  });

if (failures > 0) {
  console.error(`\n${failures} 项失败 ❌`);
  process.exit(1);
}
