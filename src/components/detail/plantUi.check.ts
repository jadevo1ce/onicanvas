// 植物新版面板静态回归：node --import tsx src/components/detail/plantUi.check.ts
import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const registry = expandStaticTranslations(
  readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8'),
  'drivers',
  ['driverText'],
);
const driverPanel = readFileSync(new URL('./DriverPanel.tsx', import.meta.url), 'utf8');
const squarePicker = readFileSync(new URL('./SquareCardPicker.tsx', import.meta.url), 'utf8');
const squareCard = readFileSync(new URL('./SquareOptionCard.tsx', import.meta.url), 'utf8');
const critterFood = readFileSync(new URL('./critter/CritterFoodCardSection.tsx', import.meta.url), 'utf8');
const plantStart = registry.indexOf('const PLANT_NUMBER_INPUT_CLASS');
const plantEnd = registry.indexOf('const SAP_TREE_FOODS', plantStart);
const plantComponents = registry.slice(plantStart, plantEnd);
const specStart = registry.indexOf('// ── 植物:野生/人工');
const specEnd = registry.indexOf('// ── 试验体52B', specStart);
const plantSpec = registry.slice(specStart, specEnd);

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('植物数量与配方总览接入动物同款主结构',
  plantSpec.includes('countOneCardWidth: true')
  && plantSpec.includes('showRecipeOverview: true')
  && driverPanel.includes('showRecipeOverview && <DriverRecipeOverview')
  && driverPanel.includes('oneCardWidth={countOneCardWidth}'));
check('种植、热量核算与通用输出全部使用两卡宽设置行',
  ["label: '种植'", "label: '热量核算'", "label: '输出'"].every((label) => {
    const start = plantSpec.indexOf(label);
    return start >= 0 && plantSpec.slice(start, start + 220).includes("layout: 'two-card'");
  }));
check('动物食物、植物灌溉与食肉植物猎物共用方形选择组件',
  critterFood.includes('<SquareCardPicker')
  && plantComponents.match(/<SquareCardPicker/g)?.length === 3
  && plantComponents.includes('title="灌溉"')
  && plantComponents.includes('title="环境气体"')
  && plantComponents.includes('title="猎物"')
  && squarePicker.includes('grid grid-cols-3 gap-2')
  && squarePicker.includes("mode: 'single' | 'multi' | 'ordered-multi'")
  && squarePicker.includes("event.dataTransfer.effectAllowed = 'move'"));
check('植物灌溉与猎物不再使用旧纵向配方选择器',
  !plantComponents.includes('<RecipePicker')
  && !plantComponents.includes('<RecipeCard'));
check('乔木、漫殖藤、塔藻与糖心树的数值输入统一为一卡宽',
  ['有效分枝', '有效藤蔓', '有效枝杈', '枝杈光照'].every((label) => plantComponents.includes(`<OneCardSettingRow label="${label}"`))
  && plantComponents.includes("const PLANT_NUMBER_INPUT_CLASS = 'w-full'")
  && !plantComponents.includes('PLANT_NUMBER_INPUT_CLASS = \'h-9')
  && !plantComponents.includes('focus:border-codex-maroon')
  && !plantComponents.includes('className="w-14 border')
  && !plantComponents.includes('className="w-20 border'));
check('农业站、种子与外壳统一为两卡宽设置，变异下拉统一为饥饿难度同款一卡宽',
  ['农业站', '种子', '植物外壳'].every((label) => plantComponents.includes(`<TwoCardSettingRow label="${label}"`))
  && plantComponents.includes('<SelectSettingRow label="变异"'));
check('冰息萝卜使用可搜索的单选方卡目录并明确支持真空',
  plantComponents.includes('function WheezewortOptions')
  && plantComponents.includes('title="环境气体"')
  && plantComponents.includes('mode="single"')
  && plantComponents.includes('addLabel="更换气体"')
  && plantComponents.includes('addIcon="replace"')
  && plantComponents.includes('searchPlaceholder="搜索气体…"')
  && plantComponents.includes('WHEEZEWORT_ENVIRONMENT_OPTIONS.map')
  && plantComponents.includes("id === WHEEZEWORT_VACUUM_ID")
  && plantComponents.includes("id === WHEEZEWORT_VACUUM_ID ? iconUrl('ui/none') : iconUrl(id)")
  && !plantComponents.includes('<SelectSettingRow label="环境气体"'));
check('授粉使用带原生小动物图标的三列方形选项卡',
  plantComponents.includes("<h3 className=\"text-xs font-bold text-ink\">\"授粉\"</h3>")
  && plantComponents.includes('<SquareCardGrid role="group" aria-label="授粉方式">')
  && plantComponents.includes('iconSrc={iconUrl(option.tendingMaterial)}')
  && plantComponents.includes('<SquareOptionCard')
  && plantComponents.includes('selected={active}')
  && !plantComponents.includes('<TwoCardSettingRow label="授粉">')
  && squareCard.includes('grid-template-columns: repeat(3') === false
  && squareCard.includes('oni-square-card-grid grid grid-cols-3 gap-2'));
check('主要物种专属模式统一为两卡宽设置',
  ['收获方式', '光照', '生产方式', '拟蛾照料'].every((label) => plantComponents.includes(`<TwoCardSettingRow label="${label}"`)));
check('烟囱珊瑚光照充足时可设置 0-100% 的周期充足占比',
  plantComponents.includes('<OneCardSettingRow label="周期充足占比"')
  && plantComponents.includes('<DraftNumberInput min={0} max={100} step={1} value={litPercent}')
  && plantComponents.includes('oxyCoralLitFraction: normalizeOxyCoralLitFraction(value / 100)')
  && plantComponents.includes("{lit && (")
  && plantSpec.includes('PLANT_GRAPH_COVERAGE.oxyCoralLitFraction'));
check('人工收割/自然掉落使用统一开关，并附带生长加等待的折叠算法说明',
  plantComponents.includes('function PlantHarvestModeControl')
  && plantComponents.includes("{ v: 'manual', label: '人工收割' }")
  && plantComponents.includes("{ v: 'natural', label: '自然掉落' }")
  && plantComponents.includes('OldAge 计时结束')
  && plantComponents.includes('成熟等待期间人工植株仍持续消耗水肥')
  && !plantComponents.includes('onChange={(vineMode)')
  && !plantComponents.includes('onChange={(v) => ctx.update({ seaTreeMode: v })'));
check('计算说明收口为结果优先的折叠块并移除行外缩进说明',
  (plantComponents.match(/<CalculationDisclosure/g)?.length ?? 0) >= 10
  && !plantComponents.includes('className="ml-14')
  && !plantSpec.includes('footer: (ctx) =>'));

if (failures) process.exit(1);
console.log('\n植物新版 UI 全部通过 ✅');
