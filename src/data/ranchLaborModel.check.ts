// 小动物站台纯劳动负荷回归：node --import tsx src/data/ranchLaborModel.check.ts
import { critterPorts, DEFAULT_CRITTER_CONFIG, MILKABLE } from './critterModel';
import {
  critterCondoSecondsPerEvent,
  GROOMING_SECONDS_PER_EVENT,
  MILK_FEEDER_SECONDS_PER_EVENT,
  MILKING_BATCH_KG,
  MILKING_SECONDS_PER_EVENT,
  normalizeRancherHusbandry,
  ranchLaborStats,
  ranchStationCount,
  RANCH_STATION_SECONDS_PER_CYCLE,
  SHEARING_SECONDS_PER_EVENT,
  SHEARING_STATION_NAMEPLATE_POWER_W,
} from './ranchLaborModel';
import type { CritterConfig } from '../types';

let failures = 0;
const check = (label: string, condition: boolean, detail: unknown = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail === '' ? '' : ` ${JSON.stringify(detail)}`}`);
};
const near = (actual: number, expected: number, tolerance = 1e-9): boolean => (
  Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const cfg = (partial: Partial<CritterConfig> = {}): CritterConfig => ({
  ...DEFAULT_CRITTER_CONFIG,
  ...partial,
  happyMods: { ...DEFAULT_CRITTER_CONFIG.happyMods, ...partial.happyMods },
});

check('畜牧属性缺省为 20', normalizeRancherHusbandry() === 20);
check('畜牧属性 NaN / Infinity / 负数夹取为 0',
  normalizeRancherHusbandry(Number.NaN) === 0
  && normalizeRancherHusbandry(Number.POSITIVE_INFINITY) === 0
  && normalizeRancherHusbandry(-3) === 0);
check('畜牧属性不作上限和整数假设', near(normalizeRancherHusbandry(23.5), 23.5));
check('站台计数非法值或零工作量为 0',
  ranchStationCount(0) === 0
  && ranchStationCount(-1) === 0
  && ranchStationCount(Number.NaN) === 0);
check('站台计数在 600 秒整边界不误升座数',
  ranchStationCount(600) === 1
  && ranchStationCount(600 + 1e-8) === 2
  && ranchStationCount(1e-12) === 1);

const h0Fifty = ranchLaborStats('Hatch', cfg({ rancherHusbandry: 0 }), 50);
const h0FiftyOne = ranchLaborStats('Hatch', cfg({ rancherHusbandry: 0 }), 51);
check('H0 梳理效果持续 1 周期；50只正好一座梳理站',
  near(h0Fifty.groomedDurationCycles, 1)
  && near(h0Fifty.grooming.eventsPerCycle, 50)
  && near(h0Fifty.grooming.workSecondsPerCycle, 600)
  && h0Fifty.grooming.stationCount === 1,
  h0Fifty.grooming);
check('H0 51只需要两座梳理站', h0FiftyOne.grooming.stationCount === 2, h0FiftyOne.grooming);

const scheduledH0Fifty = ranchLaborStats('Hatch', cfg({
  rancherHusbandry: 0,
  happinessMode: 'cycle',
  happinessCycle: {
    schemaVersion: 1,
    segments: [
      { id: 'work', durationSeconds: 150, happiness: 4, allowedUses: { groomed: true } },
      { id: 'closed', durationSeconds: 450, happiness: -1, allowedUses: { groomed: false } },
    ],
  },
}), 50);
check('变化模式按允许梳理的 150 秒逐段整除为每座 12 次，因此需要五座梳理站',
  near(scheduledH0Fifty.grooming.availableSecondsPerCycle, 150)
  && near(scheduledH0Fifty.grooming.workSecondsPerCycle, 600)
  && scheduledH0Fifty.grooming.eventCapacityPerStation === 12
  && scheduledH0Fifty.grooming.stationCount === 5,
  scheduledH0Fifty.grooming);

const splitTooShortSchedule = ranchLaborStats('Hatch', cfg({
  rancherHusbandry: 0,
  happinessMode: 'cycle',
  happinessCycle: {
    schemaVersion: 1,
    segments: [
      { id: 'short-a', durationSeconds: 6, happiness: 4, allowedUses: { groomed: true } },
      { id: 'short-b', durationSeconds: 6, happiness: 4, allowedUses: { groomed: true } },
      { id: 'closed', durationSeconds: 588, happiness: -1, allowedUses: { groomed: false } },
    ],
  },
}), 1);
check('两个各 6 秒区间不能跨段拼成一次 12 秒梳理，并标记为无法完成',
  near(splitTooShortSchedule.grooming.availableSecondsPerCycle, 12)
  && splitTooShortSchedule.grooming.eventCapacityPerStation === 0
  && splitTooShortSchedule.grooming.stationCount === null,
  splitTooShortSchedule.grooming);

const impossibleSchedule = ranchLaborStats('Hatch', cfg({
  rancherHusbandry: 0,
  happinessMode: 'cycle',
  happinessCycle: {
    schemaVersion: 1,
    segments: [{ id: 'closed', durationSeconds: 600, happiness: 4, allowedUses: { groomed: false } }],
  },
}), 1);
check('有梳理工作但没有允许时段时标记为无法完成',
  impossibleSchedule.grooming.availableSecondsPerCycle === 0
  && impossibleSchedule.grooming.stationCount === null,
  impossibleSchedule.grooming);

const h10Hundred = ranchLaborStats('Hatch', cfg({ rancherHusbandry: 10 }), 100);
const h10HundredOne = ranchLaborStats('Hatch', cfg({ rancherHusbandry: 10 }), 101);
check('H10 梳理效果持续 2 周期；100只正好一座梳理站',
  near(h10Hundred.groomedDurationCycles, 2)
  && near(h10Hundred.grooming.eventsPerCycle, 50)
  && near(h10Hundred.grooming.workSecondsPerCycle, 600)
  && h10Hundred.grooming.stationCount === 1,
  h10Hundred.grooming);
check('H10 101只需要两座梳理站', h10HundredOne.grooming.stationCount === 2, h10HundredOne.grooming);

const facilityConfig = cfg({
  feeder: 'milk',
  happyMods: { groomed: false, condo: true },
});
const hatchFacilityBoundary = ranchLaborStats('Hatch', facilityConfig, 23);
const hatchFacilityOverflow = ranchLaborStats('Hatch', facilityConfig, 24);
check('哈奇公寓按每只每周期一次、每次 26 秒逐段计算台数',
  critterCondoSecondsPerEvent('Hatch') === 26
  && hatchFacilityBoundary.condo.eventsPerCycle === 23
  && hatchFacilityBoundary.condo.eventCapacityPerStation === 23
  && hatchFacilityBoundary.condo.stationCount === 1
  && hatchFacilityOverflow.condo.stationCount === 2,
  { boundary: hatchFacilityBoundary.condo, overflow: hatchFacilityOverflow.condo });

const feederBoundary = ranchLaborStats('Hatch', facilityConfig, 150);
const feederOverflow = ranchLaborStats('Hatch', facilityConfig, 151);
check('直饮器按每只每周期一次、每次 4 秒计算台数',
  feederBoundary.feeder.eventsPerCycle === 150
  && feederBoundary.feeder.eventCapacityPerStation === 150
  && feederBoundary.feeder.stationCount === 1
  && feederOverflow.feeder.stationCount === 2,
  { boundary: feederBoundary.feeder, overflow: feederOverflow.feeder });

const scheduledFacilities = ranchLaborStats('Hatch', cfg({
  feeder: 'milk',
  happyMods: { groomed: false, condo: true },
  happinessMode: 'cycle',
  happinessCycle: {
    schemaVersion: 1,
    segments: [
      { id: 'open', durationSeconds: 52, happiness: 4, allowedUses: { condo: true, milk: true } },
      { id: 'closed', durationSeconds: 548, happiness: -1, allowedUses: { condo: false, milk: false } },
    ],
  },
}), 10);
check('公寓和直饮器分别按允许区间整除后计算台数',
  scheduledFacilities.condo.eventCapacityPerStation === 2
  && scheduledFacilities.condo.stationCount === 5
  && scheduledFacilities.feeder.eventCapacityPerStation === 13
  && scheduledFacilities.feeder.stationCount === 1,
  scheduledFacilities);

const splitTooShortFacilities = ranchLaborStats('Hatch', cfg({
  feeder: 'ink',
  happyMods: { groomed: false, condo: true },
  happinessMode: 'cycle',
  happinessCycle: {
    schemaVersion: 1,
    segments: [
      { id: 'short-a', durationSeconds: 2, happiness: 4, allowedUses: { condo: true, ink: true } },
      { id: 'short-b', durationSeconds: 2, happiness: 4, allowedUses: { condo: true, ink: true } },
      { id: 'closed', durationSeconds: 596, happiness: -1, allowedUses: { condo: false, ink: false } },
    ],
  },
}), 1);
check('公寓与直饮器的短区间均不能跨段拼接，并标记为无法完成',
  splitTooShortFacilities.condo.availableSecondsPerCycle === 4
  && splitTooShortFacilities.condo.stationCount === null
  && splitTooShortFacilities.feeder.availableSecondsPerCycle === 4
  && splitTooShortFacilities.feeder.eventCapacityPerStation === 0
  && splitTooShortFacilities.feeder.stationCount === null,
  splitTooShortFacilities);

const ungroomed = ranchLaborStats('Hatch', cfg({ happyMods: { groomed: false } }), 999);
const wild = ranchLaborStats('Hatch', cfg({ tame: false, happyMods: { groomed: true } }), 999);
check('未启用梳理或野生群均无梳理劳动',
  ungroomed.grooming.stationCount === 0
  && wild.grooming.stationCount === 0);

const babyPopulation = ranchLaborStats('Hatch', cfg({ replenish: 'baby' }), 100);
check('默认 H20 补幼崽时按成年占比与 3 周期打扮时长计算梳理次数',
  near(babyPopulation.groomedDurationCycles, 3)
  && near(babyPopulation.grooming.eventsPerCycle, babyPopulation.adultCount / 3)
  && babyPopulation.adultCount < 100,
  { adults: babyPopulation.adultCount, events: babyPopulation.grooming.eventsPerCycle });

const dreckoConfig = cfg({ fed: true, shear: true });
const dreckoPorts = critterPorts('Drecko', dreckoConfig);
const drecko = ranchLaborStats('Drecko', dreckoConfig, 24);
const dreckoDropKg = 2;
const expectedShears = dreckoPorts.meta.shearPerCycle * 24 / dreckoDropKg;
check('剪毛次数由既有周期产量除以单次掉落质量推导',
  near(drecko.shearing.eventsPerCycle, expectedShears)
  && near(drecko.shearing.workSecondsPerCycle, expectedShears * SHEARING_SECONDS_PER_EVENT),
  drecko.shearing);
check('修剪站平均功率只按实际 12 秒工作占空比计算',
  near(
    drecko.shearingAveragePowerW,
    SHEARING_STATION_NAMEPLATE_POWER_W
      * drecko.shearing.workSecondsPerCycle
      / RANCH_STATION_SECONDS_PER_CYCLE,
  ),
  drecko.shearingAveragePowerW);
const noShear = ranchLaborStats('Drecko', cfg({ fed: true, shear: false }), 1000);
check('关闭剪毛后修剪劳动与平均功率均为 0',
  noShear.shearing.stationCount === 0 && noShear.shearingAveragePowerW === 0);

check('四种挤奶每批质量严格为 200/800/200/100kg',
  JSON.stringify(MILKING_BATCH_KG) === JSON.stringify({ Moo: 200, DieselMoo: 800, Squid: 200, SeaHorse: 100 })
  && Object.keys(MILKING_BATCH_KG).every((id) => id in MILKABLE)
  && Object.keys(MILKABLE).every((id) => id in MILKING_BATCH_KG));
for (const critterId of Object.keys(MILKING_BATCH_KG) as (keyof typeof MILKING_BATCH_KG)[]) {
  const config = cfg({ fed: true, milked: true, happiness: 8 });
  const ports = critterPorts(critterId, config);
  const stats = ranchLaborStats(critterId, config, 8);
  const expectedEvents = (ports.meta.milkPerCycleKg ?? 0) * 8 / MILKING_BATCH_KG[critterId];
  check(`${critterId} 挤奶次数由周期产量除以每批质量推导`,
    near(stats.milking.eventsPerCycle, expectedEvents)
    && near(stats.milking.workSecondsPerCycle, expectedEvents * MILKING_SECONDS_PER_EVENT),
    stats.milking);
}
const noMilk = ranchLaborStats('Moo', cfg({ fed: true, milked: false }), 1000);
check('未启用挤奶时无挤奶劳动', noMilk.milking.stationCount === 0);
const fullMooLabor = ranchLaborStats('Moo', cfg({ fed: true, milked: true, happiness: 4 }), 100);
const glumMooLabor = ranchLaborStats('Moo', cfg({ fed: true, milked: true, happiness: -1 }), 100);
check('郁闷导致奶量下降时挤奶事件和工作秒同步按 μ0.2/0.9 降低',
  near(glumMooLabor.milking.eventsPerCycle, fullMooLabor.milking.eventsPerCycle * 0.2 / 0.9)
  && near(glumMooLabor.milking.workSecondsPerCycle, fullMooLabor.milking.workSecondsPerCycle * 0.2 / 0.9),
  { full: fullMooLabor.milking, glum: glumMooLabor.milking });

const zero = ranchLaborStats('Hatch', cfg({ rancherHusbandry: 10 }), Number.NaN);
check('非法种群数量回退为 0，所有劳动为 0',
  zero.adultCount === 0
  && zero.grooming.stationCount === 0
  && zero.condo.stationCount === 0
  && zero.feeder.stationCount === 0
  && zero.shearing.stationCount === 0
  && zero.milking.stationCount === 0);

check('事件用时常量保持梳理 12 / 修剪 12 / 挤奶 20 / 直饮 4 秒',
  GROOMING_SECONDS_PER_EVENT === 12
  && SHEARING_SECONDS_PER_EVENT === 12
  && MILKING_SECONDS_PER_EVENT === 20
  && MILK_FEEDER_SECONDS_PER_EVENT === 4);

if (failures) {
  console.error(`\n${failures} ranch labor checks failed.`);
  process.exit(1);
}
console.log('\nAll ranch labor checks passed.');
