// 精确负 basic 修复：相近上限选错基可重试，真实缺口、原约束与共享预算不能改变。
import { isDeepStrictEqual } from 'node:util';
import { compareRational, rationalFromIntegers, rationalFromNumber } from '../explain/core/rational';
import { lpMin } from '@engine-test/lp';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const sourceLimit = 384.61541423076925;
const capacity = 0.1538461656923077;
const constraints = [[2500, 1, 0], [1, 0, 1]];
const bounds = [sourceLimit, capacity];
const cost = [-1, 0, 0];

// 2500r+s=输入上限、r+t=设备容量。两者浮点比值几乎相同，但容量实际上更紧。
// 正序 numeric simplex 会让 s=0、t<0；合法最优点必须让 t=0、s>0。
for (const reversed of [false, true]) {
  const A = reversed ? [...constraints].reverse() : constraints;
  const b = reversed ? [...bounds].reverse() : bounds;
  const original = structuredClone({ A, b, cost });
  const result = lpMin(A, b, cost, { certifyOptimalFace: true, retainExactPrimal: true });
  const scale = result.x?.[0];
  const exactScale = result.exactValues?.[0];
  const exactUnusedSource = result.exactValues?.[1];
  check(`${reversed ? '逆序' : '正序'}相近容量与供给上限仍能完整认证，不超用任一上限`,
    result.status === 'optimal' && result.optimalFaceCertificateComplete === true
      && scale != null && scale <= capacity && scale * 2500 <= sourceLimit
      && exactScale != null && compareRational(exactScale, rationalFromNumber(capacity)!) === 0
      && exactUnusedSource != null
      && compareRational(exactUnusedSource, rationalFromIntegers(79n, 2251799813685248n)!) === 0
      && result.certifiedZeroIndices?.includes(2) === true,
    result);
  check(`${reversed ? '逆序' : '正序'}基修复不修改调用者的原始约束与目标`,
    isDeepStrictEqual({ A, b, cost }, original));
}

for (const deficit of [5e-7, 2 ** -50, Number.EPSILON]) {
  const result = lpMin([[1, 1], [1, 0]], [1 - deficit, 1], [0, 0], {
    certifyOptimalFace: true, retainExactPrimal: true,
  });
  check(`实际供给不足${deficit}时不能靠换基放宽上限或发布认证值`,
    result.optimalFaceCertificateComplete === false
      && result.certificateIssues?.some((issue) => issue.reason === 'primal-infeasible') === true
      && result.allPositiveReducedCostIndices?.length === 0
      && result.exactValues?.every((value) => value == null) === true,
    result);
}

// 各个小块都需要一次基修复；不能因拆分分量就重置一次 LP 的 16 次共享额度。
for (const components of [16, 17]) {
  const A = Array.from({ length: components * 2 }, (_, row) => (
    Array.from({ length: components * 3 }, (_, column) => {
      const component = Math.floor(row / 2);
      return Math.floor(column / 3) === component ? constraints[row % 2][column % 3] : 0;
    })
  ));
  const b = Array.from({ length: components * 2 }, (_, row) => bounds[row % 2]);
  const c = Array.from({ length: components * 3 }, (_, column) => cost[column % 3]);
  const result = lpMin(A, b, c, { certifyOptimalFace: true, retainExactPrimal: true });
  const validComponents = Array.from({ length: components }, (_, index) => (
    result.exactValues?.[index * 3] != null
      && compareRational(result.exactValues[index * 3]!, rationalFromNumber(capacity)!) === 0
  )).filter(Boolean).length;
  check(`${components}个相近上限分量共享16次修复，已认证的独立块不受最后一块影响`,
    validComponents === 16
      && (components === 16
        ? result.optimalFaceCertificateComplete === true
        : result.optimalFaceCertificateComplete === false
          && result.unverifiedVariableIndices?.length === 3
          && result.certificateIssues?.some((issue) => issue.reason === 'repair-budget') === true),
    { validComponents, complete: result.optimalFaceCertificateComplete, issues: result.certificateIssues });
}

// 所有约束通过相邻变量相连，不能分成小块来绕过 80 行上限。
const oversizedA = Array.from({ length: 81 }, (_, row) => (
  Array.from({ length: 82 }, (_, column) => column === row ? 1 : column === row + 1 ? -1 : 0)
));
const oversized = lpMin(oversizedA, new Array(81).fill(1), new Array(82).fill(1), {
  certifyOptimalFace: true, retainExactPrimal: true,
});
check('负basic修复仍遵守80行认证上限，不对超预算块发布数值证据',
  oversized.optimalFaceCertificateComplete === false
    && oversized.certificateIssues?.some((issue) => issue.reason === 'budget') === true
    && oversized.exactValues?.every((value) => value == null) === true,
  oversized.certificateIssues);

if (failures > 0) throw new Error(`${failures} exact primal repair checks failed`);
console.log('\nLP负basic有界修复检查全部通过 ✅');
