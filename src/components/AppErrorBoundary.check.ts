import { AppErrorBoundary } from './AppErrorBoundary';

let fails = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) fails++;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};

const nullFailure = AppErrorBoundary.getDerivedStateFromError(null);
const undefinedFailure = AppErrorBoundary.getDerivedStateFromError(undefined);

check('throw null 仍进入错误边界', nullFailure.hasError && nullFailure.error === null);
check('throw undefined 仍进入错误边界', undefinedFailure.hasError && undefinedFailure.error === undefined);

console.log(fails === 0 ? '\n应用错误边界全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
