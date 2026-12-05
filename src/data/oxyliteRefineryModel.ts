import type { ManualWorkConfig } from '../types';

export const OXYLITE_REFINERY_ID = 'OxyliteRefinery';
export const OXYLITE_REFINERY_RECIPE_ID = 'b:OxyliteRefinery#0';
export const OXYLITE_FORGE_SCENARIO_ID = 'forge-converter-enabled';
// U60 ForgeSpeedBoost applies this to ElementConverter mass rates, not Workable
// speed, recipe duration, active power, or external delivery capacity.
export const OXYLITE_FORGE_RATE_FACTOR = 1.15;

export function oxyliteRefineryPortFactor(
  recipeId: string,
  direction: 'input' | 'output',
  materialId: string,
  config?: Partial<ManualWorkConfig>,
): number {
  return recipeId === OXYLITE_REFINERY_RECIPE_ID && config?.fabricatorSupport === true
    && (direction === 'input' ? materialId === 'Oxygen' || materialId === 'Gold' : materialId === 'OxyRock')
    ? OXYLITE_FORGE_RATE_FACTOR : 1;
}
