import type { UnitDefinition } from './model';
import {
  compareRational,
  divideRational,
  multiplyRational,
  rationalFromNumber,
  type SourceRational,
} from './rational';
import {
  UnitRegistry,
  convertQuantity,
  createDefaultUnitRegistry,
  divideUnits,
  multiplyUnits,
  quantity,
  sameDimension,
} from './units';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const isRational = (value: SourceRational | null | undefined, numerator: string, denominator = '1') => (
  value?.numerator === numerator && value.denominator === denominator
);

const units = createDefaultUnitRegistry();
const declared = new Map([
  ['percent', { scale: 0.01, numerator: '1', denominator: '100' }],
  ['second', { scale: 1 / 600, numerator: '1', denominator: '600' }],
  ['g', { scale: 0.001, numerator: '1', denominator: '1000' }],
  ['g/second/process', { scale: 0.6, numerator: '3', denominator: '5' }],
  ['hex/second/process', { scale: 600, numerator: '600', denominator: '1' }],
]);
check('默认单位携带声明的精确比例，原有数值scale保持逐位一致', units.all().every((unit) => {
  const expected = declared.get(unit.id) ?? { scale: 1, numerator: '1', denominator: '1' };
  return Object.is(unit.scale, expected.scale)
    && isRational(unit.exactScale, expected.numerator, expected.denominator);
}));
check('精确比例和单位定义都不可变，避免来源元数据被调用者改写',
  units.all().every((unit) => Object.isFrozen(unit) && Object.isFrozen(unit.exactScale)));

const gramsPerSecond = divideUnits(units.get('g'), units.get('second'));
const gramsPerSecondPerProcess = divideUnits(gramsPerSecond, units.get('process-instance'));
check('克除以秒再除过程，精确比例与声明的g/s过程单位同为3/5',
  isRational(gramsPerSecondPerProcess.exactScale, '3', '5')
    && sameDimension(gramsPerSecondPerProcess.dimension, units.get('g/second/process').dimension)
    && Object.is(gramsPerSecondPerProcess.scale, 0.001 / (1 / 600)));
const gramSeconds = multiplyUnits(units.get('g'), units.get('second'));
check('复合单位乘法传播1/600000，不从浮点乘积重新猜比例',
  isRational(gramSeconds.exactScale, '1', '600000')
    && Object.is(gramSeconds.scale, 0.001 * (1 / 600)));
check('复合单位约去同一秒单位后恢复精确1/1000',
  isRational(divideUnits(gramSeconds, units.get('second')).exactScale, '1', '1000'));
check('倒数单位从声明的秒定义得到每周期600次',
  isRational(divideUnits(units.get('scalar'), units.get('second')).exactScale, '600'));
check('原有scalar单位捷径仍返回同一个单位对象',
  multiplyUnits(units.get('scalar'), units.get('g')) === units.get('g')
    && multiplyUnits(units.get('g'), units.get('scalar')) === units.get('g')
    && divideUnits(units.get('g'), units.get('scalar')) === units.get('g'));

const customUnits = new UnitRegistry();
const unknownScale = customUnits.register({ id: 'custom-mass', symbol: 'u', dimension: { mass: 1 }, scale: 0.1 });
check('没有源比例的自定义单位不擅自获得十进制1/10声明',
  unknownScale.exactScale === undefined && Object.is(unknownScale.scale, 0.1));
const unknownProduct = multiplyUnits(unknownScale, units.get('kg'));
check('未知单位参与运算时保留原IEEE数值的精确比值',
  isRational(unknownProduct.exactScale, '3602879701896397', '36028797018963968')
    && Object.is(unknownProduct.scale, 0.1));
const unknownSquared = multiplyUnits(unknownScale, unknownScale);
const roundedSquared = rationalFromNumber(unknownSquared.scale);
check('未知比例相乘保留两个输入的完整乘积，不采用已舍入的输出double',
  isRational(unknownSquared.exactScale,
    String(3602879701896397n ** 2n), String(36028797018963968n ** 2n))
    && !!roundedSquared
    && compareRational(unknownSquared.exactScale!, roundedSquared) !== 0
    && Object.is(unknownSquared.scale, 0.1 * 0.1));
check('未知单位除以声明的克单位，仍保留原double差异而非变成整数100',
  isRational(divideUnits(unknownScale, units.get('g')).exactScale,
    '450359962737049625', '4503599627370496'));

// The scale is finite throughout. Only the exact numerator/denominator grows
// beyond the arithmetic budget; treating the rounded scale=1 as a fresh fact
// after that failure would invent a proof and lose the declared ratio.
const denominator = 1n << 1000n;
const preciseRatio = customUnits.register({
  id: 'precise-ratio', symbol: 'r', dimension: {}, scale: 1,
  exactScale: { numerator: String(denominator + 1n), denominator: String(denominator) },
});
const squaredRatio = multiplyUnits(preciseRatio, preciseRatio);
const fourthRatio = multiplyUnits(squaredRatio, squaredRatio);
const overBudget = multiplyUnits(fourthRatio, preciseRatio);
check('数值仍为1但精确乘积超过预算时，显式记录失败而不是未声明',
  !!fourthRatio.exactScale && overBudget.exactScale === null && overBudget.scale === 1);
const reciprocalRatio: UnitDefinition = {
  id: 'reciprocal-ratio', symbol: '1/r', dimension: {}, scale: 1,
  exactScale: { numerator: String(denominator), denominator: String(denominator + 1n) },
};
check('除法产生的精确分数超过预算时，同样记录null',
  divideUnits(fourthRatio, reciprocalRatio).exactScale === null);
check('预算失败在后续双向乘除和同值相除中传播，不能从1或1000重建证明',
  multiplyUnits(overBudget, units.get('g')).exactScale === null
    && multiplyUnits(units.get('g'), overBudget).exactScale === null
    && divideUnits(overBudget, units.get('g')).exactScale === null
    && divideUnits(units.get('g'), overBudget).exactScale === null
    && divideUnits(overBudget, overBudget).exactScale === null
    && multiplyUnits(overBudget, units.get('g')).scale === 0.001
    && divideUnits(overBudget, units.get('g')).scale === 1000);
const failedScalar: UnitDefinition = { ...units.get('scalar'), exactScale: null };
check('scalar捷径也不得丢弃任意一侧的失败标记',
  multiplyUnits(units.get('scalar'), overBudget).exactScale === null
    && multiplyUnits(overBudget, units.get('scalar')).exactScale === null
    && divideUnits(overBudget, units.get('scalar')).exactScale === null
    && multiplyUnits(failedScalar, units.get('g')).exactScale === null
    && multiplyUnits(units.get('g'), failedScalar).exactScale === null
    && divideUnits(units.get('g'), failedScalar).exactScale === null);
const restored = customUnits.register({
  ...(JSON.parse(JSON.stringify(overBudget)) as UnitDefinition),
  id: 'restored-failed-ratio',
});
check('失败状态经过JSON保存和重新注册仍保留，不能退回未知单位的IEEE兜底',
  restored.exactScale === null && multiplyUnits(restored, units.get('kg')).exactScale === null);

// 只重放源值和已声明的单位比例。数量本身没有经过有理数重构。
const sourceRate = (value: number, from: UnitDefinition, to: UnitDefinition): SourceRational | undefined => {
  const source = rationalFromNumber(value);
  const ratio = from.exactScale && to.exactScale && divideRational(from.exactScale, to.exactScale);
  return source && ratio ? multiplyRational(source, ratio) : undefined;
};
const perCycle = units.get('kg/cycle/process');
const perSecond = units.get('g/second/process');
const dew = sourceRate(0.5, perCycle, perSecond);
const milk = sourceRate(5, perCycle, perSecond);
const pressInput = sourceRate(90, perCycle, perSecond);
const pressOutput = sourceRate(900, perCycle, perSecond);
check('半千克和五千克每周期的来源精确转换为5/6与25/3克每秒',
  isRational(dew, '5', '6') && isRational(milk, '25', '3'));
check('压榨来源90/900千克每周期精确转换为150/1500克每秒',
  isRational(pressInput, '150') && isRational(pressOutput, '1500'));
const pressScale = dew && pressInput && divideRational(dew, pressInput);
const deliveredMilk = pressScale && pressOutput && multiplyRational(pressScale, pressOutput);
check('单位旁路能证明一株露珠经压榨恰好满足牛奶需求，没有虚构外补',
  !!deliveredMilk && !!milk && compareRational(deliveredMilk, milk) === 0,
  { dew, milk, pressInput, pressOutput, deliveredMilk });
check('单位旁路不改变原有quantity及convertQuantity的数值结果',
  quantity(0.1, units.get('kg')).value === 0.1
    && convertQuantity(quantity(0.5, perCycle), perSecond).value === 0.8333333333333334
    && convertQuantity(quantity(5, perCycle), perSecond).value === 8.333333333333334);
check('直接传入已舍入的5/6近似值，仍按原double而不是猜回5/6',
  isRational(rationalFromNumber(0.8333333333333334), '7505999378950827', '9007199254740992'));

if (failures > 0) throw new Error(`${failures} exact unit scale checks failed`);
console.log('\n单位来源精确比例回归全部通过 ✅');
