// 固定边界的原始显示输入来源；不从旧 g/s 值猜分数。
import type { FlowUnit } from '../types';
import { compareRational, type SourceRational } from '../explain/core/rational';
import { flowToGs, flowUnitOf } from './database';
import { flowSourceRational, flowToGsWithSource } from './flowSource';
import { testMaterialIdForNode } from './testNodes';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const equal = (actual: SourceRational | undefined, numerator: string, denominator = '1') => (
  actual?.numerator === numerator && actual.denominator === denominator
);

const cases: [string, number, FlowUnit, string, string][] = [
  ['Diamond', 100, 'kg', '500', '3'],
  ['Water', 3, 'kg', '5', '1'],
  ['TableSalt', 600, 'g', '1', '1'],
  ['Caviar', 60, 'g', '1', '10'],
  ['Urchin', 1, 'count', '500', '3'],
  ['HatchEgg', 1, 'count', '10', '3'],
  ['PuftEgg', 1, 'count', '5', '6'],
  ['LivePacu', 1, 'count', '1000', '3'],
  ['KelpPlantSeed', 3, 'count', '5', '1'],
  ['Electrobank', 6, 'count', '200', '1'],
  ['Butterfly', 6, 'count', '10', '1'],
  [testMaterialIdForNode('source'), 3, 'count', '5', '1'],
  ['UrchinMeat', 7200, 'kcal', '5', '3'],
  ['Food', 600, 'kcal', '1000', '1'],
  ['Power', 6, 'power', '10', '1'],
  ['Heat', 6, 'heat', '10', '1'],
  ['UrchinPlant', 100, 'growth', '80', '3'],
];
for (const [id, display, unit, numerator, denominator] of cases) {
  const converted = flowToGsWithSource(id, display);
  check(`${id}按${unit}来源公式精确换算，旧数值运算保持不变`,
    flowUnitOf(id) === unit && converted.value === flowToGs(id, display)
      && converted.source.displayValue === display
      && equal(converted.exactValue, numerator, denominator), converted);
}

const diamond = flowToGsWithSource('Diamond', 100);
const reloaded = JSON.parse(JSON.stringify({ mode: 'pin', value: diamond.value, source: diamond.source }));
check('JSON往返仅保存显示值和单位事实，重新计算精确值而不保存分数',
  equal(flowSourceRational('Diamond', reloaded.value, reloaded.source), '500', '3')
    && Object.keys(reloaded.source).sort().join(',') === 'displayValue,materialId,schemaVersion,unit'
    && reloaded.source.displayValue === 100, reloaded);

const incoming = flowToGsWithSource('Diamond', -100);
check('输入方向保留带符号原始事实和精确负流量',
  incoming.value === -diamond.value && incoming.source.displayValue === -100
    && equal(flowSourceRational('Diamond', incoming.value, incoming.source), '-500', '3'), incoming);

check('旧pin缺失来源绝不根据已舍入g/s倒猜显示值',
  flowSourceRational('Diamond', diamond.value, undefined) == null
    && flowSourceRational('Diamond', diamond.value, null) == null);
check('改变物质、单位、版本或存储值后拒绝过期来源',
  flowSourceRational('Water', diamond.value, diamond.source) == null
    && flowSourceRational('Diamond', diamond.value, { ...diamond.source, unit: 'g' }) == null
    && flowSourceRational('Diamond', diamond.value, { ...diamond.source, schemaVersion: 2 }) == null
    && flowSourceRational('Diamond', diamond.value + 2 ** -45, diamond.source) == null
    && flowSourceRational('Diamond', -diamond.value, diamond.source) == null
    && flowSourceRational('Diamond', diamond.value, { ...diamond.source, displayValue: 101 }) == null);
check('非有限数和非数值显示输入不能成为来源证明',
  flowSourceRational('Diamond', diamond.value, { ...diamond.source, displayValue: '100' }) == null
    && flowSourceRational('Diamond', Infinity, { ...diamond.source, displayValue: Infinity }) == null
    && flowToGsWithSource('Diamond', NaN).exactValue == null);
check('导入任意分数字段不能覆盖原始事实重放结果',
  flowSourceRational('Diamond', diamond.value, { numerator: '500', denominator: '3' }) == null
    && equal(flowSourceRational('Diamond', diamond.value, {
      ...diamond.source, numerator: '0', denominator: '1', exactValue: { numerator: '0', denominator: '1' },
    }), '500', '3'));

// 100+1ULP与100在旧换算中恰好落到同一个double；原始输入仍是两个不同硬事实。
const nextDisplay = 100 + 2 ** -46;
const adjacent = flowToGsWithSource('Diamond', nextDisplay);
check('真实输入相差1ULP即保留精确差异，即使旧g/s存储值完全相同',
  adjacent.value === diamond.value
    && adjacent.source.displayValue === nextDisplay
    && equal(adjacent.exactValue, '35184372088832005', '211106232532992')
    && adjacent.exactValue != null && diamond.exactValue != null
    && compareRational(adjacent.exactValue, diamond.exactValue) === 1,
  { diamond, adjacent });

if (failures > 0) throw new Error(`${failures} flow source checks failed`);
console.log('\n固定边界原始输入来源检查全部通过 ✅');
