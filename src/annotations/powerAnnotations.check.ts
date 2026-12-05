// 铭牌功率节点标签回归：node --import tsx src/annotations/powerAnnotations.check.ts
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatusList } from '../components/annotations/NodeAnnotations';
import { processPowerProfile } from '../data/powerModel';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { generatorTuneStats } from '../data/generatorTuneModel';
import { processById, type Process } from '../data/processes';
import type { ProcessNodeData } from '../types';
import { POWER_AVERAGE_ANNOTATION_ID, POWER_NAMEPLATE_ANNOTATION_ID } from './powerAnnotations';
import { processAnnotations } from './processAnnotations';

let failures = 0;
const check = (label: string, condition: boolean, value?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `：${JSON.stringify(value)}`}`);
};
const near = (actual: number | undefined, expected: number, epsilon = 1e-6) => (
  actual != null && Math.abs(actual - expected) <= epsilon
);
const getProcess = (id: string): Process => {
  const found = processById.get(id);
  if (!found) throw new Error(`missing process ${id}`);
  return found;
};
const data = (proc: Process, extra: Partial<ProcessNodeData> = {}): ProcessNodeData => ({
  kind: 'process',
  processId: proc.id,
  ...extra,
});
const nameplate = (proc: Process, nodeData: ProcessNodeData) => processAnnotations(nodeData, proc).statuses
  .filter((item) => item.id === POWER_NAMEPLATE_ANNOTATION_ID);
const average = (
  proc: Process,
  nodeData: ProcessNodeData,
  solved?: { actualScale?: number; determined?: boolean },
) => processAnnotations(nodeData, proc, solved).statuses
  .filter((item) => item.id === POWER_AVERAGE_ANNOTATION_ID);

const electrolyzer = getProcess('b:Electrolyzer#0');
const electrolyzerData = data(electrolyzer, {
  count: 1,
  pinned: true,
  recipeIds: [electrolyzer.id],
});
const electrolyzerAverage = average(electrolyzer, electrolyzerData, {
  actualScale: 1,
  determined: true,
});
check('电解器显示整个节点的平均功率',
  electrolyzerAverage.length === 1
  && electrolyzerAverage[0]?.label === '平均功率：耗电 120 W', electrolyzerAverage);
check('固定电解器未获 solver 发布规模时平均功率仍显示待求',
  average(electrolyzer, electrolyzerData)[0]?.label === '平均功率：耗电 待求'
    && average(electrolyzer, electrolyzerData)[0]?.title?.includes('尚无可发布的实际运行规模') === true);

const diamond = getProcess('cr:DiamondPress_I_RefinedCarbon_O_Diamond');
const diamondData = data(diamond, { count: 4, recipeIds: [diamond.id] });
const diamondTags = nameplate(diamond, diamondData);
check('钻石压机无论节点数量多少都只显示一个单台铭牌标签',
  diamondTags.length === 1 && diamondTags[0]?.label === '铭牌功率：耗电 240 W', diamondTags);
check('铭牌标签说明不乘节点数量', diamondTags[0]?.title?.includes('不乘节点数量') === true, diamondTags[0]);
check('平均功率会乘节点实际规模',
  average(diamond, diamondData, { actualScale: 4, determined: true })[0]?.label === '平均功率：耗电 960 W');
check('节点规模待求时平均功率明确显示待求',
  average(diamond, diamondData)[0]?.label === '平均功率：耗电 待求');

const hydrogen = getProcess('b:HydrogenGenerator#0');
const tunedHydrogenData = data(hydrogen, {
  recipeIds: [hydrogen.id],
  generatorTune: { enabled: true, tunerMachinery: 20, installerLit: false },
});
const tunedHydrogenStats = generatorTuneStats(tunedHydrogenData.generatorTune);
const tunedHydrogenProfile = processPowerProfile(hydrogen, tunedHydrogenData);
const tunedHydrogenStatuses = processAnnotations(tunedHydrogenData, hydrogen).statuses;
check('调校按稳态在线率提高有效输出但不冒充基础硬件铭牌',
  near(tunedHydrogenProfile.nameplateGeneratedW, 800)
  && near(tunedHydrogenProfile.generatedW, 800 * tunedHydrogenStats.powerMultiplier), tunedHydrogenProfile);
check('调校发电机同时显示基础铭牌与工程师调校标签',
  tunedHydrogenStatuses.some((item) => item.label === '铭牌功率：发电 800 W' && item.tone === 'positive')
  && tunedHydrogenStatuses.some((item) => item.label === '工程师的调校'), tunedHydrogenStatuses);
const tuneStatus = tunedHydrogenStatuses.find((item) => item.label === '工程师的调校');
check('调校标签同时披露 Buff 激活 +50% 与含安装空窗的长期平均倍率',
  tuneStatus?.title?.includes('激活时使发电功率提高 50%') === true
  && tuneStatus.title.includes('在线率')
  && tuneStatus.title.includes('长期平均发电倍率'), tuneStatus);

const heater = getProcess('b:LiquidHeater#heat');
const normalHeaterTags = nameplate(heater, data(heater, { liquidTepidizer: { mode: 'normal' } }));
const turboHeaterTags = nameplate(heater, data(heater, { liquidTepidizer: { mode: 'turbo' } }));
check('液体加热器普通档显示960W铭牌', normalHeaterTags[0]?.label === '铭牌功率：耗电 960 W', normalHeaterTags);
check('液体加热器高功率档只显示4000W铭牌',
  turboHeaterTags.length === 1 && turboHeaterTags[0]?.label === '铭牌功率：耗电 4000 W', turboHeaterTags);

const conditioner = getProcess('b:LiquidConditioner#heatTransfer');
const conditionerData = data(conditioner, { heatTransfer: { coolantId: 'Water', flowKgS: 5 } });
const conditionerProfile = processPowerProfile(conditioner, conditionerData);
check('液温调节器半流量平均耗电600W但铭牌仍为1200W',
  near(conditionerProfile.consumedW, 600)
  && nameplate(conditioner, conditionerData)[0]?.label === '铭牌功率：耗电 1200 W', conditionerProfile);
check('液温调节器平均功率显示当前流量折算值',
  average(
    conditioner,
    { ...conditionerData, count: 1, pinned: true },
    { actualScale: 1, determined: true },
  )[0]?.label === '平均功率：耗电 600 W');

const underwater = getProcess('g:UnderwaterVent');
const underwaterData = data(underwater, { recipeIds: [underwater.id] });
const underwaterProfile = processPowerProfile(underwater, underwaterData);
check('海洋钻机周期平均约73.85W但铭牌显示运行时960W',
  near(underwaterProfile.consumedW, 960 * 100 / 1300, 0.001)
  && nameplate(underwater, underwaterData)[0]?.label === '铭牌功率：耗电 960 W', underwaterProfile);

const geyser = getProcess('g:hot_water');
const geotunedGeyserData = data(geyser, {
  recipeIds: [geyser.id],
  geyser: { mode: 'quick', tuners: 2, eruptionPct: 0.5, yearPct: 0.6 },
});
check('内置地质调谐仪显示单台120W铭牌且周期账本按喷发占比折算',
  near(processPowerProfile(geyser, geotunedGeyserData).consumedW, 72)
  && nameplate(geyser, geotunedGeyserData)[0]?.label === '铭牌功率：耗电 120 W',
  processPowerProfile(geyser, geotunedGeyserData));

const reef = getProcess('b:ReefGenerator#power');
const reefData = data(reef, { recipeIds: [reef.id] });
check('潮汐涡轮固定按长期平均225W入账并保留300W铭牌',
  near(processPowerProfile(reef, reefData).generatedW, 225)
  && nameplate(reef, reefData)[0]?.label === '铭牌功率：发电 300 W');

const turbine = getProcess('b:SteamTurbine2#thermal');
const coldTurbineData = data(turbine, { steamTurbine: { steamTempC: 124, openInlets: 5 } });
check('低温停机蒸汽涡轮实际输出0W但保留850W铭牌',
  near(processPowerProfile(turbine, coldTurbineData).generatedW, 0)
  && nameplate(turbine, coldTurbineData)[0]?.label === '铭牌功率：发电 850 W');

const espresso = getProcess('b:EspressoMachine#0');
const espressoDarkData = data(espresso, {
  recipeIds: [espresso.id],
  duplicantFacility: { lit: false, occupancy: 1 },
});
const espressoLitData = data(espresso, {
  recipeIds: [espresso.id],
  duplicantFacility: { lit: true, occupancy: 1 },
});
check('咖啡机每人次折算12W，标签始终显示480W铭牌',
  near(processPowerProfile(espresso, espressoDarkData).consumedW, 12)
  && nameplate(espresso, espressoDarkData)[0]?.label === '铭牌功率：耗电 480 W');
check('咖啡机有光时每人次耗电系数除以1.15，铭牌仍为480W',
  near(processPowerProfile(espresso, espressoLitData).consumedW, 12 / 1.15)
  && nameplate(espresso, espressoLitData)[0]?.label === '铭牌功率：耗电 480 W');

const hotTub = getProcess('b:HotTub#0');
const hotTubLitFourData = data(hotTub, {
  recipeIds: [hotTub.id],
  duplicantFacility: { lit: true, occupancy: 4 },
});
check('热水浴缸有光且平均4人共用时每人次耗电继续分摊，铭牌仍为240W',
  near(processPowerProfile(hotTub, hotTubLitFourData).consumedW, 240 * 60 / 600 / 1.15 / 4)
  && nameplate(hotTub, hotTubLitFourData)[0]?.label === '铭牌功率：耗电 240 W'
  && nameplate(hotTub, hotTubLitFourData)[0]?.title?.includes('单台设备') === true);

const station = getProcess('b:PowerControlStation:Copper');
check('无额定用电的电控站不生成铭牌标签', nameplate(station, data(station)).length === 0);

const glossyDrecko = [...processById.values()].find((proc) => proc.kind === 'critter' && proc.entityId === 'DreckoPlastic');
if (!glossyDrecko) throw new Error('missing DreckoPlastic process');
const glossyData = data(glossyDrecko, {
  count: 24,
  critter: { ...DEFAULT_CRITTER_CONFIG, fed: true, shear: true },
});
const glossyProfile = processPowerProfile(glossyDrecko, glossyData);
const glossyTag = nameplate(glossyDrecko, glossyData)[0];
check('修剪站按剪毛工时折算平均耗电，铭牌仍为每座60W',
  glossyProfile.consumedW > 0
  && glossyProfile.consumedW < 60
  && glossyTag?.label === '铭牌功率：耗电 60 W'
  && glossyTag.title?.includes('每座修剪站的额定耗电功率') === true,
  { glossyProfile, glossyTag });
check('修剪站铭牌说明不会误写成每只设备', glossyTag?.title?.includes('每只设备') === false, glossyTag);

const markup = renderToStaticMarkup(createElement(StatusList, { items: diamondTags }));
check('铭牌功率文字实际渲染在节点状态标签中', markup.includes('· 铭牌功率：耗电 240 W'), markup);
const averageMarkup = renderToStaticMarkup(createElement(StatusList, { items: electrolyzerAverage }));
check('平均功率文字实际渲染在节点状态标签中', averageMarkup.includes('· 平均功率：耗电 120 W'), averageMarkup);

console.log(failures === 0 ? '\n铭牌功率标签 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
