// 地热热泵新版面板静态回归：node --import tsx src/components/detail/geothermalUi.check.ts
import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const registry = expandStaticTranslations(
  readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8'),
  'drivers',
  ['driverText'],
);
const picker = readFileSync(new URL('./SquareCardPicker.tsx', import.meta.url), 'utf8');
const start = registry.indexOf('function GeothermalInputEditor');
const end = registry.indexOf('const tuneNumber', start);
const panel = registry.slice(start, end);
const specStart = registry.indexOf('  geothermalHeatPump: {');
const specEnd = registry.indexOf('  powerControlStation: {', specStart);
const spec = registry.slice(specStart, specEnd);

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('地热热泵在顶部显示当前输入输出总览', spec.includes('showRecipeOverview: true'));
check('排气口和入口模式统一为两卡宽选择',
  ['排气口', '入口模式'].every((label) => {
    const field = spec.indexOf(`label: '${label}'`);
    return field >= 0 && spec.slice(field, field + 100).includes("layout: 'two-card'");
  }));
check('入口液体使用共享三列方形卡片选择器',
  panel.includes('<SquareCardPicker')
  && panel.includes('title="入口液体"')
  && panel.includes("mode={config.inputMode === 'mixture' ? 'multi' : 'single'}")
  && panel.includes("maxSelected={config.inputMode === 'mixture' ? 3 : 1}"));
check('方形卡片选择器支持普通多选上限和活动配置卡',
  picker.includes("mode: 'single' | 'multi' | 'ordered-multi'")
  && picker.includes('maxSelected?: number')
  && picker.includes('activeId?: string')
  && picker.includes('onActivate?: (id: string) => void')
  && picker.includes('selected={isActive}')
  && picker.includes('onActivate={onActivate ? () => onActivate(id) : undefined}'));
check('点击液体卡后只显示该液体的一卡宽配置',
  panel.includes('data-geothermal-input-settings={selectedInput.materialId}')
  && panel.includes("<OneCardSettingRow label={driverText('dynamic.d070', { value0: gameName(selectedInput.materialId) })}")
  && panel.includes("<OneCardSettingRow label={driverText('dynamic.d071', { value0: gameName(selectedInput.materialId) })}"));
check('混合占比保持总和100%且说明默认折叠',
  panel.includes('input.share / otherTotal * (1 - targetShare)')
  && panel.includes('<CalculationDisclosure summary="混合温度按质量与比热容加权">'));
check('地热结果只显示核心结论并复用指标列表',
  panel.includes("<CalculationDisclosure summary={driverText('dynamic.d072'")
  && (panel.match(/<MetricRows/g)?.length ?? 0) === 2
  && !panel.includes('bg-black/[0.025]')
  && !panel.includes('border-t border-black/10'));

if (failures) process.exit(1);
console.log('\n地热热泵新版 UI 全部通过 ✅');
