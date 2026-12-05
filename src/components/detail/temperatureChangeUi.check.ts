// 温度编辑入口迁移静态回归：node --import tsx src/components/detail/temperatureChangeUi.check.ts
import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const registry = expandStaticTranslations(
  readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8'),
  'drivers',
  ['driverText'],
);
const material = readFileSync(new URL('../MaterialDetail.tsx', import.meta.url), 'utf8');
const materialNode = readFileSync(new URL('../nodes/MaterialNode.tsx', import.meta.url), 'utf8');
const globalStyles = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
const detailZh = readFileSync(new URL('../../i18n/locales/zh-CN/detail.json', import.meta.url), 'utf8');
const detailEn = readFileSync(new URL('../../i18n/locales/en/detail.json', import.meta.url), 'utf8');
let failures = 0;

const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const temperatureChangeSpec = registry.slice(
  registry.indexOf('  temperatureChange: {'),
  registry.indexOf('// ── 相变:', registry.indexOf('  temperatureChange: {')),
);
const transitionSpec = registry.slice(
  registry.indexOf('  transition: {'),
  registry.indexOf('// ── 人物设施', registry.indexOf('  transition: {')),
);
const temperatureChangeSummary = registry.slice(
  registry.indexOf('function TemperatureChangeSummary'),
  registry.indexOf('function TransitionSummary'),
);

check('温度变化过程不再拥有固定/反推和输入输出温度编辑入口',
  !registry.includes('function TemperatureChangeMode')
  && !registry.includes('function TemperatureChangeTemps')
  && !temperatureChangeSpec.includes('data-temperature-change-temperatures'));
check('相变过程不再拥有温度模式与温度输入入口',
  !registry.includes('function TransitionMode')
  && !registry.includes('function TransitionTemps')
  && !transitionSpec.includes('data-transition-temperatures'));
check('升温降温移除节点预览与物质切换，保留热量开关和只读摘要',
  !temperatureChangeSpec.includes('<TemperatureChangeMaterial ctx={ctx} />')
  && !temperatureChangeSpec.includes('showRecipeOverview: true')
  && temperatureChangeSpec.includes("label: '热量核算', layout: 'two-card'")
  && temperatureChangeSpec.includes('<TemperatureChangeSummary ctx={ctx} />'));
check('相变移除节点预览，保留是否考虑热量开关与只读摘要',
  !transitionSpec.includes('showRecipeOverview: true')
  && transitionSpec.includes("label: '热量核算', layout: 'two-card'")
  && transitionSpec.includes('<TransitionSummary ctx={ctx} />'));
check('物质详情成为唯一温度三态编辑入口',
  material.includes("type TemperatureEditorMode = 'pending' | 'fixed' | 'variable'")
  && material.includes("{ v: 'pending'")
  && material.includes("{ v: 'fixed'")
  && material.includes("{ v: 'variable'")
  && material.includes('data-temperature-variable-combobox')
  && material.includes('onVariableNameCommit={(name) => setTemperatureVariableName(nodeId, name)}')
  && material.includes('role="combobox"')
  && material.includes('role="listbox"')
  && material.includes('aria-activedescendant=')
  && !material.includes("temperatureEditor.createVariable")
  && !material.includes("temperatureEditor.createAndSelect")
  && !material.includes('assignTemperatureVariable'));
check('温度三态使用独立语义色，变量名称为附属标签并复用统一提示块',
  material.includes("activeClassName: 'bg-white text-purple-700 shadow-sm'")
  && material.includes("activeClassName: 'bg-white text-blue-600 shadow-sm'")
  && material.includes("activeClassName: 'bg-white text-temperature-variable shadow-sm'")
  && material.includes('labelClassName="text-[11px] font-bold text-ink-soft"')
  && material.includes('tone="variable"')
  && material.includes('<Callout tone="info">{t(\'material.temperatureEditor.variableHint\')}</Callout>')
  && !material.includes('temperatureEditor.pendingHint')
  && !material.includes('temperatureEditor.fixedHint'));
check('画布温度标签由 presentation tone 统一映射待求紫、确定蓝、变量青绿',
  materialNode.includes("pending: 'text-purple-700'")
  && materialNode.includes("fixed: 'text-blue-600'")
  && materialNode.includes("variable: 'text-temperature-variable'")
  && materialNode.includes('temperatureToneClass[temperaturePresentation.tone]')
  && globalStyles.includes('--color-temperature-variable: #0f766e'));
check('画布温度只显示值：移除来源后缀，未解变量只显示变量名',
  !materialNode.includes('tempSourceSuffix')
  && !materialNode.includes('transitionSuffix')
  && !materialNode.includes('changeSuffix')
  && !materialNode.includes('heatSuffix')
  && materialNode.includes("? temperaturePresentation.variableName ?? '?'")
  && materialNode.includes("t('material.temperature.pending')"));
check('变量示例使用普通数字 T1，且下拉箭头采用统一 SVG 轮廓',
  detailZh.includes('"variableNamePlaceholder": "输入或选择，如 x、T1"')
  && detailEn.includes('"variableNamePlaceholder": "Type or select, e.g. x, T1"')
  && !detailZh.includes('T₁')
  && !detailEn.includes('T₁')
  && material.includes('<svg viewBox="0 0 16 16"')
  && !material.includes('<span aria-hidden="true">⌄</span>')
  && material.includes('className="absolute left-0 right-0 top-full z-30 -mt-px'));
check('固定温度使用统一带单位输入框且未设置稳定区间 min/max',
  material.includes('<DraftNumberUnitField')
  && material.includes('unit="°C" step={0.1} tone="fixed"')
  && !material.includes('unit="°C" step={0.1} min='));
check('温度可见性由统一 presentation 门控',
  material.includes('materialTemperaturePresentation(')
  && material.includes('const temperatureRelevant = temperaturePresentation.visible'));
check('计算说明与画布共用物质温度和最终求解轨迹',
  temperatureChangeSummary.includes('temperatureChangeSummaryState(nodes, edges, ctx.nodeId, baseConfig, solveDirty)')
  && temperatureChangeSummary.includes('solveTrace.edges[summaryState.heatEdgeId]')
  && temperatureChangeSummary.includes('temperatureChangeSolvedTotals(')
  && temperatureChangeSummary.includes('temperatureChangeSummaryPhase({')
  && !temperatureChangeSummary.includes('hasCompleteTemperatureChange(ctx.cfg)')
  && !temperatureChangeSummary.includes('temperatureChangeNodePorts(ctx.cfg'));

if (failures) process.exit(1);
console.log('\n物质温度编辑入口迁移全部通过 ✅');
