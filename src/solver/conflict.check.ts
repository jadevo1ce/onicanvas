// ============================================================================
// 过约束冲突回归 —— 生产路径。固定 Water 输入=1000 且 O2 输出=1000(电解器比例不容),
// 验证 store.conflict 被点名(Water + Oxygen 两个固定值),并能在松开一个后消失。
// 运行:  npx tsx src/solver/conflict.check.ts
// ============================================================================

import { useStore } from '../store';
import type { ProcessNodeData, MaterialNodeData } from '../types';

const st = () => useStore.getState();
const reset = () => useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });
const matNode = (mid: string) => st().nodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === mid)!;
let failures = 0;
const check = (label: string, cond: boolean, detail?: string) => { console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  ${detail ?? ''}`}`); if (!cond) failures++; };

console.log('\n冲突  电解器 + Water输入1000 + O2输出1000(比例不容 → 过约束)');
reset();
const O2 = st().addMaterialNode('Oxygen', { x: 0, y: 0 });
st().addSourceProcess(O2, 'b:Electrolyzer#0'); // 建 Water/Hydrogen
st().setExternalPort(matNode('Water').id, { mode: 'pin', value: -1000 }); // 输入 1000
st().setExternalPort(matNode('Oxygen').id, { mode: 'pin', value: 1000 }); // 输出 1000
st().solve();

const c = st().conflict;
console.log(`   conflict =`, c ? JSON.stringify(c.messages) : 'null');
console.log(`   高亮节点数 = ${c?.nodeIds.length}`);
check('检测到冲突', !!c);
check('点名了 2 个固定值', (c?.messages.length ?? 0) === 2);
check('提到 水 与 氧气', !!c && c.messages.join(' ').includes('水') && c.messages.join(' ').includes('氧气'));
check('高亮 2 个物质节点', (c?.nodeIds.length ?? 0) === 2);

// 松开 O2(改 balance 平衡)→ 冲突应消失
console.log('\n  松开 O2(改平衡)→ 冲突应消失');
st().setExternalPort(matNode('Oxygen').id, { mode: 'balance' });
st().solve();
console.log(`   conflict =`, st().conflict ? JSON.stringify(st().conflict!.messages) : 'null');
check('冲突已消除', st().conflict == null);
// 固定值统一心智:Water 输入=**固定供给**(用满 1000,推动计算)→ 松开 O2 后仍被消耗驱动电解器(O2/H2 经平衡/开口端外排)。
const elec = st().nodes.find((n) => n.data.kind === 'process')!;
console.log(`   电解器台数 = ${(elec.data as ProcessNodeData).count}`);
check('移除需求后供给继续推动电解器', ((elec.data as ProcessNodeData).count ?? 0) > 0.01);

console.log(`\n${failures === 0 ? '🎉 冲突回归通过' : `💥 ${failures} 个断言失败`}`);
if (failures > 0) process.exit(1);
