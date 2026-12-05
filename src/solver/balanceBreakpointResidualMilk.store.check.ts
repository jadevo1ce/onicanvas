import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { solveGraph } from '../store';

type Canvas = {
  nodes: Parameters<typeof solveGraph>[0];
  edges: Parameters<typeof solveGraph>[1];
};

const fixture = JSON.parse(readFileSync(new URL(
  './fixtures/balance-breakpoint-integer-residual-milk.canvas.json',
  import.meta.url,
), 'utf8')) as Canvas;

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-5) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const processCount = (result: ReturnType<typeof solveGraph>, id: string) => {
  const data = result.nodes.find((node) => node.id === id)?.data;
  return data?.kind === 'process' ? data.count : undefined;
};
const kgCycleBalance = (result: ReturnType<typeof solveGraph>, id: string) => (
  (result.balance.find((entry) => entry.nodeId === id)?.net ?? NaN) * 0.6
);
const summary = (result: ReturnType<typeof solveGraph>) => ({
  raptor: processCount(result, 'proc_783'),
  dewDripper: processCount(result, 'proc_818'),
  milkPress: processCount(result, 'proc_822'),
  brineIceKgCycle: kgCycleBalance(result, 'mat_786'),
  milkKgCycle: kgCycleBalance(result, 'mat_816'),
  conflict: result.conflict,
  undetermined: result.undetermined,
  incomplete: result.solveIncomplete,
});

for (const [order, nodes, edges] of [
  ['正序', structuredClone(fixture.nodes), structuredClone(fixture.edges)],
  ['逆序', [...structuredClone(fixture.nodes)].reverse(), [...structuredClone(fixture.edges)].reverse()],
] as const) {
  const source = structuredClone({ nodes, edges });
  const result = solveGraph(nodes, edges, { maxIntegerSearchNodes: 512 });
  check(`完整咸乳图${order}：整数霸王鹦余量推动4株露珠并完整结算`,
    result.conflict == null
      && result.solveIncomplete == null
      && result.undetermined.length === 0
      && near(processCount(result, 'proc_783'), 4)
      && near(processCount(result, 'proc_818'), 4)
      && near(processCount(result, 'proc_822'), 4 / 45)
      && near(kgCycleBalance(result, 'mat_786'), 9.99999556)
      && near(kgCycleBalance(result, 'mat_816'), 60),
    summary(result));
  check(`完整咸乳图${order}不改写输入画布`, isDeepStrictEqual({ nodes, edges }, source));

  const repeated = solveGraph(result.nodes, result.edges, { maxIntegerSearchNodes: 512 });
  check(`完整咸乳图${order}重复求解不把4株回填值当成用户固定值`,
    repeated.conflict == null
      && repeated.solveIncomplete == null
      && repeated.undetermined.length === 0
      && near(processCount(repeated, 'proc_783'), 4)
      && near(processCount(repeated, 'proc_818'), 4)
      && near(kgCycleBalance(repeated, 'mat_786'), 9.99999556)
      && near(kgCycleBalance(repeated, 'mat_816'), 60),
    summary(repeated));
}

if (failures > 0) process.exit(1);
console.log('\n完整咸乳平衡断点余量回归全部通过 ✅');
