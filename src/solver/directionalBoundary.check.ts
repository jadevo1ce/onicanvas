// 外部/物流方向口回归:方向是约束,不是单纯视觉标签。
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';

let fails = 0;
function check(name: string, cond: boolean, extra = '') {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
}

const consumes = {
  drivers: [{ id: 'consumer', fixedCount: 1, recipes: [{ id: 'consume', rates: { M: -1 } }] }],
  boundaries: [{ material: 'M', exportOnly: true }],
} as Graph;
const needsInput = solveIntMinMax(consumes);
check('外部输出口不能反向补输入', needsInput.status === 'conflict', `status=${needsInput.status}`);

const produces = {
  drivers: [{ id: 'producer', fixedCount: 1, recipes: [{ id: 'produce', rates: { M: 1 } }] }],
  boundaries: [{ material: 'M', importOnly: true }],
} as Graph;
const hasOutput = solveIntMinMax(produces);
check('外部输入口不能反向吞输出', hasOutput.status === 'conflict', `status=${hasOutput.status}`);

const matchedInput = {
  drivers: [{ id: 'consumer', fixedCount: 1, recipes: [{ id: 'consume', rates: { M: -1 } }] }],
  boundaries: [{ material: 'M', importOnly: true }],
} as Graph;
check('外部输入口允许补缺口', solveIntMinMax(matchedInput).status !== 'conflict');

const matchedOutput = {
  drivers: [{ id: 'producer', fixedCount: 1, recipes: [{ id: 'produce', rates: { M: 1 } }] }],
  boundaries: [{ material: 'M', exportOnly: true }],
} as Graph;
check('外部输出口允许排盈余', solveIntMinMax(matchedOutput).status !== 'conflict');

console.log(fails === 0 ? '\n方向边界全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
