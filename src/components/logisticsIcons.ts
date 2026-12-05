import type { CSSProperties } from 'react';
import type { MaterialCategory } from '../types';
import { isPlantGrowthMaterial } from '../data/database';
import { isLiveCritter } from '../data/liveCritter';
import { SPACE_TREE_NECTAR_FEED_ID } from '../data/specialMaterials';
import { researchPointMaterialOf } from '../data/researchModel';

export type TransportPhase = 'gas' | 'liquid' | 'solid' | 'power' | 'heat' | 'other';

export const LOGISTICS_ICON = '/oni-icons/ui/tool/logistics.png';

const LOGISTICS_DEPOSIT_ICON: Record<TransportPhase, string> = {
  liquid: '/oni-icons/LiquidPump.png',
  solid: '/oni-icons/SolidConduitInbox.png',
  gas: '/oni-icons/GasPump.png',
  power: '/oni-icons/Wire.png',
  heat: '/oni-icons/LiquidConduitRadiant.png',
  other: LOGISTICS_ICON,
};

const LOGISTICS_WITHDRAW_ICON: Record<TransportPhase, string> = {
  liquid: '/oni-icons/LiquidVent.png',
  solid: '/oni-icons/SolidConduitOutbox.png',
  gas: '/oni-icons/GasVent.png',
  power: '/oni-icons/Wire.png',
  heat: '/oni-icons/LiquidConduitRadiant.png',
  other: LOGISTICS_ICON,
};

export function transportPhaseOfCategory(category?: MaterialCategory): TransportPhase {
  if (category === 'gas' || category === 'liquid' || category === 'solid' || category === 'power' || category === 'heat') return category;
  return 'other';
}

export function transportPhaseOfMaterial(materialId?: string, category?: MaterialCategory): TransportPhase {
  if (category === 'gas' || category === 'liquid' || category === 'solid') return category;
  if (category === 'power' || category === 'heat') return category;
  if (!materialId) return 'other';

  // 这些是计算模型里的抽象/活体量，不应该假装能直接进固体运输轨道。
  if (
    isPlantGrowthMaterial(materialId)
    || isLiveCritter(materialId)
    || materialId === SPACE_TREE_NECTAR_FEED_ID
    || researchPointMaterialOf(materialId) != null
  ) return 'other';

  // 蛋是可搬运物品；其它 critter 类目前多是活体或近似活体的特殊量。
  if (category === 'critter' && !/Egg$/.test(materialId)) return 'other';

  return 'solid';
}

export function logisticsPortIcon(phase: TransportPhase, role: 'deposit' | 'withdraw'): string {
  return role === 'deposit' ? LOGISTICS_DEPOSIT_ICON[phase] : LOGISTICS_WITHDRAW_ICON[phase];
}

export function logisticsIconTintOverlayStyle(src: string, color: string): CSSProperties {
  return {
    backgroundColor: color,
    WebkitMask: `url("${src}") center / contain no-repeat`,
    mask: `url("${src}") center / contain no-repeat`,
    mixBlendMode: 'color',
    opacity: 0.78,
  };
}

export function transportLineNoun(phase: TransportPhase): string {
  if (phase === 'solid') return '轨道';
  if (phase === 'power') return '电网';
  if (phase === 'heat') return '导热管';
  if (phase === 'other') return '传输线';
  return '管道';
}
