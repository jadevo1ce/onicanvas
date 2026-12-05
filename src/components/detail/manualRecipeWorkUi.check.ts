// 人工配方详情面板静态回归：node --import tsx src/components/detail/manualRecipeWorkUi.check.ts
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { processes, type Process } from '../../data/processes';
import { i18n, initializeI18n } from '../../i18n';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';
import { ManualRecipeWorkControl, OxyliteForgeWorkControl } from './DriverPanel';

await initializeI18n();
await i18n.changeLanguage('zh-CN');

const source = expandStaticTranslations(
  readFileSync(new URL('./DriverPanel.tsx', import.meta.url), 'utf8'),
  'detail',
  ['t'],
);
const hasFoldedCalculation = source.includes('<CalculationDisclosure summary={calculationSummary}>')
  && source.includes('<MetricRows rows={metricRows} />')
  && source.includes('{modelNote}</p>');

let failed = 0;
const check = (name: string, condition: boolean) => {
  if (condition) console.log(`  OK  ${name}`);
  else {
    failed += 1;
    console.error(`  FAIL ${name}`);
  }
};

const recipesOf = (entityId: string): Process[] => processes.filter((entry) => entry.entityId === entityId);
const render = (
  entityId: string,
  config: { attributeLevel?: number; lit?: boolean; inLaboratory?: boolean; studyToolsCount?: number; fabricatorSupport?: boolean } = {},
  selectFirst = false,
) => {
  const recipes = recipesOf(entityId);
  return renderToStaticMarkup(createElement(ManualRecipeWorkControl, {
    entityId,
    config,
    recipes,
    selectedRecipeIds: selectFirst && recipes[0] ? [recipes[0].id] : undefined,
    onChange: () => undefined,
  }));
};

const crusher = render('RockCrusher', { attributeLevel: 10, lit: true }, true);
check('碎石机显示机械属性输入', crusher.includes('机械属性'));
check('碎石机显示光照开关', crusher.includes('明亮的工作区') && crusher.includes('/oni-icons/FloorLamp.png') && crusher.includes('aria-pressed="true"'));
check('碎石机显示 2.15 倍工作速度', crusher.includes('工作速度') && crusher.includes('×2.15'));
check('普通人工配方以净工时摘要折叠披露稳态范围', crusher.includes('工作速度 ×2.15 · 净工时 18.6 秒/批')
  && hasFoldedCalculation
  && source.includes('按持续有复制人操作折算；不计搬运、等待、寻路、休息和换班'));

const fossil = render('FossilDig', { attributeLevel: 0, lit: false });
check('化石发掘点显示遗迹固定灯', fossil.includes('遗迹自带灯 · 固定 +15%'));
check('化石发掘点不提供光照开关', !fossil.includes('aria-pressed') && fossil.includes('/oni-icons/FloorLamp.png'));

const orbital = render('OrbitalResearchCenter', { attributeLevel: 10, lit: true, inLaboratory: true });
check('轨道数据收集实验仪提供实验室选项', orbital.includes('/oni-icons/AdvancedResearchCenter.png') && orbital.includes('实验室') && orbital.includes('+10%'));
check('轨道仪三项加成显示 2.25 倍', orbital.includes('×2.25'));

const chemical = render('ChemicalRefinery', { attributeLevel: 10, lit: true, inLaboratory: true });
check('化学精炼器显示科学属性', chemical.includes('科学属性'));
check('化学精炼器不提供实验室选项', !chemical.includes('/oni-icons/AdvancedResearchCenter.png'));

const researchStation = render('ResearchCenter', { attributeLevel: 10, lit: true, inLaboratory: true }, true);
check('研究站显示科学、光照与实验室设置', researchStation.includes('科学属性')
  && researchStation.includes('明亮的工作区') && researchStation.includes('实验室'));
check('研究站叠加固有 +200% 后显示 7.25 倍', researchStation.includes('×7.25')
  && source.includes("t('driver.facilityBonus'") && source.includes('signedPercent(stats.flatEfficiencyBonus)'));
check('研究设施净工作时间使用秒/研究点', researchStation.includes('秒/研究点'));

const nuclearResearch = render('NuclearResearchCenter', { attributeLevel: 10, lit: true, inLaboratory: true });
check('材料研究终端没有错误叠加固有 +200%', nuclearResearch.includes('×5.25')
  && !nuclearResearch.includes('设施固有'));

const metal = render('MetalRefinery', { attributeLevel: 10, lit: true }, true);
check('金属精炼器以净工时摘要折叠披露 40 秒液管瓶颈', metal.includes('工作速度 ×2.15 · 净工时 18.6 秒/批')
  && hasFoldedCalculation && source.includes("'driver.longTermBatchInterval'")
  && source.includes('形成至少 40 秒/批的长期间隔'));
check('金属精炼器折叠详情披露转换活跃占比', hasFoldedCalculation
  && source.includes("label: '转换活跃占比'")
  && source.includes('属性加速仍会减少复制人工时和设备活跃占比'));

const compost = render('Compost', { attributeLevel: 10, lit: true }, true);
check('堆肥显示力量属性与光照设置', compost.includes('力量属性') && compost.includes('明亮的工作区'));
check('堆肥以净工时摘要折叠披露翻堆与转换周期', compost.includes('工作速度 ×3.65 · 净工时 5.48 秒/次翻堆')
  && hasFoldedCalculation && source.includes("'driver.longTermCycle'")
  && source.includes('每转换 600 秒') && source.includes('20 秒基础翻堆时间'));
check('堆肥折叠详情披露长期吞吐、复制人工时与调度边界', hasFoldedCalculation
  && source.includes("label: '长期物料吞吐'") && source.includes("label: '复制人工时'")
  && source.includes('不计搬运、寻路、排队和任务等待'));

const oilWell = render('OilWellCap', { attributeLevel: 10, lit: true }, true);
check('油井显示机械属性与光照后的泄压时间', oilWell.includes('机械属性')
  && oilWell.includes('净工时 62.79 秒/次泄压') && oilWell.includes('明亮的工作区')
  && source.includes('stats.baseSeconds'));
check('油井折叠详情披露泄压停产、长期吞吐和平均人工占用边界', hasFoldedCalculation
  && source.includes('泄压时停产停耗电')
  && source.includes("label: '长期物料吞吐'") && source.includes("label: '复制人工时'")
  && source.includes('满压后的额外等待'));

const smoker = render('Smoker', { attributeLevel: 20, lit: true }, true);
check('熏炉显示烹饪属性与光照设置', smoker.includes('烹饪属性')
  && smoker.includes('aria-pressed="true"') && smoker.includes('明亮的工作区'));
check('熏炉 C20 有光显示 2.15 倍与 23.26 秒清空工作',
  smoker.includes('工作速度 ×2.15 · 净工时 23.26 秒/次清空')
  && hasFoldedCalculation && source.includes("'driver.longTermCycle'"));
check('熏炉说明区分 600 秒自动熏制与 50 秒基础清空，并披露长期折算边界',
  hasFoldedCalculation
  && source.includes('每批先自动熏制 600 秒')
  && source.includes('基础 50 秒')
  && source.includes('二氧化碳只在自动熏制期间排放'));

const dehydrator = render('FoodDehydrator', { attributeLevel: 20, lit: true, fabricatorSupport: true }, true);
check('脱水机复用烹饪工具方卡但不显示虚假的烹饪属性', dehydrator.includes('KitchenTools.png')
  && dehydrator.includes('烹饪工具') && !dehydrator.includes('>烹饪属性</span>')
  && dehydrator.includes('净工时 43.48 秒/次清空'));

const inactive = render('ResearchCenter', { lit: false, inLaboratory: false });
check('未开启的三个条件都提供可切换的未按下状态',
  (inactive.match(/aria-pressed="false"/g) ?? []).length === 3);
await i18n.changeLanguage('en');
const english = render('ResearchCenter', { lit: true, inLaboratory: false });
check('英文显示游戏名称并独立反映两个条件的状态',
  english.includes('Lit Workspace') && english.includes('Laboratory')
  && (english.match(/aria-pressed="true"/g) ?? []).length === 1
  && (english.match(/aria-pressed="false"/g) ?? []).length === 2);
const tileGrid = english.split('data-work-condition-grid=""')[1]?.split('<details')[0] ?? '';
check('工作条件卡复用方形组件，保留可键盘操作的状态与选中勾号',
  tileGrid.includes('oni-square-card') && tileGrid.includes('aspect-square')
  && tileGrid.includes('oni-square-card__content') && tileGrid.includes('aria-hidden="true">✓')
  && tileGrid.includes('aria-pressed="true"') && tileGrid.includes('aria-pressed="false"'));
const studyTile = tileGrid.split('oni-study-tools-tile')[1] ?? '';
const [studyToggle, studyFooter = ''] = studyTile.split('oni-square-card__footer');
check('研究工具数字输入和加减按钮在同一方卡内，与开关按钮分开',
  studyToggle.includes('aria-pressed="false"') && !studyToggle.includes('<input')
  && studyFooter.includes('aria-label="Number of Study Tools"')
  && studyFooter.includes('aria-label="Decrease Study Tools"')
  && studyFooter.includes('aria-label="Increase Study Tools"'));
const studyTools = render('ResearchCenter', { attributeLevel: 10, lit: true, inLaboratory: true, studyToolsCount: 2 });
check('两个研究工具叠加 +10%，并显示游戏图片、单件加成和数字微调控件',
  studyTools.includes('×7.35') && studyTools.includes('/oni-icons/u60-native-local-v1/ResearchArchives.png')
  && studyTools.includes('+5% per tool') && studyTools.includes('aria-label="Number of Study Tools"'));
check('无 U60 兼容接受器的轨道实验仪不显示研究工具',
  !render('OrbitalResearchCenter', { studyToolsCount: 2 }).includes('/oni-icons/u60-native-local-v1/ResearchArchives.png'));
const workshop = render('RockCrusher', { attributeLevel: 10, lit: true, fabricatorSupport: true }, true);
check('工坊工具使用原始图标，缩短工时而不改操作员倍率',
  workshop.includes('Workshop Tools') && workshop.includes('/oni-icons/u60-native-local-v1/WorkshopTools.png')
  && workshop.includes('−15% work time') && workshop.includes('2.15') && workshop.includes('15.81'));
const oxyliteForge = (active: boolean) => renderToStaticMarkup(createElement(OxyliteForgeWorkControl, { active, onToggle: () => undefined }));
check('氧石精炼炉英文方卡表达连续转换倍率、无人工工时标签', oxyliteForge(true).includes('Conversion ×1.15')
  && oxyliteForge(true).includes('Forge Tools') && oxyliteForge(true).includes('aria-pressed="true"')
  && !oxyliteForge(true).includes('work time'));
await i18n.changeLanguage('zh-CN');
const cooking = render('CookingStation', { fabricatorSupport: true }, true);
check('烹饪工具显示游戏原始图标与正式中文名',
  cooking.includes('烹饪工具') && cooking.includes('/oni-icons/u60-native-local-v1/KitchenTools.png'));
check('锻造工具使用原始图标与正式中文名称',
  render('GlassForge', { fabricatorSupport: true }).includes('锻造工具')
  && render('MetalRefinery', { fabricatorSupport: true }).includes('/oni-icons/u60-native-local-v1/ForgeTools.png'));
check('熏炉启用烹饪工具，不为氧石精炼炉或窑炉套用尚未实现的锻造工具',
  render('Smoker', { fabricatorSupport: true }).includes('/oni-icons/u60-native-local-v1/KitchenTools.png')
  && !render('OxyliteRefinery', { fabricatorSupport: true }).includes('/oni-icons/u60-native-local-v1/ForgeTools.png')
  && !render('Kiln', { fabricatorSupport: true }).includes('/oni-icons/u60-native-local-v1/ForgeTools.png'));
check('氧石精炼炉关闭时继续显示本地化原图方卡，避免启用按钮消失',
  oxyliteForge(false).includes('转换速率 ×1.15') && oxyliteForge(false).includes('/oni-icons/u60-native-local-v1/ForgeTools.png')
  && oxyliteForge(false).includes('aria-pressed="false"'));
if (failed) process.exit(1);
