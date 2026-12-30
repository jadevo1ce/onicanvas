import type { MaterialExternalPort } from './types';

export const EXTERNAL_FLOW_EPSILON = 1e-3;

/**
 * 返回物质节点当前真正发生的外部流向。非零求解账本是最终事实：默认只输出的
 * 平衡断点在严格无解后可能被求解器授权为兜底输入，此时必须按实际负净额显示输入，
 * 不能继续被配置中的初始 dir:'out' 隐藏。净流量为 0 时仍不制造“输入 -0 / 输出 +0”。
 */
export function activeExternalFlowDirection(
  port: MaterialExternalPort | undefined,
  displayedValue: number,
  verifiedBreakpointNet?: number,
): 'in' | 'out' | null {
  // A certified exchange on a breakpoint survives compact display rounding.
  // Numeric noise, a stale amount and exact zero keep the ordinary behaviour.
  const threshold = port?.mode === 'balance' && verifiedBreakpointNet === displayedValue
    ? 0 : EXTERNAL_FLOW_EPSILON;
  if (displayedValue < -threshold) return 'in';
  if (displayedValue > threshold) return 'out';
  return null;
}

export type MaterialInterfaceDirections = { input: boolean; output: boolean };

/**
 * 折叠卡片公开的是子图中可见的接口：
 * - 单向叶子物质天然是输入或输出；
 * - 既产又耗的内部池只有在外部口当前确实承担流量时才公开；
 * - 已经接到子图外节点的定向自动口，即使净流量恰好为 0，也保留已建立的结构关系；
 * - 剪刀显式拆出的折叠端口保留用户选中的方向，避免求解后再次隐藏；
 * - 运输引用的接口方向同样来自真实生产/消费，不再预设送入或取出角色。
 */
export function visibleMaterialInterfaceDirections(
  port: MaterialExternalPort | undefined,
  displayedValue: number,
  producedInside: boolean,
  consumedInside: boolean,
  connectedOutside = false,
  preservedDirection?: 'input' | 'output',
): MaterialInterfaceDirections {
  const externalDirection = activeExternalFlowDirection(port, displayedValue);
  if (externalDirection) {
    return { input: externalDirection === 'in', output: externalDirection === 'out' };
  }
  if (producedInside !== consumedInside) {
    return { input: consumedInside, output: producedInside };
  }
  if (connectedOutside && port?.mode === 'balance') {
    return { input: port.dir === 'in', output: port.dir === 'out' };
  }
  if (preservedDirection) {
    return { input: preservedDirection === 'input', output: preservedDirection === 'output' };
  }
  return { input: false, output: false };
}
