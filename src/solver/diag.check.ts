// 诊断态(undetermined 暴露给 UI)回归:npx tsx src/solver/diag.check.ts
// 新版 min/max:无需求的建筑被最小化到 0(确定);欠定来自「多个等效产者分担一个需求」之类的自由拆分。
import { useStore } from '../store';
import type { MaterialNodeData } from '../types';

const st = () => useStore.getState();
let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const o2Node = () => st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Oxygen')!;
const procs = () => st().nodes.filter((n) => n.data.kind === 'process');

// 两个等效产 O2 的电解器 + O2 输出需求 → 两者分担需求、拆分自由 → 欠定
useStore.setState({ nodes: [], edges: [], balance: [], conflict: null, undetermined: [] });
const O2 = st().addMaterialNode('Oxygen', { x: 0, y: 0 });
st().addSourceProcess(O2, 'b:Electrolyzer#0');
st().addSourceProcess(O2, 'b:Electrolyzer#0');
st().setExternalPort(o2Node().id, { mode: 'pin', value: 888 }); // 输出 ≥888 O2
st().solve();
check('两等效产者分担需求 → 欠定(undetermined 非空)', st().undetermined.length > 0, `=${st().undetermined.length}`);
check('欠定时不误报冲突', st().conflict === null);

// 钉死其中一个电解器 = 1 台(=888 O2 满足需求)→ 另一个被确定为 0 → 欠定清空
st().setProcessCount(procs()[0].id, 1);
st().solve();
check('钉死一个后 → 不再欠定', st().undetermined.length === 0, `=${st().undetermined.length}`);

// 无需求的孤立建筑 → 最小化到 0(确定、非欠定),不显台数
useStore.setState({ nodes: [], edges: [], balance: [], conflict: null, undetermined: [] });
const e = st().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
st().addRecipeToProcess(e, 'b:Electrolyzer#0');
st().solve();
check('无需求建筑 → 不欠定(最小化到 0)', !st().undetermined.includes(e), `undet=${st().undetermined.length}`);
check('无需求建筑 → 台数留空(0 不显)', (st().nodes.find((n) => n.id === e)!.data as { count?: number }).count == null);

console.log(fails === 0 ? '\n诊断态暴露 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
