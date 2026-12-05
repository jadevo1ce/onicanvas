import { isDeepStrictEqual } from 'node:util';
import { flowToGsWithSource } from '../../data/flowSource';
import {
  addRational, compareRational, divideRational, negateRational,
  rationalFromIntegers, rationalFromNumber, type SourceRational,
} from '../../explain/core/rational';
import { lpMin } from '../../solver/lp';
import { compileSourceBoundary, type SourceBoundaryEncoding } from './sourceBoundary';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const r = (n: bigint, d = 1n) => rationalFromIntegers(n, d)!;
const reconstruct = (encoding: SourceBoundaryEncoding | undefined): SourceRational | undefined => {
  if (!encoding) return undefined;
  if (encoding.kind === 'direct') return divideRational(rationalFromNumber(encoding.rhs)!, rationalFromNumber(encoding.row[0])!);
  const sum = encoding.parts.reduce((total, part) => addRational(total, rationalFromNumber(part)!)!, r(0n));
  return divideRational(sum, r(BigInt(encoding.sign * encoding.factor)));
};
const matches = (encoding: SourceBoundaryEncoding | undefined, source: SourceRational) => {
  const value = reconstruct(encoding);
  return value != null && compareRational(value, source) === 0;
};

const records = [0.1, 123.45, 100, 100 + 2 ** -46].map((amount) => {
  const input = flowToGsWithSource('Diamond', amount);
  const source = input.exactValue!;
  const encoding = compileSourceBoundary(input.value, source);
  check(`原始${amount}kg/周期完整保留为等价边界，而非猜近邻小数`, matches(encoding, source), encoding);
  return { ...input, encoding };
});
check('0.1与123.45使用有界辅助量，不因原IEEE小数分母大而失败',
  records.slice(0, 2).every(({ encoding }) => encoding?.kind === 'factored'
    && encoding.parts.length <= 4 && encoding.parts.every((part) => part > 0 && Number.isFinite(part))));
check('同一raw值的100与100+1ULP保留不同的精确约束',
  records[2].value === records[3].value
    && compareRational(reconstruct(records[2].encoding)!, reconstruct(records[3].encoding)!) !== 0);
const negativeSource = negateRational(records[1].exactValue!)!;
const negative = compileSourceBoundary(-records[1].value, negativeSource);
check('负输出界仅反转符号，辅助固定量仍全部非负',
  negative?.kind === 'factored' && negative.sign === -1
    && negative.parts.every((part) => part > 0) && matches(negative, negativeSource), negative);

for (const value of [0.1, 1e100, Number.MIN_VALUE, 0]) {
  const exact = rationalFromNumber(value)!;
  const encoded = compileSourceBoundary(value, exact);
  check(`已与原double完全一致的${value}允许直接行，不受清分母幅度限制`,
    encoded?.kind === 'direct' && matches(encoded, exact), encoded);
}

const minimum = r(1n, 3n << 1100n);
check('无法表示的正极小量不得下溢成零辅助事实', compileSourceBoundary(0, minimum) == null);
const tooMany = r((1n << 220n) - 1n, 3n << 220n);
check('超过四个53位有效段时保守停止，不截掉低位', compileSourceBoundary(1 / 3, tooMany) == null);
const largeOdd = r(1n, 10_001n);
check('奇数倍率超10000且不能整数化时保持未知',
  compileSourceBoundary(1 / 10_001, largeOdd) == null);
check('过期来源和损坏元数据不会借分解绕过验证',
  compileSourceBoundary(10, r(1n, 3n)) == null
    && compileSourceBoundary(1, { numerator: '1', denominator: '0' }) == null
    && compileSourceBoundary(Infinity, r(1n)) == null);

const sparse = r((1n << 1500n) + (1n << 499n) + 1n, 3n << 1000n);
const sparseEncoding = compileSourceBoundary(2 ** 500 / 3, sparse);
check('有空白位段的大分子不经Number整体舍入，有限三个dyadic段仍可精确表示',
  sparseEncoding?.kind === 'factored' && sparseEncoding.parts.length === 3 && matches(sparseEncoding, sparse), sparseEncoding);
const overflowing = r((1n << 1070n) + 1n, 9999n);
check('辅助量本身溢出时不返回伪有限分解', compileSourceBoundary(1e308, overflowing) == null);

const encoded = records[0].encoding;
if (encoded?.kind !== 'factored') throw new Error('Expected factored ordinary decimal');
const n = encoded.parts.length + 2;
const pin = new Array<number>(n).fill(0);
pin[0] = encoded.factor; pin[1] = encoded.factor;
encoded.parts.forEach((_, index) => { pin[index + 2] = -encoded.sign; });
const A = [pin, ...encoded.parts.map((_, index) => Array.from({ length: n }, (_, column) => column === index + 2 ? 1 : 0))];
const b = [0, ...encoded.parts];
const solved = lpMin(A, b, [-1, ...new Array<number>(n - 1).fill(0)], { certifyOptimalFace: true });
check('真实LP的固定辅助变量系统完整认证普通小数上限',
  solved.status === 'optimal' && solved.optimalFaceCertificateComplete === true
    && Math.abs(solved.x![0] - records[0].value) < 1e-15, solved);
const before = structuredClone(records[0].source);
compileSourceBoundary(records[0].value, records[0].exactValue!);
check('编译不会改动原输入数值或来源对象',
  records[0].value === flowToGsWithSource('Diamond', 0.1).value && isDeepStrictEqual(records[0].source, before));

if (failures > 0) process.exit(1);
console.log('\n精确边界分解检查全部通过 ✅');
