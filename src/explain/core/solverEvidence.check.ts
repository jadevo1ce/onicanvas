import {
  createElectrolyzerConflictExample,
  createElectrolyzerSolverExample,
  createElectrolyzerUnderdeterminedExample,
} from '../examples/electrolyzerSolver';

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

const determined = createElectrolyzerSolverExample();
check('真实线性求解器得到唯一解', determined.solveResult.status === 'determined');
check('求解证据使用真实电解器规模', determined.document.result.kind === 'quantity'
  && Math.abs(determined.document.result.value - 1000 / 888) < 1e-7);
check('固定氧气需求约束成立并生效', determined.document.constraints[0]?.satisfied === true
  && determined.document.constraints[0]?.active === true);
check('建造上限约束成立但未触顶', determined.document.constraints[1]?.satisfied === true
  && determined.document.constraints[1]?.active === false);
check('求解目标被结构化记录', determined.document.objective?.sense === 'minimize'
  && determined.document.objective.label === '满足需求所需的最小运行规模');
check('默认优先级被客观记录', determined.document.priorities[0]?.level === 5);
check('求解文档显示代入后的约束', determined.markdown.includes('888 kg/周期·台 × 1.126126126 台 ≥ 1000 kg/周期'));
check('求解文档不泄露内部模型 ID', !determined.markdown.includes('electrolyzer.')
  && !determined.markdown.includes('constraint.') && !determined.markdown.includes('solver.'));

const conflict = createElectrolyzerConflictExample();
check('真实线性求解器识别冲突', conflict.solveResult.status === 'conflict');
check('冲突文档保留最小冲突核心', conflict.document.conflictConstraintIds.length === 2);
check('冲突文档列出两条玩家可读约束', conflict.markdown.includes('氧气产出固定为目标值')
  && conflict.markdown.includes('电解器数量固定为两台'));
check('冲突约束明确显示不成立', conflict.document.constraints.some((item) => item.satisfied === false));

const underdetermined = createElectrolyzerUnderdeterminedExample();
check('真实线性求解器识别等效产者的自由分配', underdetermined.solveResult.status === 'underdetermined');
check('欠定证据不伪造唯一结果', underdetermined.document.result.kind === 'unknown');
check('欠定证据记录真实可行范围', underdetermined.document.range?.min.value === 0
  && underdetermined.document.range.max?.value === 888);
check('欠定文档显示范围而不是教学说明', underdetermined.markdown.includes('可行范围：**0 kg/周期 ～ 888 kg/周期**'));
check('欠定约束如实显示待求状态', underdetermined.document.constraints.every((item) => item.satisfied == null));
check('欠定文档不泄露内部模型 ID', !underdetermined.markdown.includes('electrolyzer.')
  && !underdetermined.markdown.includes('constraint.') && !underdetermined.markdown.includes('solver.'));

if (failures > 0) process.exit(1);
console.log('\n求解器解释证据检查全部通过 ✅');
