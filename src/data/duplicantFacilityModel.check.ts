import { processPowerProfile } from './powerModel';
import { officialGameName } from '../i18n/game';
import { U60_RECREATION } from './u60Recreation';
// 复制人娱乐设施纯模型回归：node --import tsx src/data/duplicantFacilityModel.check.ts
import {
  DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER,
  DUPLICANT_FACILITIES,
  HOT_TUB_BLEACH_KG_PER_SECOND,
  duplicantFacilityByProcessId,
  duplicantFacilityCalculatedUsesPerCycle,
  duplicantFacilityPorts,
  duplicantFacilityUseSettingForKind,
  duplicantFacilityUseStats,
  duplicantPorts,
  bionicPorts,
  DEFAULT_BIONIC_CONFIG,
  DEFAULT_DUPLICANT_CONFIG,
  isServiceVisitProcess,
  normalizeHotTubOccupancy,
  processScaleUnitLabel,
  processById,
  processes,
} from './processes';
import { facilityUseMaterialId } from './virtualResources';
import { normalizeMinionServicesConfig } from './minionServicesModel';

let failures = 0;
const check = (label: string, condition: boolean, value?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `：${JSON.stringify(value)}`}`);
};
const near = (actual: number | undefined, expected: number, epsilon = 1e-9) => (
  actual != null && Math.abs(actual - expected) <= epsilon
);
const kgCycle = (rateGs: number): number => rateGs * 600 / 1000;
const inputRate = (processId: string, lit: boolean, occupancy = 1, materialId = 'BleachStone') => (
  duplicantFacilityPorts(processId, { lit, occupancy }).inputs.find((port) => port.materialId === materialId)?.rate ?? 0
);

const serviceVisitProcesses = processes.filter((process) => process.calculation.providerId === 'duplicant-facility');
check('全部卫生、洗浴与娱乐设施都声明为服务人次缩放',
  serviceVisitProcesses.length === 19
  && serviceVisitProcesses.every((process) => (
    isServiceVisitProcess(process)
    && process.scaleBasis === 'service-visits-per-cycle'
    && processScaleUnitLabel(process) === '人次/周期'
  )), serviceVisitProcesses.map((process) => ({
  id: process.id,
  scaleBasis: process.scaleBasis,
  unit: processScaleUnitLabel(process),
})));

const serviceFacilities = DUPLICANT_FACILITIES.filter((facility) => (
  facilityUseMaterialId(facility.processId) != null
));
check('全部厕所、卫生与娱乐设施每人次固定消耗 1 次独立使用事件',
  serviceFacilities.length === 18
  && serviceFacilities.every((facility) => {
    const materialId = facilityUseMaterialId(facility.processId);
    const port = duplicantFacilityPorts(facility.processId).inputs
      .find((candidate) => candidate.materialId === materialId);
    return near(kgCycle(port?.rate ?? 0), 1);
  }), serviceFacilities.map((facility) => ({
  processId: facility.processId,
  materialId: facilityUseMaterialId(facility.processId),
})));

const standardProcess = processById.get('d:standard');
const standardJuicerPorts = standardProcess
  ? duplicantPorts(standardProcess, {
      ...DEFAULT_DUPLICANT_CONFIG,
      services: { drinkMode: 'juicer' },
    })
  : undefined;
check('标准复制人选择榨汁机后按模型频率输出榨汁机使用事件',
  near(kgCycle(standardJuicerPorts?.outputs.find((port) => port.materialId === 'JuicerUse')?.rate ?? 0), 1),
standardJuicerPorts);

const bionicWashPorts = bionicPorts({
  ...DEFAULT_BIONIC_CONFIG,
  services: { washMode: 'sink' },
});
check('仿生人选择洗手池后按三周期日程输出洗手池使用事件',
  near(kgCycle(bionicWashPorts.outputs.find((port) => port.materialId === 'WashSinkUse')?.rate ?? 0), 1 / 3),
bionicWashPorts);

const standardBitePorts = standardProcess
  ? duplicantPorts(standardProcess, {
      ...DEFAULT_DUPLICANT_CONFIG,
      services: { receiveBites: true },
    })
  : undefined;
const bionicBitePorts = bionicPorts({
  ...DEFAULT_BIONIC_CONFIG,
  services: { receiveBites: true },
});
check('标准与仿生人物的蚋虱叮咬都是行为事件固定 1 次/周期·人',
  near(kgCycle(standardBitePorts?.inputs.find((port) => port.materialId === 'MosquitoBite')?.rate ?? 0), 1)
  && near(kgCycle(bionicBitePorts.inputs.find((port) => port.materialId === 'MosquitoBite')?.rate ?? 0), 1),
{ standard: standardBitePorts, bionic: bionicBitePorts });

check('热水浴缸人数缺省为1', normalizeHotTubOccupancy() === 1);
check('热水浴缸人数下限钳制为1', normalizeHotTubOccupancy(0) === 1);
check('热水浴缸人数上限钳制为4', normalizeHotTubOccupancy(5) === 4);
check('热水浴缸人数按整数归一', normalizeHotTubOccupancy(2.6) === 3);
check('热水浴缸人数 NaN 回退为1', normalizeHotTubOccupancy(Number.NaN) === 1);

const cases = [
  { id: 'b:EspressoMachine#0', seconds: 15, cycles: 0.75, powerW: 480 },
  { id: 'b:SodaFountain#0', seconds: 15, cycles: 0.75, powerW: 480 },
  { id: 'b:Juicer#0', seconds: 15, cycles: 0.75, powerW: 120 },
  { id: 'b:Sauna#0', seconds: 30, cycles: 3.95, powerW: 60 },
  { id: 'b:HotTub#0', seconds: 60, cycles: 7.95, powerW: 240 },
] as const;

for (const item of cases) {
  const dark = duplicantFacilityUseStats(item.id, { lit: false, occupancy: 1 });
  const lit = duplicantFacilityUseStats(item.id, { lit: true, occupancy: 1 });
  const usesPerCycle = 1 / Math.max(1, Math.ceil(item.cycles));
  check(`${item.id} 无光使用时间正确`, near(dark?.useSeconds, item.seconds), dark);
  check(`${item.id} 有光使用时间严格除以1.15`, near(lit?.useSeconds, item.seconds / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER), lit);
  check(`${item.id} 无光每人次功率系数正确`, near(dark?.averagePowerWPerVisit, item.powerW * item.seconds / 600), dark);
  check(`${item.id} 有光每人次功率严格除以1.15`, near(lit?.averagePowerWPerVisit, (item.powerW * item.seconds / 600) / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER), lit);
  check(`${item.id} 无光周期平均功率正确`, near(dark?.averagePowerWPerUser, item.powerW * item.seconds * usesPerCycle / 600), dark);
  check(`${item.id} 有光周期平均功率严格除以1.15`, near(lit?.averagePowerWPerUser, (item.powerW * item.seconds * usesPerCycle / 600) / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER), lit);
}

for (const processId of ['b:EspressoMachine#0', 'b:SodaFountain#0', 'b:Juicer#0', 'b:Sauna#0']) {
  const dark = duplicantFacilityPorts(processId, { lit: false });
  const lit = duplicantFacilityPorts(processId, { lit: true });
  check(`${processId} 光照不改变每次固定材料端口`, JSON.stringify(lit) === JSON.stringify(dark), { dark, lit });
}

const hotTubDefaultRate = duplicantFacilityByProcessId.get('b:HotTub#0')?.inputs[0]?.rate;
const hotTubCatalogRate = processById.get('b:HotTub#0')?.inputs[0]?.rate;
check('热水浴缸无光1人按7kg/人次登记', near(kgCycle(inputRate('b:HotTub#0', false, 1)), 7));
check('设施定义与目录端口都保存每人次账本',
  near(kgCycle(hotTubDefaultRate ?? 0), 7)
  && near(inputRate('b:HotTub#0', false, 1), hotTubCatalogRate ?? 0));
check('热水浴缸4人共用时每人漂白石严格除以4', near(
  inputRate('b:HotTub#0', false, 4),
  inputRate('b:HotTub#0', false, 1) / 4,
));
check('热水浴缸有光时每人漂白石严格除以1.15', near(
  inputRate('b:HotTub#0', true, 1),
  inputRate('b:HotTub#0', false, 1) / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER,
));
check('热水浴缸有光4人公式使用运行时7/60kg/s', near(
  kgCycle(inputRate('b:HotTub#0', true, 4)),
  HOT_TUB_BLEACH_KG_PER_SECOND * (60 / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER) / 4,
));
const hotTubFour = duplicantFacilityUseStats('b:HotTub#0', { lit: true, occupancy: 4 });
check('热水浴缸有光4人每人次功率同时除以1.15和4', near(
  hotTubFour?.averagePowerWPerVisit,
  240 * 60 / 600 / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER / 4,
) && near(
  hotTubFour?.averagePowerWPerUser,
  240 * 60 / 8 / 600 / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER / 4,
), hotTubFour);

check('娱乐室内：标准复制人把 Buff 持续时间向上对齐到每日休息日程',
  near(duplicantFacilityCalculatedUsesPerCycle('drink', 'standard'), 1)
  && near(duplicantFacilityCalculatedUsesPerCycle('waterCooler', 'standard'), 1 / 2)
  && near(duplicantFacilityCalculatedUsesPerCycle('sauna', 'standard'), 1 / 4)
  && near(duplicantFacilityCalculatedUsesPerCycle('hotTub', 'standard'), 1 / 8));
check('娱乐室内：仿生人把 Buff 持续时间向上对齐到三周期休息日程',
  near(duplicantFacilityCalculatedUsesPerCycle('drink', 'bionic'), 1 / 3)
  && near(duplicantFacilityCalculatedUsesPerCycle('waterCooler', 'bionic'), 1 / 3)
  && near(duplicantFacilityCalculatedUsesPerCycle('sauna', 'bionic'), 1 / 6));
check('非娱乐室：娱乐设施默认按每次固定休息使用，不受可见 Buff 时长限频',
  near(duplicantFacilityCalculatedUsesPerCycle('waterCooler', 'standard', false), 1)
  && near(duplicantFacilityCalculatedUsesPerCycle('sauna', 'standard', false), 1)
  && near(duplicantFacilityCalculatedUsesPerCycle('sauna', 'bionic', false), 1 / 3));
const manualOutsideRoom = normalizeMinionServicesConfig({
  saunaMode: 'sauna',
  facilityUses: { sauna: { mode: 'manual', usesPerCycle: 0.42, inRecreationRoom: false } },
}, 'standard');
check('娱乐室位置缺省开启，关闭后只改变模型默认值并保留手动频率',
  normalizeMinionServicesConfig(undefined, 'standard').facilityUses?.sauna?.inRecreationRoom === true
  && manualOutsideRoom.facilityUses?.sauna?.inRecreationRoom === false
  && near(duplicantFacilityUseSettingForKind('sauna', manualOutsideRoom).calculatedUsesPerCycle, 1)
  && near(duplicantFacilityUseSettingForKind('sauna', manualOutsideRoom).usesPerCycle, 0.42));
const bionicWash = duplicantFacilityPorts('b:WashSink#0', { minionModel: 'bionic' });
check('仿生人洗手端口仍是每人次5kg，默认频率单独为每三周期一次', near(
  kgCycle(bionicWash.inputs.find((port) => port.materialId === 'Water')?.rate ?? 0),
  5,
) && near(duplicantFacilityCalculatedUsesPerCycle('wash', 'bionic'), 1 / 3));
const blockedBionicHotTub = normalizeMinionServicesConfig({ hotTubMode: 'hotTub' }, 'bionic');
check('仿生人热水浴缸在数据归一层被阻断', blockedBionicHotTub.hotTubMode === 'none');

const racer = processById.get(U60_RECREATION.spaceRacer.processId)!;
const rNormal = duplicantFacilityUseStats(racer.id, { lit: true })!;
const rTurbo = duplicantFacilityUseStats(racer.id, { spaceRacerTurbo: true })!;
check('太空过山车两模式都为 30 秒，照明不加速，士气 5/8，功率逐次折算',
  near(rNormal.useSeconds, 30) && near(rTurbo.useSeconds, 30)
  && near(rNormal.morale, 5) && near(rTurbo.morale, 8)
  && near(rNormal.effectCycles, 7.95) && near(rTurbo.effectCycles, 7.95)
  && near(rNormal.averagePowerWPerVisit, 60) && near(rTurbo.averagePowerWPerVisit, 120));
const turboProfile = processPowerProfile(racer, { kind: 'process', processId: racer.id, duplicantFacility: { spaceRacerTurbo: true } });
check('涡轮太空过山车显示 2400 W 铭牌，实际累计按每人次 120 W·周期',
  near(turboProfile.consumedW, 120) && near(turboProfile.nameplateConsumedW, 2400));
const sand = duplicantFacilityUseStats(U60_RECREATION.sandpit.processId, { lit: true })!;
const tramp = duplicantFacilityUseStats(U60_RECREATION.trampoline.processId, { lit: true })!;
check('沙坑照明缩短用时；蹦床不受照明加速且每次固定耗 1 kg 橡胶',
  near(sand.useSeconds, 30 / 1.15) && near(sand.morale, 2) && near(sand.effectCycles, 1.95)
  && near(tramp.useSeconds, 30) && near(tramp.peakPowerW, 0)
  && near(kgCycle(tramp.inputs.find((p) => p.materialId === 'Rubber')?.rate ?? 0), 1));
check('三个新设施使用官方中英名称且默认无新需求',
  Object.values(U60_RECREATION).every((s) => (
    officialGameName(s.entityId, { domain: 'recipes', locale: 'en' }) === s.en
    && officialGameName(s.entityId, { domain: 'recipes', locale: 'zh-CN' }) === s.zh))
  && !duplicantPorts(processById.get('d:standard')!).outputs.some((p) => p.materialId === 'TrampolineUse'));
const activeNew = duplicantPorts(processById.get('d:standard')!, { services: { u60Recreation: { trampoline: true, sandpit: true, spaceRacer: true } } });
check('标准复制人明确开启后按娱乐室频率发出独立使用事件',
  near(kgCycle(activeNew.outputs.find((p) => p.materialId === 'TrampolineUse')?.rate ?? 0), 0.5)
  && near(kgCycle(activeNew.outputs.find((p) => p.materialId === 'SandboxBuildingUse')?.rate ?? 0), 0.5)
  && near(kgCycle(activeNew.outputs.find((p) => p.materialId === 'AstronautTrainingCenterUse')?.rate ?? 0), 0.125));

console.log(failures === 0 ? '\n复制人娱乐设施纯模型 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
