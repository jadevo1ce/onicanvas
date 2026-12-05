import type { MaterialExternalPort, MaterialNodeData, MaterialTransport } from '../types';
import { DEFAULT_LOGISTICS_PRIORITY } from '../logisticsChannels';
import { normalizeTransportData } from '../transportGraph';

export type MaterialPriorityTarget = 'transport' | 'external';
export type MaterialPriorityUpdate =
  | { target: 'transport'; transport: MaterialTransport }
  | { target: 'external'; externalPort: MaterialExternalPort };

/** 同节点的运输口和外部口分别设置优先级；点击主体优先选择已声明方向的运输口。 */
export function materialPriorityUpdate(
  data: MaterialNodeData,
  priority: number,
  target?: MaterialPriorityTarget,
): MaterialPriorityUpdate | undefined {
  if (!Number.isInteger(priority) || priority < 1 || priority > 9) return undefined;
  const { transport, externalPort } = normalizeTransportData(data);
  if (target !== 'external' && transport?.role != null) {
    return {
      target: 'transport',
      transport: { ...transport, priority: priority === DEFAULT_LOGISTICS_PRIORITY ? undefined : priority },
    };
  }
  if (target !== 'transport' && externalPort?.mode === 'balance' && externalPort.dir === 'in') {
    return { target: 'external', externalPort: { ...externalPort, priority: priority === 1 ? undefined : priority } };
  }
  return undefined;
}
