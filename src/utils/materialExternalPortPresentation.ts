import type { MaterialExternalPort, MaterialSettlement } from '../types';

export type ExternalPortDirection = 'in' | 'out';
export type ExternalPortStoragePhase = 'solid' | 'liquid' | 'gas';
export type ExternalPortVisualState = 'hidden' | 'idle' | 'input' | 'output' | 'storage';
export type ExternalPortVisualTone = 'fixed' | 'balance' | 'input' | 'output' | 'neutral';

export const BALANCE_BREAKPOINT_ICON_FILL = '#f59e0b';
export const BALANCE_BREAKPOINT_ICON_INK = '#2b2b29';
export const BALANCE_BREAKPOINT_TEXT = '#b45309'; // Tailwind amber-700

const ORDINARY_INPUT_ICON = '/oni-icons/boundary/input.png';
const ORDINARY_OUTPUT_ICON = '/oni-icons/boundary/output.png';
const BALANCE_INPUT_ICON = new URL('../assets/boundary/balance-input.svg', import.meta.url).href;
const BALANCE_OUTPUT_ICON = new URL('../assets/boundary/balance-output.svg', import.meta.url).href;

export type MaterialExternalPortPresentation = {
  /** 运输端点单独显示送入/取出标记；普通无流量端不制造空图标。 */
  visible: boolean;
  /** 真实求解流向；空闲断点保持 null，不伪造输入 -0 / 输出 +0。 */
  actualDirection: ExternalPortDirection | null;
  /** 图标悬挂在哪一侧。空闲断点沿配置方向放置，旧档默认放在输出侧。 */
  placementDirection: ExternalPortDirection | null;
  state: ExternalPortVisualState;
  idle: boolean;
  iconSrc: string;
  tone: ExternalPortVisualTone;
  valueClassName: string;
  accentColor: string;
};

export type MaterialExternalPortPresentationOptions = {
  externalPort: MaterialExternalPort | undefined;
  /** 新版处理方式与数量条件独立；省略时兼容旧 balance 端口。 */
  settlement?: MaterialSettlement;
  actualDirection: ExternalPortDirection | null;
  /** 显式传入画布配置方向；省略时从 balance.dir 推导，旧档按 out。 */
  configuredDirection?: ExternalPortDirection | null;
  storagePhase: ExternalPortStoragePhase;
};

function configuredPortDirection(
  port: MaterialExternalPort | undefined,
  configuredDirection: ExternalPortDirection | null | undefined,
): ExternalPortDirection | null {
  if (configuredDirection != null) return configuredDirection;
  if (port?.mode === 'balance') return port.dir ?? 'out';
  if (port?.mode === 'pin') {
    if (port.value < 0) return 'in';
    if (port.value > 0) return 'out';
  }
  return null;
}

/**
 * 画布外部端口的唯一视觉选择器。
 *
 * - 求解出的实际方向始终优先，平衡断点反向兜底时因此会显示橙色输入图标；
 * - 平衡断点无流量时仍可见，并恢复原有的分相态仓储图标，不把配置方向伪装成流量；
 * - 配置方向只决定空闲标记挂在物质节点的哪一侧；
 * - 断点配色由处理方式决定，不被独立的数量条件覆盖；普通端保留原有配色。
 */
export function materialExternalPortPresentation({
  externalPort: storedPort,
  settlement,
  actualDirection,
  configuredDirection,
  storagePhase,
}: MaterialExternalPortPresentationOptions): MaterialExternalPortPresentation {
  // 旧 pool 只是运输配置，不覆盖此物质真正的外部净额。
  const externalPort = storedPort?.mode === 'pool' ? undefined : storedPort;
  const configured = configuredPortDirection(externalPort, configuredDirection);

  const breakpoint = settlement != null ? settlement === 'breakpoint' : externalPort?.mode === 'balance';
  if (breakpoint) {
    const idle = actualDirection == null;
    return {
      visible: true,
      actualDirection,
      placementDirection: actualDirection ?? configured ?? 'out',
      state: idle ? 'idle' : actualDirection === 'in' ? 'input' : 'output',
      idle,
      iconSrc: idle
        ? `/oni-icons/boundary/storage-${storagePhase}.png`
        : actualDirection === 'in'
          ? BALANCE_INPUT_ICON
          : BALANCE_OUTPUT_ICON,
      tone: 'balance',
      valueClassName: 'text-amber-700',
      accentColor: BALANCE_BREAKPOINT_TEXT,
    };
  }

  const visible = externalPort?.mode === 'pin' || actualDirection != null;
  const state: ExternalPortVisualState = !visible
    ? 'hidden'
    : actualDirection === 'in'
      ? 'input'
      : actualDirection === 'out'
        ? 'output'
        : 'storage';
  const tone: ExternalPortVisualTone = externalPort?.mode === 'pin'
    ? 'fixed'
    : actualDirection === 'out'
      ? 'output'
      : actualDirection === 'in'
        ? 'input'
        : 'neutral';
  const valueClassName = tone === 'fixed'
    ? 'text-blue-600'
    : tone === 'output'
      ? 'text-emerald-700'
      : tone === 'input'
        ? 'text-rose-700'
        : 'text-ink-soft';

  return {
    visible,
    actualDirection,
    placementDirection: actualDirection ?? configured,
    state,
    idle: false,
    iconSrc: state === 'input'
      ? ORDINARY_INPUT_ICON
      : state === 'output'
        ? ORDINARY_OUTPUT_ICON
        : state === 'storage'
          ? `/oni-icons/boundary/storage-${storagePhase}.png`
          : '',
    tone,
    valueClassName,
    accentColor: tone === 'fixed'
      ? '#2563eb'
      : tone === 'output'
        ? '#047857'
        : tone === 'input'
          ? '#be123c'
          : '#8a8881',
  };
}
