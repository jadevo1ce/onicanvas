// 设备类新版面板静态回归：node --import tsx src/components/detail/utilityUi.check.ts
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { i18n, initializeI18n } from '../../i18n';
import { manualWorkStats } from '../../data/manualFabricatorModel';
import type { ManualWorkConfig } from '../../types';
import { processById, type Process } from '../../data/processes';
import { ManualRecipeWorkControl } from './DriverPanel';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const registry = expandStaticTranslations(
  readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8'),
  'drivers',
  ['driverText'],
);
const primitives = readFileSync(new URL('./primitives.tsx', import.meta.url), 'utf8');
const driverPanel = expandStaticTranslations(
  readFileSync(new URL('./DriverPanel.tsx', import.meta.url), 'utf8'),
  'detail',
  ['t'],
);
const utilityStart = registry.indexOf('// ── 藻类箱:');
const utilityEnd = registry.indexOf('// ── 复制人:', utilityStart);
const utilitySpecs = registry.slice(utilityStart, utilityEnd);

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const specSlice = (name: string, next: string) => {
  const start = utilitySpecs.indexOf(`  ${name}: {`);
  const end = utilitySpecs.indexOf(`  ${next}: {`, start);
  return utilitySpecs.slice(start, end);
};

const modernSpecs = [
  specSlice('algaeHabitat', 'iceMachine'),
  specSlice('iceMachine', 'steamTurbine'),
  specSlice('steamTurbine', 'researchReactor'),
  specSlice('researchReactor', 'geothermalHeatPump'),
  specSlice('liquidTepidizer', 'heatTransfer'),
  specSlice('heatTransfer', 'temperatureChange'),
  specSlice('radboltGenerator', 'manualGenerator'),
  specSlice('manualGenerator', 'duplicant'),
];
const sharedProductionSpecs = [
  specSlice('powerControlStation', 'farmStation'),
  specSlice('farmStation', 'liquidTepidizer'),
  specSlice('duplicantFacility', 'building'),
];

check('首批设备节点全部使用一卡宽数量与配方总览',
  modernSpecs.every((spec) => spec.includes('countOneCardWidth: true') && spec.includes('showRecipeOverview: true')));
check('光照、输出口径与热量核算保留两卡宽选择',
  !registry.includes('RunCapMode')
  && ['光照', '环境 CO₂', '输出口径', '加热模式', '热量核算'].every((label) => {
    const start = utilitySpecs.indexOf(`label: '${label}'`);
    return start >= 0 && utilitySpecs.slice(start, start + 180).includes("layout: 'two-card'");
  }));
check('设备数值输入统一为一卡宽并移除液冷机拖条',
  ['环境辐射', '长期运行率', '蒸汽温度', '入口水温', '冷却剂流量']
    .every((label) => registry.includes(`<OneCardSettingRow label="${label}"`))
  && !registry.slice(registry.indexOf('function HeatTransferFlow'), registry.indexOf('function HeatTransferSummary')).includes('type="range"'));
check('设备结论使用折叠说明，明细共用 MetricRows',
  ['AlgaeHabitatSummary', 'IceMachineSummary', 'RadboltGeneratorSummary', 'ManualGeneratorSummary', 'SteamTurbineSummary', 'ResearchReactorSummary', 'LiquidTepidizerSummary', 'HeatTransferSummary']
    .every((name) => {
      const start = registry.indexOf(`function ${name}`);
      const end = registry.indexOf('\nfunction ', start + 10);
      const section = registry.slice(start, end);
      return section.includes('<CalculationDisclosure') && (section.includes('<MetricRows') || name === 'AlgaeHabitatSummary');
    })
  && primitives.includes('export function MetricRows'));
check('设备摘要不再绘制旧式连续数据卡和顶部边线',
  ['IceMachineSummary', 'RadboltGeneratorSummary', 'ManualGeneratorSummary', 'SteamTurbineSummary', 'ResearchReactorSummary', 'LiquidTepidizerSummary', 'HeatTransferSummary']
    .every((name) => {
      const start = registry.indexOf(`function ${name}`);
      const end = registry.indexOf('\nfunction ', start + 10);
      const section = registry.slice(start, end);
      return !section.includes('border-t border-black/10') && !section.includes('bg-black/[0.025]');
    }));
check('共用发电机调校去除旧复选框并使用统一两卡/一卡控件',
  registry.includes('<TwoCardSettingRow label="工程师调校">')
  && registry.includes('<OneCardSettingRow label="安装者机械"')
  && registry.includes('<TwoCardSettingRow label="安装区">')
  && !registry.slice(registry.indexOf('export function GeneratorTuneControl'), registry.indexOf('function PowerControlStationMaterial')).includes('type="checkbox"'));
check('全局电力核算只显示核心结论并按需展开明细',
  driverPanel.includes('<CalculationDisclosure summary={`${headlinePower} · ${headlineEnergy}`')
  && driverPanel.includes("const headlineEnergy = exact")
  && !driverPanel.slice(driverPanel.indexOf('function PowerAccountingSection'), driverPanel.indexOf('const manualNumber')).includes('bg-white/45 p-2'));
check('普通建筑保留数量与说明，移除模式切换',
  driverPanel.includes('unit={unitWord} oneCardWidth')
  && !driverPanel.includes('setBuildingMode')
  && driverPanel.includes('填写数量即固定运行，清空后自动计算'));
check('普通建筑人工条件保留自然分区、一卡属性和折叠明细',
  driverPanel.includes('<h3 className="text-xs font-bold text-ink">"复制人工作"</h3>')
  && driverPanel.includes('<OneCardSettingRow label="操作者"')
  && driverPanel.includes('<CalculationDisclosure summary={calculationSummary}>')
  && driverPanel.includes('<MetricRows rows={metricRows}')
  && !driverPanel.includes('▼</span>复制人工作'));
await initializeI18n();
const research = processById.get('b:ResearchCenter#0');
const fabrication = [...processById.values()].find((process) => (
  process.entityId === 'MicrobeMusher' && manualWorkStats(process).applicable
));
if (!research || !fabrication) throw new Error('Missing manual work panel fixtures');

function renderWorkConditions(recipe: Process, config: ManualWorkConfig) {
  return renderToStaticMarkup(createElement(ManualRecipeWorkControl, {
    entityId: recipe.entityId, recipes: [recipe], selectedRecipeIds: [recipe.id], config, onChange() {},
  }));
}

await i18n.changeLanguage('zh-CN');
const litLaboratory = renderWorkConditions(research, { lit: true, inLaboratory: false, studyToolsCount: 2 });
const darkLaboratory = renderWorkConditions(research, { lit: false, inLaboratory: true });
check('研究站的方形条件卡区分光照、实验室和工具，三项分别显示状态',
  litLaboratory.includes('data-work-condition-grid=""')
  && /<button[^>]*aria-pressed="true"[^>]*>(?:(?!<\/button>).)*明亮的工作区(?:(?!<\/button>).)*\+15%/u.test(litLaboratory)
  && /<button[^>]*aria-pressed="false"[^>]*>(?:(?!<\/button>).)*实验室(?:(?!<\/button>).)*\+10%/u.test(litLaboratory)
  && /<input[^>]*aria-label="研究工具数量"[^>]*value="2"/u.test(litLaboratory)
  && /<button[^>]*aria-pressed="true"[^>]*>(?:(?!<\/button>).)*实验室/u.test(darkLaboratory)
  && /<input[^>]*aria-label="研究工具数量"[^>]*value="0"/u.test(darkLaboratory));

await i18n.changeLanguage('en');
const fabricator = renderWorkConditions(fabrication, { lit: false, inLaboratory: true, fabricatorSupport: true, studyToolsCount: 2 });
check('人工食物配方仅展示适用的生产条件',
  fabricator.includes('data-work-condition-grid=""')
  && /<button[^>]*aria-pressed="false"[^>]*>(?:(?!<\/button>).)*Lit Workspace/u.test(fabricator)
  && /<button[^>]*aria-pressed="true"[^>]*>(?:(?!<\/button>).)*Cooking Tools/u.test(fabricator)
  && !/Laboratory|Study Tools/u.test(fabricator));

const workBase = manualWorkStats(research, { attributeLevel: 0 });
const workLight = manualWorkStats(research, { attributeLevel: 0, lit: true });
const workRoom = manualWorkStats(research, { attributeLevel: 0, inLaboratory: true });
const workTools = manualWorkStats(research, { attributeLevel: 0, studyToolsCount: 2 });
const workAll = manualWorkStats(research, { attributeLevel: 0, lit: true, inLaboratory: true, studyToolsCount: 2 });
check('研究工作效率以原始倍率为分母，光照、实验室和两件研究工具独立相加',
  workBase.efficiencyMultiplier === 3
  && workLight.efficiencyMultiplier === 3.15
  && workRoom.efficiencyMultiplier === 3.1
  && workTools.efficiencyMultiplier === 3.1
  && Math.abs(workAll.efficiencyMultiplier - 3.35) < 1e-9
  && workBase.baseSeconds != null && workAll.workSeconds != null
  && Math.abs(workAll.workSeconds * 3.35 - workBase.baseSeconds) < 1e-9);

check('普通建筑热量核算使用两卡选择和折叠结论',
  driverPanel.includes('<h3 className="text-xs font-bold text-ink">"热量核算"</h3>')
  && driverPanel.includes('<TwoCardSettingRow label="Heat 输入">')
  && driverPanel.includes("summary={t(heatMode === 'normal'")
  && !driverPanel.includes('▼</span>热量核算'));
check('电控站、农业站和人物设施接入一卡数量与配方总览',
  sharedProductionSpecs.every((spec) => spec.includes('countOneCardWidth: true') && spec.includes('showRecipeOverview: true')));
check('电控站与农业站使用统一制作条件和折叠产能结论',
  (registry.match(/<OneCardSettingRow label="制作者机械"/g)?.length ?? 0) === 2
  && (registry.match(/<TwoCardSettingRow label="工作区">/g)?.length ?? 0) >= 2
  && registry.includes("driverText('dynamic.d079', { value0: tuneNumber(stats.chipsPerCycle, 3) })")
  && registry.includes("driverText('dynamic.d082', { value0: tuneNumber(stats.itemsPerCycle, 2) })"));
check('普通发电机调校入口不再恢复旧式外框',
  registry.includes('return <div className="mb-3">{body}</div>;')
  && !registry.slice(registry.indexOf('export function GeneratorTuneControl'), registry.indexOf('function PowerControlStationMaterial')).includes('bg-white/45 p-2'));

if (failures) process.exit(1);
console.log('\n设备类新版 UI 全部通过 ✅');
