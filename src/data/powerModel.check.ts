// 电力展示/汇总模型回归：pnpm exec tsx src/data/powerModel.check.ts
// Power 不再是计算图物质；建筑功率作为驱动元数据展示和汇总。
import { library } from './library';
import { REEF_GENERATOR_PROCESS_ID, processById, processesProducing, type ProcPort } from './processes';
import {
  formatEnergyKJPerCycle,
  formatPowerW,
  GEOTUNER_POWER_W,
  powerContributionForProcessNode,
  powerSummaryForNodes,
  processPowerProfile,
  wattsToKJPerCycle,
} from './powerModel';
import { DEFAULT_CRITTER_CONFIG } from './critterModel';
import { DIAMOND_PRESS_POWER_W, DIAMOND_PRESS_PROCESS_ID } from './radboltModel';
import {
  REEF_GENERATOR_AVERAGE_POWER_W,
  REEF_GENERATOR_PEAK_POWER_W,
  generatorTuneStats,
} from './generatorTuneModel';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const near = (a: number, b: number, tol = 0.001) => Math.abs(a - b) <= tol;
const rateOf = (ports: ProcPort[] | undefined, materialId: string): number => ports?.find((p) => p.materialId === materialId)?.rate ?? 0;

check('Power 不再注册为物质库材料', !library.materials.Power);
check('老配方库不注册空 I/O 纯功率配方', !Object.values(library.recipes).some((r) => r.inputs.length === 0 && r.outputs.length === 0));

const fuelGenerators = [
  { id: 'b:Generator#0', entityId: 'Generator', name: '煤炭发电机', input: 'Carbon', inputRate: 1000, power: 600, outputs: [{ id: 'CarbonDioxide', rate: 20 }] },
  { id: 'b:WoodGasGenerator#0:WoodLog', entityId: 'WoodGasGenerator', name: '木材燃烧器', input: 'WoodLog', inputRate: 1200, power: 300, outputs: [{ id: 'CarbonDioxide', rate: 170 }] },
  { id: 'b:PeatGenerator#0', entityId: 'PeatGenerator', name: '泥炭燃烧器', input: 'Peat', inputRate: 1000, power: 480, outputs: [{ id: 'CarbonDioxide', rate: 40 }, { id: 'DirtyWater', rate: 200 }] },
  { id: 'b:HydrogenGenerator#0', entityId: 'HydrogenGenerator', name: '氢气发电机', input: 'Hydrogen', inputRate: 100, power: 800, outputs: [] },
  { id: 'b:PetroleumGenerator#0:Petroleum', entityId: 'PetroleumGenerator', name: '石油发电机', input: 'Petroleum', inputRate: 2000, power: 2000, outputs: [{ id: 'CarbonDioxide', rate: 500 }, { id: 'DirtyWater', rate: 750 }] },
  { id: 'b:MethaneGenerator#0', entityId: 'MethaneGenerator', name: '天然气发电机', input: 'Methane', inputRate: 90, power: 800, outputs: [{ id: 'DirtyWater', rate: 67.5 }, { id: 'CarbonDioxide', rate: 22.5 }] },
];

for (const g of fuelGenerators) {
  const proc = processById.get(g.id);
  check(`${g.name} 注册为建筑过程`, !!proc);
  check(`${g.name} 消耗 ${g.input}`, near(rateOf(proc?.inputs, g.input), g.inputRate), `got ${rateOf(proc?.inputs, g.input)}`);
  check(`${g.name} 不再输出 Power 端口`, near(rateOf(proc?.outputs, 'Power'), 0), `got ${rateOf(proc?.outputs, 'Power')}`);
  check(`${g.name} 发电元数据 ${g.power} W`, proc?.powerGenerated === g.power, `got ${proc?.powerGenerated}`);
  for (const out of g.outputs) {
    check(`${g.name} 副产 ${out.id}`, near(rateOf(proc?.outputs, out.id), out.rate), `got ${rateOf(proc?.outputs, out.id)}`);
  }
}

check('processesProducing(Power) 为空', processesProducing('Power').length === 0, `got ${processesProducing('Power').map((p) => p.id).join(',')}`);
for (const processId of ['b:FloorLamp#0', 'b:PowerTransformerSmall#0', 'b:SolarPanel#0', 'b:ManualGenerator#0', 'b:ReefGenerator#0']) {
  check(`${processId} 纯功率建筑不进入过程库`, !processById.has(processId));
}
check('潮汐泉纯发电自然设施不进入过程库', !processById.has('g:SmallReefGeyser'));
const reefGenerator = processById.get(REEF_GENERATOR_PROCESS_ID);
check('潮汐涡轮机改由专用建筑过程登记', reefGenerator?.entityId === 'ReefGenerator'
  && reefGenerator.inputs.length === 0 && reefGenerator.outputs.length === 0);
check('潮汐涡轮机默认按长期平均 225W 计入功率', !!reefGenerator
  && near(processPowerProfile(reefGenerator).generatedW, REEF_GENERATOR_AVERAGE_POWER_W),
  `got ${reefGenerator ? processPowerProfile(reefGenerator).generatedW : 'missing'}`);
const m0Tune = generatorTuneStats({ enabled: true, tunerMachinery: 0, installerLit: false });
check('潮汐涡轮机调校后长期平均值应用 M0 稳态在线率', !!reefGenerator
  && near(processPowerProfile(reefGenerator, {
    kind: 'process', processId: reefGenerator.id, recipeIds: [reefGenerator.id],
    generatorTune: { enabled: true, tunerMachinery: 0, installerLit: false },
  }).generatedW, REEF_GENERATOR_AVERAGE_POWER_W * m0Tune.powerMultiplier));
const reefSummary = reefGenerator ? powerSummaryForNodes([
  { id: 'reef-summary', data: {
    kind: 'process', processId: reefGenerator.id, recipeIds: [reefGenerator.id], count: 2,
    generatorTune: { enabled: true, tunerMachinery: 0, installerLit: false },
  } },
], { 'reef-summary': { actualScale: 2, determined: true } }) : null;
const reefTunedSteadyW = 2 * REEF_GENERATOR_AVERAGE_POWER_W * m0Tune.powerMultiplier;
check('潮汐涡轮 2 台周期账本按长期平均基础功率 × 稳态调校倍率汇总', !!reefSummary
  && near(reefSummary.generatedW, reefTunedSteadyW)
  && near(reefSummary.netW, reefTunedSteadyW)
  && near(reefSummary.generatedKJPerCycle, reefTunedSteadyW * 0.6)
  && near(reefSummary.netKJPerCycle, reefTunedSteadyW * 0.6)
  && reefSummary.unknownCount === 0,
  JSON.stringify(reefSummary));
check('潮汐涡轮机说明保留喷发峰值 300W', reefGenerator?.note?.includes(`${REEF_GENERATOR_PEAK_POWER_W}W`) === true,
  reefGenerator?.note ?? '');

const turbine = processById.get('b:SteamTurbine2#thermal');
check('蒸汽涡轮发电元数据来自热模型', !!turbine && near(processPowerProfile(turbine).generatedW, 850), `got ${turbine ? processPowerProfile(turbine).generatedW : 'missing'}`);
check('蒸汽涡轮低于125°C时发电为0W', !!turbine && near(processPowerProfile(turbine, {
  kind: 'process', processId: turbine.id, recipeIds: [turbine.id], steamTurbine: { steamTempC: 124, openInlets: 5 },
}).generatedW, 0));
check('蒸汽涡轮单入口高温时平均发电封顶425W', !!turbine && near(processPowerProfile(turbine, {
  kind: 'process', processId: turbine.id, recipeIds: [turbine.id], steamTurbine: { steamTempC: 620, openInlets: 1 },
}).generatedW, 425));
check('蒸汽涡轮不再输出 Power 端口', near(rateOf(turbine?.outputs, 'Power'), 0), JSON.stringify(turbine?.outputs));

const tunedGeyser = processById.get('g:hot_water');
const tunedGeyserProfile = tunedGeyser ? processPowerProfile(tunedGeyser, {
  kind: 'process', processId: tunedGeyser.id, recipeIds: [tunedGeyser.id],
  geyser: { mode: 'quick', tuners: 2, eruptionPct: 0.5, yearPct: 0.6 },
}) : null;
check('两台地质调谐仪按30%喷发占比折算为72W周期平均耗电', !!tunedGeyserProfile
  && near(tunedGeyserProfile.consumedW, GEOTUNER_POWER_W * 2 * 0.3)
  && tunedGeyserProfile.nameplateConsumedW === GEOTUNER_POWER_W,
  JSON.stringify(tunedGeyserProfile));

for (const processId of ['g:OilWell', 'g:UnderwaterVent']) {
  const proc = processById.get(processId);
  check(`${processId} 不接入 Power 端口`, near(rateOf(proc?.inputs, 'Power') + rateOf(proc?.outputs, 'Power'), 0), JSON.stringify({ inputs: proc?.inputs, outputs: proc?.outputs }));
}
const oilWell = processById.get('g:OilWell');
const oilWellPower = oilWell ? processPowerProfile(oilWell) : null;
check('油井采油时铭牌240W，默认M20泄压停机后周期平均约234.146W', !!oilWellPower
  && near(oilWellPower.consumedW, 240)
  && near(oilWellPower.nameplateConsumedW ?? Number.NaN, 240)
  && near(oilWellPower.averageConsumedW ?? Number.NaN, 240 * 40 / 41)
  && near(oilWellPower.activeSecondsPerCycle ?? Number.NaN, 600 * 40 / 41),
  JSON.stringify(oilWellPower));
const oilWellContribution = oilWell ? powerContributionForProcessNode(oilWell, {
  kind: 'process', processId: oilWell.id, recipeIds: [oilWell.id], count: 1, pinned: true,
}, { actualScale: 1, determined: true }) : null;
check('固定一口油井周期耗电约140.49kJ且只统计采油运行时间', oilWellContribution?.status === 'exact'
  && near(oilWellContribution.consumedKJPerCycle ?? 0, (240 * 40 / 41) * 0.6)
  && near(oilWellContribution.activeUnitSecondsPerCycle ?? 0, 600 * 40 / 41),
  JSON.stringify(oilWellContribution));
const underwaterVent = processById.get('g:UnderwaterVent');
check('热气裂缝海洋钻机按维护周期平均计入约 73.85W 耗电', !!underwaterVent && near(processPowerProfile(underwaterVent).consumedW, 960 * 100 / 1300, 0.001), `got ${underwaterVent ? processPowerProfile(underwaterVent).consumedW : 'missing'}`);
const underwaterContribution = underwaterVent ? powerContributionForProcessNode(underwaterVent, {
  kind: 'process', processId: underwaterVent.id, recipeIds: [underwaterVent.id], count: 1, pinned: true,
}, { actualScale: 1, determined: true }) : null;
check('热气裂缝海洋钻机周期耗电约 44.31kJ，运行约 46.15秒/周期', underwaterContribution?.status === 'exact'
  && near(underwaterContribution.consumedKJPerCycle ?? 0, (960 * 100 / 1300) * 0.6, 0.001)
  && near(underwaterContribution.activeUnitSecondsPerCycle ?? 0, 600 * 100 / 1300, 0.001),
  JSON.stringify(underwaterContribution));

const conditioner = processById.get('b:LiquidConditioner#heatTransfer');
check('液冷机耗电元数据来自冷却剂配置', !!conditioner && near(processPowerProfile(conditioner, { kind: 'process', processId: conditioner.id, heatTransfer: { coolantId: 'Water', flowKgS: 10 } }).consumedW, 1200));
check('液冷机不再输入 Power 端口', near(rateOf(conditioner?.inputs, 'Power'), 0), JSON.stringify(conditioner?.inputs));

const regulator = processById.get('b:AirConditioner#heatTransfer');
const regulatorFullPacketProfile = regulator ? processPowerProfile(regulator, {
  kind: 'process', processId: regulator.id,
  heatTransfer: { coolantId: 'Hydrogen', flowKgS: 0.5, packetMode: 'full' },
}) : null;
check('温度调节器半流量满包间歇供气按 50% 活跃时间折算为 120W', !!regulatorFullPacketProfile
  && near(regulatorFullPacketProfile.consumedW, 120)
  && near(regulatorFullPacketProfile.activeSecondsPerCycle ?? 0, 300)
  && regulatorFullPacketProfile.nameplateConsumedW === 240,
  JSON.stringify(regulatorFullPacketProfile));
const regulatorContinuousProfile = regulator ? processPowerProfile(regulator, {
  kind: 'process', processId: regulator.id,
  heatTransfer: { coolantId: 'Hydrogen', flowKgS: 0.5, packetMode: 'continuous' },
}) : null;
check('温度调节器半流量连续小包供气仍持续消耗 240W', !!regulatorContinuousProfile
  && near(regulatorContinuousProfile.consumedW, 240)
  && near(regulatorContinuousProfile.activeSecondsPerCycle ?? 0, 600)
  && regulatorContinuousProfile.nameplateConsumedW === 240,
  JSON.stringify(regulatorContinuousProfile));
check('温度调节器不生成 Power 物质端口', near(rateOf(regulator?.inputs, 'Power'), 0), JSON.stringify(regulator?.inputs));

const tepidizer = processById.get('b:LiquidHeater#heat');
check('液体加热器普通模式耗电 960W', !!tepidizer && near(processPowerProfile(tepidizer, {
  kind: 'process', processId: tepidizer.id, liquidTepidizer: { mode: 'normal' },
}).consumedW, 960));
check('液体加热器高功率模式耗电 4000W', !!tepidizer && near(processPowerProfile(tepidizer, {
  kind: 'process', processId: tepidizer.id, liquidTepidizer: { mode: 'turbo' },
}).consumedW, 4000));

const radboltGenerator = processById.get('b:HighEnergyParticleSpawner#radiation');
check('辐射粒子发生器零辐射时耗电 0W', !!radboltGenerator && near(processPowerProfile(radboltGenerator, {
  kind: 'process', processId: radboltGenerator.id, radboltGenerator: { radiationRadsPerCycle: 0 },
}).consumedW, 0));
check('辐射粒子发生器 218 rads/周期时耗电约 103.913W', !!radboltGenerator && near(processPowerProfile(radboltGenerator, {
  kind: 'process', processId: radboltGenerator.id, radboltGenerator: { radiationRadsPerCycle: 218 },
}).consumedW, (218 / 600) * 286));
check('辐射粒子发生器高辐射时耗电封顶 480W', !!radboltGenerator && near(processPowerProfile(radboltGenerator, {
  kind: 'process', processId: radboltGenerator.id, radboltGenerator: { radiationRadsPerCycle: 4000 },
}).consumedW, 480));

// 服务设施的单位功率是每人次系数：节点总人次/周期再负责汇总。
// 有光只把一次使用时间除以 1.15；热水浴缸还要由平均同时使用人数分摊整栋建筑耗电。
const recreationPowerSpecs = [
  { processId: 'b:EspressoMachine#0', label: '意式浓缩咖啡机', nameplateW: 480, useSeconds: 15, buffCycles: 0.75 },
  { processId: 'b:SodaFountain#0', label: '汽水机', nameplateW: 480, useSeconds: 15, buffCycles: 0.75 },
  { processId: 'b:Juicer#0', label: '榨汁机', nameplateW: 120, useSeconds: 15, buffCycles: 0.75 },
  { processId: 'b:Sauna#0', label: '桑拿房', nameplateW: 60, useSeconds: 30, buffCycles: 3.95 },
  { processId: 'b:HotTub#0', label: '热水浴缸', nameplateW: 240, useSeconds: 60, buffCycles: 7.95 },
] as const;
for (const spec of recreationPowerSpecs) {
  const proc = processById.get(spec.processId);
  const dark = proc ? processPowerProfile(proc, {
    kind: 'process', processId: proc.id, recipeIds: [proc.id],
    duplicantFacility: { lit: false, occupancy: 1 },
  }) : null;
  const lit = proc ? processPowerProfile(proc, {
    kind: 'process', processId: proc.id, recipeIds: [proc.id],
    duplicantFacility: { lit: true, occupancy: 1 },
  }) : null;
  const expectedDarkW = spec.nameplateW * spec.useSeconds / 600;
  check(`${spec.label}默认无光每人次耗电系数精确`, !!dark
    && near(dark.consumedW, expectedDarkW)
    && near(dark.activeSecondsPerCycle ?? 0, spec.useSeconds)
    && dark.nameplateConsumedW === spec.nameplateW,
  JSON.stringify(dark));
  check(`${spec.label}有光后每人次占用时间与耗电系数均除以1.15，铭牌不变`, !!lit
    && near(lit.consumedW, expectedDarkW / 1.15)
    && near(lit.activeSecondsPerCycle ?? 0, spec.useSeconds / 1.15)
    && lit.nameplateConsumedW === spec.nameplateW,
  JSON.stringify(lit));
}

const hotTub = processById.get('b:HotTub#0');
const hotTubLitFour = hotTub ? processPowerProfile(hotTub, {
  kind: 'process', processId: hotTub.id, recipeIds: [hotTub.id],
  duplicantFacility: { lit: true, occupancy: 4 },
}) : null;
const expectedHotTubDarkW = 240 * 60 / 600;
check('热水浴缸有光且平均4人共用时，每人次耗电系数再除以4', !!hotTubLitFour
  && near(hotTubLitFour.consumedW, expectedHotTubDarkW / 1.15 / 4)
  && near(hotTubLitFour.activeSecondsPerCycle ?? 0, 60 / 1.15 / 4)
  && hotTubLitFour.nameplateConsumedW === 240,
JSON.stringify(hotTubLitFour));

const diamondPress = processById.get(DIAMOND_PRESS_PROCESS_ID);
check('钻石压机恢复 U59 运行功率 240W', !!diamondPress
  && near(processPowerProfile(diamondPress).consumedW, DIAMOND_PRESS_POWER_W),
  `got ${diamondPress ? processPowerProfile(diamondPress).consumedW : 'missing'}`);
const diamondContribution = diamondPress ? powerContributionForProcessNode(diamondPress, {
  kind: 'process', processId: diamondPress.id, recipeIds: [diamondPress.id], count: 1, pinned: true, mode: 'run',
}, { actualScale: 1, determined: true }) : null;
check('钻石压机满载一台周期耗电 144kJ', diamondContribution?.status === 'exact'
  && near(diamondContribution.consumedKJPerCycle ?? 0, 144), JSON.stringify(diamondContribution));

const plugSlug = [...processById.values()].find((p) => p.entityId === 'Staterpillar');
const plugSlugConfig = { ...DEFAULT_CRITTER_CONFIG, tame: true, fed: true, happiness: 4 };
check('电弧蛞蝓过程存在', !!plugSlug);
check('电弧蛞蝓满喂配置向电力模型提供周期平均200W', !!plugSlug && near(processPowerProfile(plugSlug, {
  kind: 'process', processId: plugSlug.id, recipeIds: [plugSlug.id], critter: plugSlugConfig,
}).generatedW, 200), `got ${plugSlug ? processPowerProfile(plugSlug, { kind: 'process', processId: plugSlug.id, critter: plugSlugConfig }).generatedW : 'missing'}`);
const unpluggedConfig = { ...plugSlugConfig, fed: false };
check('电弧蛞蝓不喂配置向电力模型提供继承卡路里积分≈46.43W', !!plugSlug && near(processPowerProfile(plugSlug, {
  kind: 'process', processId: plugSlug.id, recipeIds: [plugSlug.id], critter: unpluggedConfig,
}).generatedW, 650 / 14), `got ${plugSlug ? processPowerProfile(plugSlug, { kind: 'process', processId: plugSlug.id, critter: unpluggedConfig }).generatedW : 'missing'}`);
const incubatedEggConfig = { ...plugSlugConfig, replenish: 'egg' as const, incubator: true };
check('孵化器耗电按约定忽略', !!plugSlug && near(processPowerProfile(plugSlug, {
  kind: 'process', processId: plugSlug.id, recipeIds: [plugSlug.id], critter: incubatedEggConfig,
}).consumedW, 0));
check('补充蛋的 4 周期孵化阶段零发电，并按完整生命周期稀释活体发电', !!plugSlug && near(processPowerProfile(plugSlug, {
  kind: 'process', processId: plugSlug.id, recipeIds: [plugSlug.id], critter: incubatedEggConfig,
}).generatedW, 200 * 95 / 104));
for (const entityId of ['StaterpillarGas', 'StaterpillarLiquid']) {
  const variant = [...processById.values()].find((p) => p.entityId === entityId);
  check(`${entityId} 不向电力模型提供发电`, !!variant && near(processPowerProfile(variant, {
    kind: 'process', processId: variant.id, recipeIds: [variant.id], critter: plugSlugConfig,
  }).generatedW, 0));
}

const slugSummary = plugSlug ? powerSummaryForNodes([
  { id: 'slug-summary', data: { kind: 'process', processId: plugSlug.id, recipeIds: [plugSlug.id], count: 3, critter: plugSlugConfig } },
], { 'slug-summary': { actualScale: 3, determined: true } }) : null;
check('电力汇总按电弧蛞蝓只数缩放', !!slugSummary && near(slugSummary.generatedW, 600), `got ${slugSummary?.generatedW ?? 'missing'}`);

const summary = powerSummaryForNodes([
  { id: 'summary-generator', data: { kind: 'process', processId: 'b:Generator#0', recipeIds: ['b:Generator#0'], count: 2 } },
  { id: 'summary-turbine', data: { kind: 'process', processId: 'b:SteamTurbine2#thermal', recipeIds: ['b:SteamTurbine2#thermal'], count: 1, steamTurbine: { steamTempC: 200, openInlets: 5 } } },
  { id: 'summary-conditioner', data: { kind: 'process', processId: 'b:LiquidConditioner#heatTransfer', recipeIds: ['b:LiquidConditioner#heatTransfer'], count: 1, heatTransfer: { coolantId: 'Water', flowKgS: 10 } } },
  { id: 'summary-missing', data: { kind: 'process', processId: 'b:MetalRefinery_IronOre_Iron#missing', recipeIds: [] } },
], {
  'summary-generator': { actualScale: 2, determined: true },
  'summary-turbine': { actualScale: 1, determined: true },
  'summary-conditioner': { actualScale: 1, determined: true },
});
check('电力汇总统计已确定台数发电', near(summary.generatedW, 2050), `got ${summary.generatedW}`);
check('电力汇总统计已确定台数耗电', near(summary.consumedW, 1200), `got ${summary.consumedW}`);
check('电力汇总计算净电', near(summary.netW, 850), `got ${summary.netW}`);
check('电力汇总换算每周期发电 1230kJ', near(summary.generatedKJPerCycle, 1230), `got ${summary.generatedKJPerCycle}`);
check('电力汇总换算每周期耗电 720kJ', near(summary.consumedKJPerCycle, 720), `got ${summary.consumedKJPerCycle}`);
check('电力汇总换算每周期净电 510kJ', near(summary.netKJPerCycle, 510), `got ${summary.netKJPerCycle}`);

const missingSolve = powerSummaryForNodes([
  { id: 'missing-solve-generator', data: {
    kind: 'process', processId: 'b:Generator#0', recipeIds: ['b:Generator#0'], count: 4,
  } },
], {});
check('未钉死节点缺少 solver 结果时不再回退使用 count',
  missingSolve.generatedKJPerCycle === 0 && missingSolve.unknownCount === 1,
  JSON.stringify(missingSolve));

const pinnedPowerNode = { id: 'pinned-unpublished', data: {
  kind: 'process' as const,
  processId: 'b:Electrolyzer#0',
  recipeIds: ['b:Electrolyzer#0'],
  count: 1,
  pinned: true,
} };
const pinnedWithoutSolve = powerSummaryForNodes([pinnedPowerNode], {});
check('固定 1 台但尚未求解时不把 72kJ/周期配置值冒充实际耗电',
  near(pinnedWithoutSolve.consumedKJPerCycle, 0)
    && pinnedWithoutSolve.unknownCount === 1,
  JSON.stringify(pinnedWithoutSolve));
const pinnedRejected = powerSummaryForNodes([pinnedPowerNode], {
  'pinned-unpublished': { determined: false },
});
check('失败分量未发布 actualScale 时不把固定台数计入电力小计',
  near(pinnedRejected.consumedKJPerCycle, 0)
    && pinnedRejected.unknownCount === 1,
  JSON.stringify(pinnedRejected));
const pinnedPublishedWithUnknownSplit = powerSummaryForNodes([pinnedPowerNode], {
  'pinned-unpublished': {
    actualScale: 1,
    determined: false,
    recipes: [{ key: 'b:Electrolyzer#0', value: 1, determined: false }],
  },
});
check('固定总台数已发布时，即使配方拆分欠定仍按 1 台计 72kJ/周期',
  near(pinnedPublishedWithUnknownSplit.consumedKJPerCycle, 72)
    && pinnedPublishedWithUnknownSplit.unknownCount === 0,
  JSON.stringify(pinnedPublishedWithUnknownSplit));

const capNode = { id: 'cap-consumer', data: {
  kind: 'process' as const,
  processId: 'b:LiquidConditioner#heatTransfer',
  recipeIds: ['b:LiquidConditioner#heatTransfer'],
  count: 5,
  pinned: false,
  heatTransfer: { coolantId: 'Water', flowKgS: 10 },
} };
const capExact = powerSummaryForNodes([capNode], {
  'cap-consumer': { actualScale: 2, determined: true },
});
check('上次自动数量 5，本次运行 2 台，只计 1440kJ/周期', near(capExact.consumedKJPerCycle, 1440)
  && capExact.unknownCount === 0, JSON.stringify(capExact));
const capUnknown = powerSummaryForNodes([capNode], {});
check('缺少确定 actualScale 时不拿旧自动数量冒充耗电', near(capUnknown.consumedKJPerCycle, 0)
  && capUnknown.unknownCount === 1, JSON.stringify(capUnknown));
const underdetermined = powerSummaryForNodes([capNode], {
  'cap-consumer': { actualScale: 2, determined: false },
});
check('欠定 actualScale 不把推荐解冒充最终耗电', near(underdetermined.consumedKJPerCycle, 0)
  && underdetermined.unknownCount === 1, JSON.stringify(underdetermined));

check('1W 连续一周期 = 0.6kJ', near(wattsToKJPerCycle(1), 0.6));
check('功率格式化支持 kW', formatPowerW(1200) === '1.2 kW', `got ${formatPowerW(1200)}`);
check('周期电量格式化支持 MJ/周期', formatEnergyKJPerCycle(1230) === '1.23 MJ/周期', `got ${formatEnergyKJPerCycle(1230)}`);

console.log(fails === 0 ? '\n电力展示模型 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
