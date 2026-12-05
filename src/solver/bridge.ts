// 桥接:真实 Process(data/processes)→ 线性求解器的 Recipe(带符号速率)。
// 后续把 solve 接进 store 时复用这个适配器。
import { processById } from '../data/processes';
import type { Recipe } from './linsolve';

/** 把一条 Process(inputs/outputs 均为正速率)转成带符号 Recipe(+产 −耗)。 */
export function processToRecipe(processId: string): Recipe {
  const p = processById.get(processId);
  if (!p) throw new Error(`未找到 process: ${processId}`);
  const rates: Record<string, number> = {};
  for (const port of p.inputs) rates[port.materialId] = (rates[port.materialId] ?? 0) - port.rate;
  for (const port of p.outputs) rates[port.materialId] = (rates[port.materialId] ?? 0) + port.rate;
  return { id: p.id, rates };
}
