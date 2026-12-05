// 全节点设计语言覆盖回归：node --import tsx src/components/detail/designLanguageCoverage.check.ts
import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const registry = expandStaticTranslations(
  readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8'),
  'drivers',
  ['driverText'],
);
const panel = readFileSync(new URL('./DriverPanel.tsx', import.meta.url), 'utf8');
const primitives = readFileSync(new URL('./primitives.tsx', import.meta.url), 'utf8');
const addon = readFileSync(new URL('./AddonModules.tsx', import.meta.url), 'utf8');
const squarePicker = readFileSync(new URL('./SquareCardPicker.tsx', import.meta.url), 'utf8');
const foldPanel = readFileSync(new URL('./FoldPanel.tsx', import.meta.url), 'utf8');
const material = expandStaticTranslations(
  readFileSync(new URL('../MaterialDetail.tsx', import.meta.url), 'utf8'),
  'detail',
  ['t'],
);
const recipePicker = readFileSync(new URL('../recipe/RecipePicker.tsx', import.meta.url), 'utf8');
const stylesheet = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('声明式选项默认使用两卡宽，只为显式兼容项保留旧布局',
  panel.includes("if (f.layout !== 'standard')")
  && panel.includes('<TwoCardSettingRow label={f.label}>')
  && registry.includes("layout?: 'standard' | 'two-card'")
  && !registry.includes('layoutWhen'));

check('驱动配置不再直接使用旧式 Row、SettingRow、滑杆或勾选框',
  !registry.includes('<Row label=')
  && !registry.includes('<SettingRow')
  && !registry.includes('type="range"')
  && !registry.includes('type="checkbox"'));

check('数量、单值、选项和计算说明都有统一原语',
  primitives.includes('export function CountField')
  && primitives.includes('export function OneCardSettingRow')
  && primitives.includes('export function TwoCardSettingRow')
  && primitives.includes('export function Seg')
  && primitives.includes('export const RangeField')
  && primitives.includes('allowedMin?: number')
  && primitives.includes("'--oni-range-allowed-start'")
  && primitives.includes('export function CalculationDisclosure')
  && primitives.includes('export function MetricRows')
  && stylesheet.includes('.oni-range-field__allowed')
  && stylesheet.includes('.oni-range-field__input::-webkit-slider-runnable-track'));

check('非接口详情面板不再绕过统一输入函数',
  !registry.includes('<select')
  && !registry.includes('<input')
  && !material.includes('<select')
  && !material.includes('<input')
  && foldPanel.includes('<TextField')
  && !foldPanel.includes('<input')
  && recipePicker.includes('<TextField')
  && !recipePicker.includes('<input'));

check('主要驱动家族统一展示当前输入输出总览，热学工具按节点语义保持精简',
  ['algaeHabitat', 'iceMachine', 'steamTurbine', 'researchReactor', 'geothermalHeatPump', 'powerControlStation',
    'farmStation', 'liquidTepidizer', 'heatTransfer', 'duplicantFacility',
    'geyser', 'radboltGenerator', 'manualGenerator', 'duplicant', 'bionic', 'plant', 'sapTree', 'critter']
    .every((kind) => {
      const start = registry.indexOf(`  ${kind}: {`);
      const next = registry.indexOf('\n  // ──', start + 1);
      const spec = registry.slice(start, next < 0 ? undefined : next);
      return start >= 0 && spec.includes('showRecipeOverview: true');
    })
  && ['temperatureChange', 'transition'].every((kind) => {
    const start = registry.indexOf(`  ${kind}: {`);
    const next = registry.indexOf('\n  // ──', start + 1);
    const spec = registry.slice(start, next < 0 ? undefined : next);
    return start >= 0 && !spec.includes('showRecipeOverview: true');
  })
  && panel.includes('data-driver-recipe-overview')
  && panel.includes('maxPortsPerRow={3} minPortRows={2}'));

check('全部有数量的核心实体使用一张方形卡宽数值',
  ['algaeHabitat', 'iceMachine', 'steamTurbine', 'researchReactor', 'powerControlStation', 'farmStation',
    'liquidTepidizer', 'heatTransfer', 'duplicantFacility', 'geyser', 'radboltGenerator', 'manualGenerator',
    'duplicant', 'bionic', 'plant', 'critter']
    .every((kind) => {
      const start = registry.indexOf(`  ${kind}: {`);
      const next = registry.indexOf('\n  // ──', start + 1);
      return registry.slice(start, next < 0 ? undefined : next).includes('countOneCardWidth: true');
    })
  && panel.includes('<CountField value={processData.count} pinned={!!processData.pinned} unit={unitWord} oneCardWidth'));

check('复制人与仿生人共用附加模块、方形卡和胶囊开关',
  registry.includes('<DuplicantAddonModules')
  && registry.includes('<BionicAddonModules')
  && !registry.includes('function MinionServicesPanel')
  && addon.includes('grid grid-cols-3 gap-2')
  && addon.includes('aspect-square')
  && addon.includes('role="switch" aria-checked={module.configured}')
  && stylesheet.includes('.oni-plan-tile:focus-visible')
  && stylesheet.includes('outline: 2px solid rgba(128, 61, 95, 0.42)'));

check('植物、动物和人物的大目录统一使用可添加、移除、排序的方形卡',
  registry.includes('<SquareCardPicker')
  && squarePicker.includes("mode: 'single' | 'multi' | 'ordered-multi'")
  && squarePicker.includes("const draggable = mode === 'ordered-multi' && selected.length > 1")
  && squarePicker.includes('grid grid-cols-3 gap-2')
  && registry.includes('data-duplicant-foods')
  && registry.includes('<CritterFoodCardSection'));

check('计算说明统一为结果优先折叠，不再保留手写绿色说明块',
  (registry.match(/<CalculationDisclosure/g)?.length ?? 0) >= 10
  && !registry.includes('bg-emerald-700/[0.06]')
  && !registry.includes('bg-emerald-50/70'));

check('面板报错与普通提示使用轻量左侧语义线，不再使用高饱和度整框',
  primitives.includes("tone: 'error' | 'warn' | 'info' | 'ok'")
  && primitives.includes("role={tone === 'error' ? 'alert' : undefined}")
  && primitives.includes('border-0 border-l-[3px]')
  && primitives.includes('bg-danger-surface')
  && !primitives.includes("'border-amber-400/60 bg-amber-50/80 text-amber-900'"));

check('材料节点也使用相同方卡、行宽与折叠说明',
  material.includes('data-material-settlement')
  && material.includes('data-material-primary-element')
  && material.includes('data-material-temperature')
  && material.includes("<OneCardSettingRow label={t(sel === 'in' ? 'material.fixedInputAmount' : 'material.fixedOutputAmount')}")
  && material.includes("<TwoCardSettingRow label={t('material.lineColor', { line: lineNoun })}")
  && material.includes('<CalculationDisclosure summary={summary}')
  && material.includes('<SquareCardGrid>')
  && material.includes('<SquareOptionCard')
  && material.includes('<SelectSettingRow label="主要材料"')
  && material.includes('<DraftNumberUnitField')
  && !material.includes('oni-plan-tile ${active ? \'on\' : \'\'} relative flex aspect-square')
  && !material.includes('border-t border-black/10 pt-2.5'));

check('固定输入输出把单位收进方框，并在避让单位后的区域内居中数字',
  primitives.includes('export function DraftNumberUnitField')
  && primitives.includes('oni-unit-field__input')
  && primitives.includes('oni-unit-field__unit')
  && material.includes('<DraftNumberUnitField key={pin ? port!.value : sel} min={0} unit={unit}')
  && stylesheet.includes('grid-template-columns: minmax(0, 1fr) auto')
  && stylesheet.includes('.oni-unit-field > .oni-unit-field__input'));

check('全部详情面板下拉框复用饥饿难度同款一卡宽 SelectSettingRow',
  primitives.includes('export function SelectSettingRow')
  && primitives.includes('<OneCardSettingRow label={label} labelClassName={labelClassName}>')
  && primitives.includes('className={`w-full ${className}`.trim()}')
  && registry.includes('<SelectSettingRow label={label} value={value}')
  && registry.includes('<SelectSettingRow label="变异"')
  && registry.includes('<SelectSettingRow label="精炼金属"')
  && registry.includes('<SelectSettingRow label="冷却剂"')
  && registry.includes('<SelectSettingRow label="耐久度难度"')
  && !registry.includes('<SelectField')
  && !material.includes('<SelectField'));

check('冰息萝卜的高基数气体选择使用统一可搜索方卡目录',
  registry.includes('title="环境气体"')
  && registry.includes('mode="single"')
  && registry.includes('searchPlaceholder="搜索气体…"')
  && registry.includes('WHEEZEWORT_ENVIRONMENT_OPTIONS.map'));

check('温度调节器的高基数工作气体选择使用统一可搜索方卡目录',
  registry.includes('title="工作气体"')
  && registry.includes('THERMO_REGULATOR_GASES.map')
  && registry.includes('selectedIds={[cfg.coolantId]}')
  && registry.includes('mode="single"')
  && registry.includes('searchPlaceholder="搜索气体…"'));

check('所有专用面板移除满载与上限切换',
  registry.includes("geothermalHeatPump: {")
  && !registry.includes('RunCapMode') && !registry.includes('SapTreeMode'));

check('相变卡以物质为主图标，并把温度状态放在整张卡片的左右上角',
  material.includes("position: 'top-left' | 'top-right'")
  && material.includes('pointer-events-none absolute top-2 h-6 w-6')
  && material.includes("tileBadgeIcon.position === 'top-left' ? 'left-2' : 'right-2'")
  && material.includes("main: iconUrl(firstInput), badge: entityIcon, position: 'top-right'")
  && material.includes("main: iconUrl(firstOutput), badge: entityIcon, position: 'top-left'"));

check('次要字段折叠区采用自然分区和矢量箭头',
  panel.includes('<section className="py-0.5">')
  && panel.includes('aria-expanded={open}')
  && panel.includes('<svg viewBox="0 0 16 16"')
  && !panel.includes('<section className="border-t border-black/10 pt-2.5">'));

if (failures) process.exit(1);
console.log('\n全节点设计语言覆盖回归全部通过 ✅');
