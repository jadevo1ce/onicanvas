// The documentation loop must recover its own Dirt and import only the shortfall.
import { isDeepStrictEqual } from 'node:util';
import fixture from '../../scripts/docs/fixtures/breakpoint-loop.canvas.json';
import { solveGraph, type AppNode } from '../store';
import type { MaterialNodeData } from '../types';

let failures = 0;
const check = (label: string, condition: boolean) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-7;

for (const mode of ['closed', 'out', 'in'] as const) {
  for (const reversed of [false, true]) {
    const canvas = structuredClone(fixture);
    const nodes = canvas.nodes as AppNode[];
    const dirt = nodes.find((node) => node.id === 'mat_276')!.data as MaterialNodeData;
    if (mode === 'closed') delete dirt.externalPort;
    else dirt.externalPort = { mode: 'balance', dir: mode };
    if (reversed) { nodes.reverse(); canvas.edges.reverse(); }
    const original = structuredClone(canvas);
    const result = solveGraph(nodes, canvas.edges);
    const label = `米虱木回收循环 ${mode} ${reversed ? '逆序' : '正序'}`;
    check(`${label} 不修改输入图`, isDeepStrictEqual(canvas, original));
    if (mode === 'closed') {
      check(`${label} 固定一株但内部不能自给时报告冲突`, result.solveTrace.status === 'conflict');
      continue;
    }
    check(`${label} 获得完整验证的解`, result.solveTrace.status === 'determined'
      && result.solveTrace.verification?.complete === true && result.conflict == null);
    check(`${label} 保留固定一株`, near(result.solveTrace.processes.proc_271?.actualScale, 1));
    const demand = result.solveTrace.edges.e_277?.value;
    const returned = result.solveTrace.edges.e_284?.value;
    const imported = -(result.balance.find((entry) => entry.nodeId === 'mat_276')?.net ?? NaN);
    check(`${label} 需求15、返还16/3、只补29/3 kg/周期`,
      near(demand == null ? undefined : demand * 0.6, 15)
      && near(returned == null ? undefined : returned * 0.6, 16 / 3)
      && near(imported * 0.6, 29 / 3)
      && near((returned ?? NaN) + imported, demand ?? NaN));
    check(`${label} 腐烂物全部进入堆肥`,
      near(result.balance.find((entry) => entry.nodeId === 'mat_280')?.net, 0));
  }
}

if (failures) process.exit(1);
console.log('\n文档循环的外部补入回归通过 ✅');
