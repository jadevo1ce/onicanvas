/** 熏炉与脱水机先自动生产，再各自等待复制人清空成品。 */
export const SMOKER_ENTITY_ID = 'Smoker';
export const SMOKER_RECIPE_ACTIVE_SECONDS = 600;
export const SMOKER_EMPTY_BASE_SECONDS = 50;
export const FOOD_DEHYDRATOR_ENTITY_ID = 'FoodDehydrator';
export const LEGACY_FOOD_DEHYDRATOR_CONVERTER_ID = 'b:FoodDehydrator#0';
export const STAGED_FOOD_DEHYDRATOR_VERSION_SUFFIX = '#u60-staged';
export const isStagedFoodDehydratorRecipe = (id: string): boolean =>
  id.startsWith('cr:FoodDehydrator_') && id.endsWith(STAGED_FOOD_DEHYDRATOR_VERSION_SUFFIX);
export const FOOD_DEHYDRATOR_RECIPE_ACTIVE_SECONDS = 250;
export const FOOD_DEHYDRATOR_EMPTY_BASE_SECONDS = 50;

export type SmokerSteadyStats = {
  efficiencyMultiplier: number;
  activeSeconds: number;
  emptySeconds: number;
  intervalSeconds: number;
  productionDuty: number;
  laborSecondsPerCycle: number;
};

/**
 * 理想稳态：每批自动熏制结束后立刻有人清空，不计寻路、排队、搬运和任务等待。
 * 烹饪属性与光照只作用于 50 秒清空工作，不会缩短 600 秒自动熏制阶段。
 */
export function smokerSteadyStats(
  efficiencyMultiplier: number,
  activeSeconds = SMOKER_RECIPE_ACTIVE_SECONDS,
): SmokerSteadyStats {
  return stagedFoodSteadyStats(efficiencyMultiplier,
    Number.isFinite(activeSeconds) && activeSeconds > 0 ? activeSeconds : SMOKER_RECIPE_ACTIVE_SECONDS,
    SMOKER_EMPTY_BASE_SECONDS);
}

export function stagedFoodSteadyStats(
  efficiencyMultiplier: number,
  activeSeconds: number,
  baseEmptySeconds: number,
): SmokerSteadyStats {
  const efficiency = Number.isFinite(efficiencyMultiplier) && efficiencyMultiplier > 0
    ? efficiencyMultiplier
    : 1;
  const normalizedActiveSeconds = activeSeconds;
  const emptySeconds = baseEmptySeconds / efficiency;
  const intervalSeconds = normalizedActiveSeconds + emptySeconds;
  const productionDuty = normalizedActiveSeconds / intervalSeconds;
  return {
    efficiencyMultiplier: efficiency,
    activeSeconds: normalizedActiveSeconds,
    emptySeconds,
    intervalSeconds,
    productionDuty,
    laborSecondsPerCycle: 600 * emptySeconds / intervalSeconds,
  };
}
