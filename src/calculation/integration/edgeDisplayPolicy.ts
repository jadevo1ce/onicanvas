import { solverFlowUnitId } from '../providers/playerFlow';
import { flowDisplayValue, flowLabel, flowUnitWord } from '../../data/database';

type EdgeDisplayProcess = Readonly<{
  unitLabel?: string;
  scaleBasis?: 'service-visits-per-cycle';
}>;

/**
 * 过程端口的标准系数标签。
 *
 * 有数量单位的过程一律展示“每一单位过程”的真实流量，不再把同侧端口归一成
 * 0.89 / 0.11 这类难以理解的裸比例。服务设施的规模本身就是人次/周期，
 * 因此其端口系数写成 kg/人次，而不是 kg/周期·人次。
 */
export function processPortCoefficientLabel(
  materialId: string | undefined,
  rate: number,
  process: EdgeDisplayProcess | undefined,
): string | undefined {
  const unitLabel = process?.unitLabel?.trim();
  if (!unitLabel) return undefined;
  if (process?.scaleBasis === 'service-visits-per-cycle') {
    return `${flowDisplayValue(materialId, rate)} ${flowUnitWord(materialId)}/人次`;
  }
  return flowLabel(materialId, rate, `·${unitLabel}`);
}

/** 无数量单位的纯转化使用百分比，且始终显式展示 100%。 */
export function normalizedPortPercentage(part: number, total = 1): string {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return '';
  const percent = Math.round((part / total) * 10_000) / 100;
  return `${Object.is(percent, -0) ? 0 : percent}%`;
}

/**
 * 只有规范求解单位同属物质质量流的端口，才允许使用无单位的同侧组成比例。
 * Heat、Power 等跨量纲端口必须保留自身玩家单位，绝不能加入物质端口合计。
 */
export function normalizedRatioBasisForMaterial(materialId?: string): string | undefined {
  if (!materialId) return undefined;
  const solverUnitId = solverFlowUnitId(materialId);
  return solverUnitId === 'g/second/process' ? solverUnitId : undefined;
}

export function portsShareNormalizedRatioBasis(materialIds: readonly string[]): boolean {
  if (materialIds.length === 0) return false;
  const bases = materialIds.map(normalizedRatioBasisForMaterial);
  return bases[0] != null && bases.every((basis) => basis === bases[0]);
}
