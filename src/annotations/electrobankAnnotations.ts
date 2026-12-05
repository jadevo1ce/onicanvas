import { electrobankProcessSpec } from '../data/electrobankModel';
import type { Process } from '../data/processes';
import { runtimeT } from '../i18n/runtime';
import { statusAnnotation } from './helpers';
import type { GraphAnnotation } from './types';

/** 放电器的非物质运行状态；热量与到期爆炸产物仍由 Provider 的独立端口核算。 */
export function electrobankAnnotations(proc: Process): GraphAnnotation[] {
  const spec = electrobankProcessSpec(proc.id);
  if (!spec) return [];
  const items: GraphAnnotation[] = [];
  if (!('batteryKind' in spec)) return items;
  if (spec.radiationRadsPerCycle != null) {
    items.push(statusAnnotation({
      id: 'electrobank.radiation',
      label: runtimeT('annotations', 'electrobank.dischargeRadiation', '放电辐射：{{rads}} rads/周期', { rads: spec.radiationRadsPerCycle }),
      title: spec.batteryKind === 'atomic'
        ? runtimeT('annotations', 'electrobank.atomicRadiationTitle', '原子能移动电源在放电器内运行时的辐射强度。')
        : runtimeT('annotations', 'electrobank.uraniumRadiationTitle', '铀矿移动电源在放电器内运行时的辐射强度。'),
      tone: 'warning',
      section: 'state',
      order: 13,
    }));
  }
  if (spec.batteryKind === 'atomic' && spec.atomic) {
    items.push(statusAnnotation({
      id: 'electrobank.atomic.expiry',
      label: runtimeT('annotations', 'electrobank.atomicExpiry', '150周期到期爆炸并摧毁放电器'),
      title: runtimeT('annotations', 'electrobank.atomicExpiryTitle', '反编译机制为到期时对容器建筑造成 500 点伤害；放电器生命值 30，因此模型明确记为设备销毁。爆炸热量与核尘埃按 1/150 个/周期摊销在独立输出端口。'),
      tone: 'negative',
      section: 'state',
      order: 15,
    }));
  }
  return items;
}
