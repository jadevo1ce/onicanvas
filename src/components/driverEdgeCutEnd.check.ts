import { driverEdgeCutEndAt } from './driverEdgeCutEnd';

let fails = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) fails += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};

check('横向驱动边靠输入端命中 source',
  driverEdgeCutEndAt({ x: 40, y: 10 }, { x: 0, y: 0 }, { x: 100, y: 0 }) === 'source');
check('横向驱动边靠输出端命中 target',
  driverEdgeCutEndAt({ x: 70, y: -10 }, { x: 0, y: 0 }, { x: 100, y: 0 }) === 'target');
check('纵向或斜向驱动边同样按端点距离判断',
  driverEdgeCutEndAt({ x: 80, y: 75 }, { x: 20, y: 10 }, { x: 90, y: 90 }) === 'target');

console.log(fails === 0 ? '\n驱动边输入/输出半区判断全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
