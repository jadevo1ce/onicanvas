// 桥接:真实 Process(data/processes)→ 线性求解器的 Recipe(带符号速率)。
// 仅供 linsolve.real.ts 对照使用，画布按 src/calculation/integration 的模型建图。
import { processById } from '../data/processes';
import type { Recipe } from '@engine-test/linsolve';

/** 把一条 Process(inputs/outputs 均为正速率)转成带符号 Recipe(+产 −耗)。 */
export function processToRecipe(processId: string): Recipe {
  const p = processById.get(processId);
  if (!p) throw new Error(`未找到 process: ${processId}`);
  const rates: Record<string, number> = {};
  for (const port of p.inputs) rates[port.materialId] = (rates[port.materialId] ?? 0) - port.rate;
  for (const port of p.outputs) rates[port.materialId] = (rates[port.materialId] ?? 0) + port.rate;
  return { id: p.id, rates };
}
