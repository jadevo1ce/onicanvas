export type ThermalEdgeTone = 'hot' | 'cool';

type ThermalEndpointData = {
  kind?: string;
  materialId?: string;
};

const isHeatMaterial = (data: ThermalEndpointData | undefined): boolean => (
  data?.kind === 'material' && data.materialId === 'Heat'
);

/**
 * 热量边的颜色首先由真实流向决定：过程 → Heat 是放热，Heat → 过程是吸热。
 * thermalSide 只作为旧存档或缺少端点资料时的兼容语义，避免依赖某一种中文前缀。
 */
export function thermalEdgeTone(
  sourceData: ThermalEndpointData | undefined,
  targetData: ThermalEndpointData | undefined,
  thermalSide?: string,
): ThermalEdgeTone | undefined {
  const sourceIsHeat = isHeatMaterial(sourceData);
  const targetIsHeat = isHeatMaterial(targetData);
  if (targetIsHeat && !sourceIsHeat) return 'hot';
  if (sourceIsHeat && !targetIsHeat) return 'cool';

  if (thermalSide && /(放热|产热|废热|热端|反应热)/.test(thermalSide)) return 'hot';
  if (thermalSide && /(吸热|冷端)/.test(thermalSide)) return 'cool';
  return undefined;
}
