import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  add,
  asUnit,
  assertCalculationTrace,
  calculationDocumentToMarkdown,
  fact,
  formatVisualExpression,
  input,
  nearest,
  projectCalculationDocument,
  quantity,
  round,
  unknownValue,
  validateCalculationTrace,
} from './index';
import { createCritterMeatExample } from '../examples/critterMeat';

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}
const near = (actual: number, expected: number, epsilon = 1e-9) => Math.abs(actual - expected) <= epsilon;

const adult = createCritterMeatExample({ replenishment: 'adult' });
check('完整链路包含四个动态步骤', adult.document.steps.length === 4, adult.document.steps.map((step) => step.title));
check('刚成年补充的有效占栏周期为 195', adult.document.steps[0]?.exactResult.kind === 'quantity'
  && adult.document.steps[0].exactResult.value === 195);
check('肉质量由换代频率动态得到', adult.document.steps[2]?.exactResult.kind === 'quantity'
  && near(adult.document.steps[2].exactResult.value, 14 / 195));
check('肉热量保留精确结果', adult.trace.result.kind === 'quantity'
  && near(adult.trace.result.value, 14 / 195 * 1600));
check('肉热量展示值按规则得到 115', adult.trace.displayResult.kind === 'quantity'
  && adult.trace.displayResult.value === 115);
check('玩家文档只使用语义名称', adult.markdown.includes('肉产出量 = 肉的质量产出 × 肉热量密度'));
check('玩家文档记录实际条件', adult.markdown.includes('补充方式为成年：是'));
check('玩家文档记录公式和数据来源', adult.markdown.includes('公式来源：稳定种群模型')
  && adult.markdown.includes('| 完整寿命 | 200 周期 | 游戏数据 |'));
check('玩家文档不泄露内部指标 ID', !adult.markdown.includes('critter.') && !adult.markdown.includes('formula.'));
check('完整链路可无误回放', validateCalculationTrace(adult.trace, adult.engine).length === 0);
assertCalculationTrace(adult.trace, adult.engine);

const hatchling = createCritterMeatExample({ replenishment: 'hatchling' });
check('补幼崽时条件分支改用完整 200 周期', hatchling.document.steps[0]?.exactResult.kind === 'quantity'
  && hatchling.document.steps[0].exactResult.value === 200);
check('补幼崽时动态得到 112 kcal', hatchling.trace.displayResult.kind === 'quantity'
  && hatchling.trace.displayResult.value === 112);
check('未采用的幼体扣除不会伪装成输入事实', !hatchling.document.facts.some((item) => item.label === '幼体成长阶段'));

const semantics = new SemanticRegistry();
semantics.registerSource({ id: 'game', label: '游戏数据', kind: 'game-data' });
semantics.registerMetric({ id: 'left', label: '质量', unitId: 'kg', kind: 'fact' });
semantics.registerMetric({ id: 'right', label: '时间', unitId: 'cycle', kind: 'fact' });
semantics.registerMetric({ id: 'bad', label: '错误加法', unitId: 'kg', kind: 'derived' });
const formulas = new FormulaRegistry(semantics);
const engine = new ExplainEngine(semantics, formulas);
let mismatchCaught = false;
try {
  formulas.register({ id: 'bad.add', metricId: 'bad', expression: add(input('left'), input('right')) });
} catch {
  mismatchCaught = true;
}
check('单位不一致的公式在注册阶段失败', mismatchCaught);

semantics.registerMetric({ id: 'grams', label: '克数', unitId: 'g', kind: 'fact' });
semantics.registerMetric({ id: 'rounded-kg', label: '千克数', unitId: 'kg', kind: 'result' });
formulas.register({
  id: 'grams.to-rounded-kg',
  metricId: 'rounded-kg',
  expression: round(asUnit(input('grams'), 'kg'), nearest(2, '保留两位小数')),
});
const converted = engine.evaluateFormula('grams.to-rounded-kg', {
  values: { grams: fact('grams', quantity(1234, semantics.units.get('g')), 'game') },
});
check('中间单位换算发生在舍入之前', converted.result.kind === 'quantity' && converted.result.value === 1.23);

semantics.registerMetric({ id: 'floating-half', label: '浮点边界', unitId: 'kg', kind: 'fact' });
semantics.registerMetric({ id: 'floating-half-rounded', label: '浮点边界舍入', unitId: 'kg', kind: 'result' });
formulas.register({
  id: 'floating-half.round',
  metricId: 'floating-half-rounded',
  expression: round(input('floating-half'), nearest(2, '保留两位小数')),
});
const floatingHalf = engine.evaluateFormula('floating-half.round', {
  values: { 'floating-half': fact('floating-half', quantity(16.124999999999996, semantics.units.get('kg')), 'game') },
});
check('二进制浮点误差不会把 16.125 显示成 16.12',
  floatingHalf.displayResult.kind === 'quantity' && floatingHalf.displayResult.value === 16.13);

const unknownSemantics = new SemanticRegistry();
unknownSemantics.registerSource({ id: 'setting', label: '当前设置', kind: 'player-setting' });
unknownSemantics.registerMetric({ id: 'a', label: '已知量', unitId: 'kg', kind: 'fact' });
unknownSemantics.registerMetric({ id: 'b', label: '缺失量', unitId: 'kg', kind: 'fact' });
unknownSemantics.registerMetric({ id: 'sum', label: '合计', unitId: 'kg', kind: 'result' });
const unknownFormulas = new FormulaRegistry(unknownSemantics);
const unknownEngine = new ExplainEngine(unknownSemantics, unknownFormulas);
unknownFormulas.register({ id: 'sum.formula', metricId: 'sum', expression: add(input('a'), input('b')) });
const unknownTrace = unknownEngine.evaluateFormula('sum.formula', {
  values: {
    a: fact('a', quantity(2, unknownSemantics.units.get('kg')), 'setting'),
    b: fact('b', unknownValue('kg', '尚未选择输入'), 'setting'),
  },
  coverage: { level: 'partial', mode: 'adapter', missingMetricIds: ['b'] },
});
const unknownDocument = projectCalculationDocument(unknownTrace, unknownEngine);
check('未知输入不会被替换为零', unknownTrace.result.kind === 'unknown' && unknownTrace.result.reason === '尚未选择输入');
check('适配器覆盖状态保留为部分覆盖', unknownDocument.coverage.level === 'partial' && unknownDocument.coverage.mode === 'adapter');
check('未知值可输出为客观状态', calculationDocumentToMarkdown(unknownDocument).includes('待求（尚未选择输入）'));

const symbolic = adult.document.steps.at(-1)?.symbolic;
check('结构化视觉表达式可投影为文本', !!symbolic && formatVisualExpression(symbolic) === '肉的质量产出 × 肉热量密度');

const tampered = { ...adult.trace, displayResult: quantity(999, adult.engine.semantics.units.get('kcal/cycle/critter')) };
check('回放检查可发现展示结果漂移', validateCalculationTrace(tampered, adult.engine).some((issue) => issue.code === 'display-mismatch'));

if (failures > 0) process.exit(1);
console.log('\n可解释计算框架核心检查全部通过 ✅');
