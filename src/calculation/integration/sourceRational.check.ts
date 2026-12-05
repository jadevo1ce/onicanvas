import { isDeepStrictEqual } from 'node:util';
import {
  addRational, compareRational, divideRational, multiplyRational,
  rationalFromNumber, rationalFromIntegers, type SourceRational,
} from '../../explain/core/rational';
import { lpMin } from '../../solver/lp';
import { integerizeSourceEquation } from './sourceRational';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const r = (n: number, d = 1) => rationalFromIntegers(BigInt(n), BigInt(d))!;
check('原始 number 按 IEEE 精确值保存，不猜最邻近十进制分数',
  compareRational(rationalFromNumber(0.1)!, r(1, 10)) !== 0
    && isDeepStrictEqual(rationalFromNumber(0.1), {
      numerator: '3602879701896397', denominator: '36028797018963968',
    }));
check('单位比值与乘除可精确抵消，负号和加法不转回浮点中间值',
  compareRational(multiplyRational(divideRational(r(5), r(3, 5))!, r(3, 5))!, r(5)) === 0
    && compareRational(addRational(r(-5, 6), r(5, 6))!, r(0)) === 0);

const milkOriginal = [-8.333333333333334, 1500.0000000000002, -1, 0];
const dewOriginal = [0.8333333333333334, -150.00000000000003, 0, -1];
const original = structuredClone({ milkOriginal, dewOriginal });
const milk = integerizeSourceEquation(milkOriginal, 0, new Map([[0, r(-25, 3)], [1, r(1500)]]));
const dew = integerizeSourceEquation(dewOriginal, 0, new Map([[0, r(5, 6)], [1, r(-150)]]));
check('同一源周期数量清分母后得到准确守恒，外部变量仍按原 g/s',
  isDeepStrictEqual(milk, { row: [-25, 4500, -3, 0], rhs: 0 })
    && isDeepStrictEqual(dew, { row: [5, -900, 0, -6], rhs: 0 })
    && isDeepStrictEqual({ milkOriginal, dewOriginal }, original), { milk, dew });
const raw = lpMin([[1, 0, 0, 0], milkOriginal, dewOriginal], [1, 0, 0], [0, 1, 0, 0], { certifyOptimalFace: true });
const canonical = lpMin([[1, 0, 0, 0], milk!.row, dew!.row], [1, 0, 0], [0, 1, 0, 0], { certifyOptimalFace: true });
check('同一通用 LP 严格拒绝原尾差矛盾，能认证源方程，不需要放宽 primal 检查',
  raw.optimalFaceCertificateComplete === false
    && canonical.optimalFaceCertificateComplete === true
    && Math.abs(canonical.x![1] - 1 / 180) < 1e-12
    && canonical.x![2] === 0 && canonical.x![3] === 0, { raw, canonical });
check('一项配方缺少来源时整行不变换，不能混进猜测后的半张证据',
  integerizeSourceEquation(milkOriginal, 0, new Map<number, SourceRational | undefined>([[0, r(-25, 3)], [1, undefined]])) == null);
const pinned = integerizeSourceEquation([1 / 3], 0.5, new Map([[0, r(1, 3)]]));
check('用户 RHS 按原始数保留，0.5 是精确二进制值而不是待猜的周期输入',
  isDeepStrictEqual(pinned, { row: [2], rhs: 3 }), pinned);
check('非整用户输入不被粗化，必要分母超预算时保留未知',
  integerizeSourceEquation([1 / 3], 1 + 2 ** -50, new Map([[0, r(1, 3)]])) == null);
check('边界保留原单位来源时，整个需求行清分母，不改 g/s 外部变量单位',
  isDeepStrictEqual(integerizeSourceEquation([1, -1, 1], -100 / 0.6, new Map(), r(-500, 3)),
    { row: [3, -3, 3], rhs: -500 })
    && isDeepStrictEqual(integerizeSourceEquation([1, -1, 1], -1 / 0.6, new Map(), r(-5, 3)),
      { row: [3, -3, 3], rhs: -5 }));
check('原始浮点边界缺少来源时不能从尾数推断周期量',
  integerizeSourceEquation([1, -1, 1], -100 / 0.6, new Map()) == null);
check('边界的来源过期或损坏时不采用源 RHS',
  integerizeSourceEquation([1, -1, 1], -100 / 0.6, new Map(), r(-501, 3)) == null
    && integerizeSourceEquation([1, -1, 1], -100 / 0.6, new Map(),
      { numerator: '1', denominator: '0' }) == null);
check('源元数据与当前配方不一致时拒绝，不能复用修改前的证明',
  integerizeSourceEquation([2], 0, new Map([[0, r(1)]])) == null);
check('过大原始分母、系数幅度、放大倍率均有确定退出边界',
  integerizeSourceEquation([1 / 1_000_000_001, -1], 0, new Map([[0, r(1, 1_000_000_001)]])) == null
    && integerizeSourceEquation([0.00001, -1], 0, new Map([[0, r(1, 100000)]])) == null
    && integerizeSourceEquation(new Array<number>(513).fill(1), 0, new Map([[0, r(1)]])) == null);
check('损坏或恶意大小的元数据不抛异常、不产生可认证行',
  integerizeSourceEquation([1], 0, new Map([[0, { numerator: '9'.repeat(2000), denominator: '1' }]])) == null
    && integerizeSourceEquation([1], 0, new Map([[0, { numerator: '1', denominator: '0' }]])) == null
    && rationalFromNumber(Infinity) == null);

if (failures > 0) process.exit(1);
console.log('\n源有理系数与有界守恒行检查全部通过 ✅');
