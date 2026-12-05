import { readFileSync } from 'node:fs';
import { solveGraph } from '../store';

type Canvas = {
  nodes: Parameters<typeof solveGraph>[0];
  edges: Parameters<typeof solveGraph>[1];
};

const fixture = JSON.parse(readFileSync(new URL(
  './fixtures/balance-breakpoint-residual-fallback.canvas.json',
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
const balance = (result: ReturnType<typeof solveGraph>, id: string) => (
  result.balance.find((entry) => entry.nodeId === id)?.net
);

for (const [order, nodes, edges] of [
  ['正序', structuredClone(fixture.nodes), structuredClone(fixture.edges)],
  ['逆序', [...structuredClone(fixture.nodes)].reverse(), [...structuredClone(fixture.edges)].reverse()],
] as const) {
  const result = solveGraph(nodes, edges, { maxIntegerSearchNodes: 512 });
  check(`菌泥余量提案未认证时${order}保留已认证基础解`,
    result.conflict == null
      && result.solveIncomplete == null
      && result.undetermined.length === 0
      && result.solveTrace.status === 'determined'
      && result.solveTrace.verification?.complete === true
      && near(processCount(result, 'proc_1075'), 7)
      && near(processCount(result, 'proc_1064'), 27)
      && near(processCount(result, 'proc_1083'), 50)
      && near(processCount(result, 'proc_1126'), 2)
      && near(balance(result, 'mat_1067'), 40.9),
    {
      status: result.solveTrace.status,
      verification: result.solveTrace.verification,
      conflict: result.conflict,
      incomplete: result.solveIncomplete,
      undetermined: result.undetermined,
      clam: processCount(result, 'proc_1075'),
      seaHorse: processCount(result, 'proc_1064'),
      mushroom: processCount(result, 'proc_1083'),
      seaLettuce: processCount(result, 'proc_1126'),
      slimeMoldBalance: balance(result, 'mat_1067'),
    });
}

if (failures > 0) process.exit(1);
console.log('\n平衡断点余量提案回退回归全部通过 ✅');
