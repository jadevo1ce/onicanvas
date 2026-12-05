/** 油井由 OilWellCap 建在储油石 OilWell 上；计算图以 g:OilWell 作为唯一规范过程。 */
export const OIL_WELL_ENTITY_ID = 'OilWellCap';
export const OIL_WELL_RESERVOIR_ID = 'OilWell';
export const OIL_WELL_PROCESS_ID = 'g:OilWell';

export const OIL_WELL_WATER_ACTIVE_RATE_GS = 1000;
export const OIL_WELL_CRUDE_OIL_ACTIVE_RATE_GS = 10000 / 3;
export const OIL_WELL_METHANE_ACTIVE_RATE_GS = 1000 / 30;
export const OIL_WELL_CRUDE_OIL_MIN_TEMPERATURE_C = 90;
export const OIL_WELL_METHANE_TEMPERATURE_C = 300;
export const OIL_WELL_NAMEPLATE_POWER_W = 240;

/** 储气达到 80 kg 容量的 75%（60 kg）后请求泄压。 */
export const OIL_WELL_RELEASE_THRESHOLD_FRACTION = 0.75;
/** 1/30 kg/s 增压至 60 kg 泄压阈值需要 1800 秒。 */
export const OIL_WELL_PRESSURIZE_SECONDS = 1800;
/** 60 kg 按 4/9 kg/s 的基础速率释放需要 135 秒。 */
export const OIL_WELL_RELEASE_BASE_SECONDS = 135;

export type OilWellSteadyStats = {
  efficiencyMultiplier: number;
  releaseSeconds: number;
  intervalSeconds: number;
  productionDuty: number;
  laborSecondsPerCycle: number;
  waterRateGs: number;
  crudeOilRateGs: number;
  methaneRateGs: number;
  averagePowerW: number;
};

/**
 * 理想稳态：任务一出现复制人便开始泄压，不计寻路、排队和满压等待。
 * 75% 泄压阈值会同时缩放增压量与排气量；它不改变长期占空比，但这里仍保留
 * 真实的 1800 秒增压与 135/E 秒单次泄压，避免把满容等效时长误标成实际任务。
 */
export function oilWellSteadyStats(efficiencyMultiplier: number): OilWellSteadyStats {
  const efficiency = Number.isFinite(efficiencyMultiplier) && efficiencyMultiplier > 0
    ? efficiencyMultiplier
    : 1;
  const releaseSeconds = OIL_WELL_RELEASE_BASE_SECONDS / efficiency;
  const intervalSeconds = OIL_WELL_PRESSURIZE_SECONDS + releaseSeconds;
  const productionDuty = OIL_WELL_PRESSURIZE_SECONDS / intervalSeconds;
  return {
    efficiencyMultiplier: efficiency,
    releaseSeconds,
    intervalSeconds,
    productionDuty,
    laborSecondsPerCycle: 600 * releaseSeconds / intervalSeconds,
    waterRateGs: OIL_WELL_WATER_ACTIVE_RATE_GS * productionDuty,
    crudeOilRateGs: OIL_WELL_CRUDE_OIL_ACTIVE_RATE_GS * productionDuty,
    methaneRateGs: OIL_WELL_METHANE_ACTIVE_RATE_GS * productionDuty,
    averagePowerW: OIL_WELL_NAMEPLATE_POWER_W * productionDuty,
  };
}
