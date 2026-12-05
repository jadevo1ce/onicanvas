import { critters } from './database';
import {
  critterPorts,
  isMilkable,
  isRanchable,
  MILKABLE,
} from './critterModel';
import type { CritterConfig } from '../types';
import { DEFAULT_WORKER_ATTRIBUTE_LEVEL } from './attributeDefaults';
import { happinessCycleUseAllowedWindowFractions } from './critterHappinessCycle';

/** 一个周期可供同类站台工作的总秒数；不包含排班、寻路或等待假设。 */
export const RANCH_STATION_SECONDS_PER_CYCLE = 600;
export const GROOMING_SECONDS_PER_EVENT = 12;
export const SHEARING_SECONDS_PER_EVENT = 12;
export const MILKING_SECONDS_PER_EVENT = 20;
/** 直饮器的 emptying 动画为 119/30 秒；按完整秒向上取整，避免高估单台吞吐。 */
export const MILK_FEEDER_SECONDS_PER_EVENT = 4;
export const SHEARING_STATION_NAMEPLATE_POWER_W = 60;
export const GROOMED_DURATION_BASE_CYCLES = 1;
export const GROOMED_DURATION_BONUS_PER_HUSBANDRY = 0.1;

/**
 * 小动物公寓单次占用时长。
 *
 * 公寓没有独立 WorkTime 常量，状态机以小动物的 cc_working_pre / cc_working /
 * cc_working_pst 动画结束作为完成条件。这里按游戏动画总帧时长向上取整到完整秒；
 * 未单列的新物种使用当前最长的 26 秒，避免高估设施容量。
 */
export function critterCondoSecondsPerEvent(critterId: string): number {
  if (critterId.startsWith('Puft')) return 6;
  if (critterId.startsWith('Oilfloater')) return 14;
  if (critterId.startsWith('LightBug')) return 9;
  if (critterId.startsWith('Moo') || critterId.startsWith('DieselMoo')) return 10;
  if (critterId.startsWith('Pacu') || critterId.startsWith('PrehistoricPacu')) return 24;
  if (critterId.startsWith('ParrotFish') || critterId.startsWith('PufferFish')) return 11;
  if (critterId.startsWith('Squid')) return 24;
  if (critterId.startsWith('SeaHorse')) return 12;
  if (critterId.startsWith('SeaTurtle')) return 10;
  if (critterId.startsWith('Drecko')) return 13;
  if (critterId.startsWith('Crab')) return 8;
  if (critterId.startsWith('Squirrel')) return 20;
  if (critterId.startsWith('WoodDeer') || critterId.startsWith('GlassDeer')) return 21;
  if (critterId.startsWith('Seal')) return 12;
  if (critterId.startsWith('IceBelly') || critterId.startsWith('GoldBelly')) return 7;
  if (critterId.startsWith('Chameleon') || critterId.startsWith('Raptor')) return 6;
  if (critterId.startsWith('Stego') || critterId.startsWith('AlgaeStego')) return 16;
  if (critterId.startsWith('DivergentBeetle')) return 17;
  if (critterId.startsWith('DivergentWorm')) return 26;
  if (critterId.startsWith('Staterpillar')) return 19;
  if (critterId.startsWith('Snail')) return 26;
  if (critterId.startsWith('Mole') || critterId.startsWith('Hatch')) return 26;
  return 26;
}

/** 每次完成挤奶时清空的储量；周期产量除以该值即为稳态挤奶次数。 */
export const MILKING_BATCH_KG = {
  Moo: 200,
  DieselMoo: 800,
  Squid: 200,
  SeaHorse: 100,
} as const satisfies Record<keyof typeof MILKABLE, number>;

export interface RanchStationWorkload {
  eventsPerCycle: number;
  workSecondsPerCycle: number;
  /** 每周期内这类站台被允许开始工作的秒数。 */
  availableSecondsPerCycle: number;
  /** 每座站台逐段整除后，一个周期最多能完整完成的工作次数。 */
  eventCapacityPerStation: number;
  /** 所有区间都容不下一次完整工作但仍有工作时为 null，表示当前时间表无法完成。 */
  stationCount: number | null;
}

export interface RanchLaborStats {
  husbandry: number;
  adultCount: number;
  groomedDurationCycles: number;
  grooming: RanchStationWorkload;
  /** 每只成年体每周期访问一次公寓。 */
  condo: RanchStationWorkload;
  /** 每只活体每周期饮用一次咸乳或墨汁。 */
  feeder: RanchStationWorkload;
  shearing: RanchStationWorkload;
  milking: RanchStationWorkload;
  /** 修剪站只在实际修剪的 12 秒内消耗铭牌 60W，因此这里是周期平均功率。 */
  shearingAveragePowerW: number;
}

/** 未填写默认 20；非法值归一为 0；属性不作人为上限假设。 */
export function normalizeRancherHusbandry(value?: number): number {
  if (value == null) return DEFAULT_WORKER_ATTRIBUTE_LEVEL;
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : 0;
}

export function ranchStationCount(workSecondsPerCycle: number, availableSecondsPerCycle = RANCH_STATION_SECONDS_PER_CYCLE): number | null {
  if (!Number.isFinite(workSecondsPerCycle) || workSecondsPerCycle <= 0) return 0;
  if (!Number.isFinite(availableSecondsPerCycle) || availableSecondsPerCycle <= 0) return null;
  // 600 秒整边界仍只需一座；只把接近正整数的浮点结果吸附到该整数，
  // 极小但确实为正的工作量仍需要一座站台。
  const rawCount = workSecondsPerCycle / availableSecondsPerCycle;
  const nearestInteger = Math.round(rawCount);
  if (nearestInteger >= 1 && Math.abs(rawCount - nearestInteger) <= 1e-12) return nearestInteger;
  return Math.ceil(rawCount);
}

function workload(
  eventsPerCycle: number,
  secondsPerEvent: number,
  allowedWindowsSeconds: readonly number[] = [RANCH_STATION_SECONDS_PER_CYCLE],
): RanchStationWorkload {
  const events = Number.isFinite(eventsPerCycle) ? Math.max(0, eventsPerCycle) : 0;
  const workSecondsPerCycle = events * secondsPerEvent;
  const windows = allowedWindowsSeconds.map((seconds) => (
    Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  ));
  const availableSeconds = windows.reduce((sum, seconds) => sum + seconds, 0);
  // 工作不能跨幸福度区间拼接：每段先计算一座站台能完整做几次，再把各段容量相加。
  // epsilon 只吸收标准周期按比例换算时产生的边界浮点误差。
  const eventCapacityPerStation = secondsPerEvent > 0
    ? windows.reduce((sum, seconds) => (
        sum + Math.floor((seconds + secondsPerEvent * 1e-12) / secondsPerEvent)
      ), 0)
    : 0;
  const rawStationCount = eventCapacityPerStation > 0 ? events / eventCapacityPerStation : 0;
  const nearestInteger = Math.round(rawStationCount);
  const stationCount = events <= 0
    ? 0
    : eventCapacityPerStation <= 0
      ? null
      : nearestInteger >= 1 && Math.abs(rawStationCount - nearestInteger) <= 1e-12
        ? nearestInteger
        : Math.ceil(rawStationCount);
  return {
    eventsPerCycle: events,
    workSecondsPerCycle,
    availableSecondsPerCycle: availableSeconds,
    eventCapacityPerStation,
    stationCount,
  };
}

/**
 * 小动物站台的纯劳动负荷。
 *
 * 只使用卡片中的生命周期总数、其中的活体/成年占比和既有周期产量，不使用畜舍容量、
 * 房间面积、路径、排班或排队等待等假设。各类设施互不共用，所以分别向上取整。
 */
export function ranchLaborStats(
  critterId: string,
  config: CritterConfig,
  count: number,
): RanchLaborStats {
  const normalizedCount = Number.isFinite(count) ? Math.max(0, count) : 0;
  const husbandry = normalizeRancherHusbandry(config.rancherHusbandry);
  const ports = critterPorts(critterId, config);
  const adultCount = normalizedCount * Math.max(0, ports.meta.popAdultsPerCount);
  const liveCount = normalizedCount * Math.max(0, ports.meta.popAdultsPerCount + ports.meta.popBabiesPerCount);
  const groomedDurationCycles = GROOMED_DURATION_BASE_CYCLES
    + GROOMED_DURATION_BONUS_PER_HUSBANDRY * husbandry;

  const groomingEvents = config.tame
    && config.happyMods?.groomed === true
    && isRanchable(critterId)
    ? adultCount / groomedDurationCycles
    : 0;

  const shear = critters.find((critter) => critter.id === critterId)?.shear;
  const shearingEvents = shear?.dropMassKg && ports.meta.shearPerCycle > 0
    ? normalizedCount * ports.meta.shearPerCycle / shear.dropMassKg
    : 0;

  const milkBatchKg = MILKING_BATCH_KG[critterId as keyof typeof MILKING_BATCH_KG];
  const milkingEvents = config.milked
    && isMilkable(critterId)
    && milkBatchKg > 0
    ? normalizedCount * (ports.meta.milkPerCycleKg ?? 0) / milkBatchKg
    : 0;

  const condoEvents = config.happyMods?.condo === true ? adultCount : 0;
  const feederEvents = config.feeder != null ? liveCount : 0;

  const groomingAllowedWindows = happinessCycleUseAllowedWindowFractions(config, 'groomed')
    .map((fraction) => RANCH_STATION_SECONDS_PER_CYCLE * fraction);
  const condoAllowedWindows = happinessCycleUseAllowedWindowFractions(config, 'condo')
    .map((fraction) => RANCH_STATION_SECONDS_PER_CYCLE * fraction);
  const feederAllowedWindows = happinessCycleUseAllowedWindowFractions(config, config.feeder ?? 'milk')
    .map((fraction) => RANCH_STATION_SECONDS_PER_CYCLE * fraction);
  const grooming = workload(groomingEvents, GROOMING_SECONDS_PER_EVENT, groomingAllowedWindows);
  const condo = workload(condoEvents, critterCondoSecondsPerEvent(critterId), condoAllowedWindows);
  const feeder = workload(feederEvents, MILK_FEEDER_SECONDS_PER_EVENT, feederAllowedWindows);
  const shearing = workload(shearingEvents, SHEARING_SECONDS_PER_EVENT);
  const milking = workload(milkingEvents, MILKING_SECONDS_PER_EVENT);

  return {
    husbandry,
    adultCount,
    groomedDurationCycles,
    grooming,
    condo,
    feeder,
    shearing,
    milking,
    shearingAveragePowerW: SHEARING_STATION_NAMEPLATE_POWER_W
      * shearing.workSecondsPerCycle
      / RANCH_STATION_SECONDS_PER_CYCLE,
  };
}
