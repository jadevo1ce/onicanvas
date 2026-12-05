// 玩家公式文档回归：node --import tsx src/explain/playerCalculationDocument.check.ts
import type { Edge } from '@xyflow/react';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { generatorTuneStats } from '../data/generatorTuneModel';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { EMPTY_SOLVER_TRACE, useStore } from '../store';
import { localizedIndeterminateReason } from '../i18n/solverStatus';
import {
  buildPlayerCalculationDocumentForEdge,
  type PlayerCalculationDocument,
  type PlayerDerivationStep,
} from './playerCalculationDocument';

let failures = 0;
const check = (label: string, condition: boolean, value?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `：${JSON.stringify(value)}`}`);
};
const near = (actual: number | undefined, expected: number, epsilon = 1e-6) => (
  actual != null && Math.abs(actual - expected) <= epsilon
);

const st = () => useStore.getState();
const reset = () => useStore.setState({
  nodes: [],
  edges: [],
  balance: [],
  poolBalance: [],
  poolPorts: [],
  solveTrace: EMPTY_SOLVER_TRACE,
  conflict: null,
  undetermined: [],
  inspectedEdge: null,
});

function materialIdOf(nodeId: string): string | undefined {
  const data = st().nodes.find((node) => node.id === nodeId)?.data;
  return data?.kind === 'material' ? (data as MaterialNodeData).materialId : undefined;
}

function visibleStepText(step: PlayerDerivationStep): string[] {
  return [
    step.title,
    step.equation?.symbolic,
    step.equation?.substitution,
    step.equation?.result,
    step.explanation,
    ...(step.factors ?? []).flatMap((fact) => [fact.label, fact.value, fact.source, fact.note]),
    ...(step.children ?? []).flatMap(visibleStepText),
  ].filter((part): part is string => typeof part === 'string');
}

function visibleText(document: PlayerCalculationDocument): string {
  return [
    document.eyebrow,
    document.title,
    ...document.route,
    document.summary,
    ...(document.mainStep ? visibleStepText(document.mainStep) : []),
    ...document.explanation,
    ...document.conditions,
    ...document.caveats,
  ].join('\n');
}

function documentFor(edge: Edge): PlayerCalculationDocument {
  const result = buildPlayerCalculationDocumentForEdge(
    st().nodes,
    st().edges,
    { edgeId: edge.id },
    st().solveTrace,
  );
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.document;
}

// ① 清空数量后按需求计算，文档使用实际 scale=1。
reset();
const oxygenNodeId = st().addMaterialNode('Oxygen', { x: 400, y: 0 });
st().addSourceProcess(oxygenNodeId, 'b:Electrolyzer#0');
const electrolyzer = st().nodes.find((node) => node.data.kind === 'process');
if (!electrolyzer) throw new Error('没有创建电解器。');
st().setProcessCount(electrolyzer.id, 2);
st().setProcessCount(electrolyzer.id, undefined);
st().setExternalPort(oxygenNodeId, { mode: 'pin', value: 888 });
st().solve();
const oxygenEdge = st().edges.find((edge) => edge.source === electrolyzer.id && materialIdOf(edge.target) === 'Oxygen');
if (!oxygenEdge) throw new Error('没有找到电解器氧气边。');
const capTrace = st().solveTrace.processes[electrolyzer.id];
const capDocument = documentFor(oxygenEdge);
const capText = visibleText(capDocument);
check('自动数量没有额外容量约束', capTrace?.capacity == null, capTrace);
check('自动计算实际运行 1 台', near(capTrace?.actualScale, 1), capTrace);
check('氧气边总量来自实际运行规模', near(st().solveTrace.edges[oxygenEdge.id]?.value, 888), st().solveTrace.edges[oxygenEdge.id]);
check('自动运行文档不残留旧容量利用率', !capText.includes('利用率 50%'), capText);
check('玩家文档不会把清空前的数量 2 代入总流量', !capDocument.mainStep?.equation?.substitution?.endsWith('× 2 台'), capDocument.mainStep?.equation);

// 同一个过程可能还有未确定的配方，但某条汇总边已经可以独立确认。
// 文档只能继承该边自己的验证状态，不能把父过程的状态传染给已知总量。
for (const reason of ['multiple-solutions', 'near-tie', 'verification-incomplete', undefined] as const) {
  const trace = structuredClone(st().solveTrace);
  trace.processes[electrolyzer.id] = {
    ...trace.processes[electrolyzer.id],
    actualScale: 7,
    determined: false,
    indeterminateReason: reason,
  };
  trace.edges[oxygenEdge.id] = {
    value: 12345,
    determined: false,
    indeterminateReason: reason,
    basis: 'recipe-sum',
  };
  const pending = buildPlayerCalculationDocumentForEdge(st().nodes, st().edges, { edgeId: oxygenEdge.id }, trace);
  if (!pending.ok) throw new Error(pending.error.message);
  const message = localizedIndeterminateReason(reason);
  check(`${reason ?? '兼容旧状态'}的汇总边不发布代表数值，并解释实际待求原因`,
    pending.document.mainStep?.equation?.result === '= 待计算'
      && (message ? pending.document.caveats.includes(message)
        : pending.document.caveats.some((text) => text.includes('多个可行运行规模'))),
    pending.document);

  trace.edges[oxygenEdge.id] = { value: 888, determined: true, basis: 'recipe-sum' };
  const known = buildPlayerCalculationDocumentForEdge(st().nodes, st().edges, { edgeId: oxygenEdge.id }, trace);
  if (!known.ok) throw new Error(known.error.message);
  check(`${reason ?? '兼容旧状态'}的父过程不污染已独立确定的汇总边`,
    known.document.mainStep?.equation?.result !== '= 待计算'
      && !known.document.caveats.some((text) => text.includes('多个可行运行规模')
        || text === message),
    known.document);
}

// 旧的代码凭证本身仍包含定位来源，但玩家可见文本必须只出现游戏语义。
const forbiddenVisibleTerms = /edge\.data|processNode|nodeId|edgeId|recipeIds|processId|proc_\d+|mat_\d+|\.data\.|source-node|target-node/i;
check('普通物质流文档不泄露内部变量名或节点 ID', !forbiddenVisibleTerms.test(capText), capText);

// ② 绒犸兔：展示完整的卡路里 → 进食质量 → 食谱转化 → 状态缩放，并披露舍入差异。
reset();
const iceBellyId = st().addProcessNode('c:IceBelly:CarrotPlant', { x: 0, y: 0 });
st().setCritterConfig(iceBellyId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 8,
  foodIds: ['CarrotPlant'],
  replenish: 'adult',
});
st().setProcessCount(iceBellyId, 1);
st().solve();
const poopEdge = st().edges.find((edge) => edge.source === iceBellyId && materialIdOf(edge.target) === 'IceBellyPoop');
if (!poopEdge) throw new Error('没有找到绒犸兔产物边。');
const critterDocument = documentFor(poopEdge);
const critterText = visibleText(critterDocument);
check('小动物产物边给出完整推导', critterDocument.coverage === 'full-derivation', critterDocument.coverage);
check('小动物推导从卡路里密度开始', critterText.includes('基础进食量 = 每周期基础卡路里消耗 ÷ 食物热量密度'), critterText);
check('小动物推导显示当前模型 29.99 kg/周期·只', critterText.includes('29.99 kg/周期·只'), critterText);
check('小动物推导主动披露未舍入值与差异', critterText.includes('未舍入进食量') && critterText.includes('当前模型结果相差'), critterText);
check('小动物玩家文档不泄露内部变量名或节点 ID', !forbiddenVisibleTerms.test(critterText), critterText);

// ②b 绒犸兔肉：寿命/幼体 → 成年占栏 → 换代 → 掉肉质量 → 食物热量，不能只显示最终 115。
const meatEdge = st().edges.find((edge) => edge.source === iceBellyId && materialIdOf(edge.target) === 'Meat');
if (!meatEdge) throw new Error('没有找到绒犸兔肉边。');
const meatDocument = documentFor(meatEdge);
const meatText = visibleText(meatDocument);
check('肉边给出完整同源推导', meatDocument.coverage === 'full-derivation', meatDocument.coverage);
check('肉边解释刚成年补充的 195 周期换代', meatText.includes('= 0 + 0 + 195 周期') && meatText.includes('= 195 周期'), meatText);
check('肉边从完整换代周期推导稳定换代率', meatText.includes('每只每周期换代频率 = 1 ÷ 完整换代周期') && meatText.includes('0.005128205 次/周期·只'), meatText);
check('肉边显示 14kg 掉落与质量中间量', meatText.includes('× 14 kg') && meatText.includes('0.071794872 kg/周期·只'), meatText);
check('肉边显示热量密度与未取整热量', meatText.includes('1600 kcal/kg') && meatText.includes('114.871794872 kcal/周期·只'), meatText);
check('肉边明确 115 只是显示换算', meatText.includes('≈ 115 kcal/周期·只') && meatText.includes('不是独立写入的产量常量'), meatText);
check('肉边总量代入式不拿 115 当精确单位量', meatDocument.mainStep?.equation?.substitution?.includes('114.871794872 kcal/周期·只') === true, meatDocument.mainStep?.equation?.substitution);
check('肉边玩家文档不泄露内部变量名或节点 ID', !forbiddenVisibleTerms.test(meatText), meatText);

st().setCritterConfig(iceBellyId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 8,
  foodIds: ['CarrotPlant'],
  replenish: 'baby',
});
st().solve();
const babyMeatEdge = st().edges.find((edge) => edge.source === iceBellyId && materialIdOf(edge.target) === 'Meat');
if (!babyMeatEdge) throw new Error('补幼崽后没有找到绒犸兔肉边。');
const babyMeatText = visibleText(documentFor(babyMeatEdge));
check('肉文档会随补幼崽动态改为 200 周期', babyMeatText.includes('= 0 + 5 + 195 周期') && babyMeatText.includes('= 200 周期'), babyMeatText);
check('肉文档会随补幼崽动态改为 112 kcal', babyMeatText.includes('112 kcal/周期·只'), babyMeatText);

// 活取按“换代率 × 1 条”解释；内部计数质量不能冒充屠宰掉肉量。
reset();
const pacuId = st().addProcessNode('c:Pacu:Algae', { x: 0, y: 0 });
st().setCritterConfig(pacuId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 6,
  foodIds: ['Algae'],
  replenish: 'adult',
  deathProduct: 'live',
});
st().setProcessCount(pacuId, 1);
st().solve();
const livePacuEdge = st().edges.find((edge) => edge.source === pacuId && materialIdOf(edge.target) === 'LivePacu');
if (!livePacuEdge) throw new Error('没有找到帕库活取边。');
const livePacuText = visibleText(documentFor(livePacuEdge));
check('活取文档按每次转出 1 条推导', livePacuText.includes('活体产出 = 换代频率 × 每次转出 1 只（条）'), livePacuText);
check('活取文档显示真正的屠宰掉落而非内部计数质量', livePacuText.includes('1 kg/只') && !livePacuText.includes('200 kg'), livePacuText);
check('活取玩家文档不泄露内部变量名或节点 ID', !forbiddenVisibleTerms.test(livePacuText), livePacuText);

// ②c 电控站调校维护：芯片消耗必须包含 Buff 到期后的重新安装空窗 D+t。
reset();
const tunedHydrogenId = st().addProcessNode('b:HydrogenGenerator#0', { x: 0, y: 0 });
st().setProcessCount(tunedHydrogenId, 3);
st().setGeneratorTuneConfig(tunedHydrogenId, {
  enabled: true,
  tunerMachinery: 0,
  installerLit: false,
});
st().solve();
const tuneMaintenanceEdge = st().edges.find((edge) => (
  edge.target === tunedHydrogenId
  && materialIdOf(edge.source) === 'PowerStationTools'
  && (edge.data as { generatorTuneMaintenance?: boolean } | undefined)?.generatorTuneMaintenance === true
));
if (!tuneMaintenanceEdge) throw new Error('没有找到发电机调校维护边。');
const tuneMaintenanceDocument = documentFor(tuneMaintenanceEdge);
const tuneMaintenanceText = visibleText(tuneMaintenanceDocument);
check('调校维护边给出完整 D+t 推导', tuneMaintenanceDocument.coverage === 'full-derivation'
  && tuneMaintenanceText.includes('调校效果持续时间 D')
  && tuneMaintenanceText.includes('重新安装净工时 t')
  && tuneMaintenanceText.includes('芯片/周期 = 600秒 ÷（D + t）'), tuneMaintenanceText);
check('M0 暗光文档代入 1800s Buff 与 30s 安装工时',
  tuneMaintenanceText.includes('= 600 ÷（1800 + 30）')
  && tuneMaintenanceText.includes('= 0.327869 枚/周期·台'), tuneMaintenanceText);
check('3 台维护总量按新单台率得到约 0.98 枚/周期',
  tuneMaintenanceDocument.title.includes('0.98 个/周期')
  && tuneMaintenanceDocument.mainStep?.equation?.substitution?.includes('0.327869 枚/周期·台 × 3 台') === true
  && tuneMaintenanceDocument.mainStep.equation.result?.includes('0.98 个/周期') === true,
  tuneMaintenanceDocument.mainStep?.equation);
check('调校维护文档披露稳态在线率、长期平均倍率与激活时 +50%',
  tuneMaintenanceText.includes('Buff 在线率')
  && tuneMaintenanceText.includes('发电长期平均倍率')
  && tuneMaintenanceText.includes('Buff 激活期间仍是游戏原始 +50%'), tuneMaintenanceText);
check('调校维护玩家文档不泄露内部变量名或节点 ID',
  !forbiddenVisibleTerms.test(tuneMaintenanceText), tuneMaintenanceText);

// ③ 蒸汽涡轮：热力机制不只给结论，必须可独立复算吸热、回热、发电功率与周期发电量。
reset();
const turbineId = st().addProcessNode('b:SteamTurbine2#thermal', { x: 0, y: 0 });
st().setSteamTurbineConfig(turbineId, { steamTempC: 200, openInlets: 5 });
st().setProcessCount(turbineId, 1);
st().solve();
const turbineProcess = st().nodes.find((node) => node.id === turbineId)?.data as ProcessNodeData | undefined;
const heatEdge = st().edges.find((edge) => (
  (edge.source === turbineId || edge.target === turbineId)
  && materialIdOf(edge.source === turbineId ? edge.target : edge.source) === 'Heat'
));
const waterEdge = st().edges.find((edge) => edge.source === turbineId && materialIdOf(edge.target) === 'Water');
const turbineEdge = heatEdge ?? waterEdge;
if (!turbineEdge) throw new Error('没有找到蒸汽涡轮可审查边。');
const turbineDocument = documentFor(turbineEdge);
const turbineText = visibleText(turbineDocument);
check('蒸汽涡轮文档使用完整热力推导', turbineDocument.coverage === 'full-derivation', turbineDocument.coverage);
check('蒸汽涡轮列出显热公式', turbineText.includes('吸收热量 = 蒸汽流量 × 蒸汽比热容 ×（蒸汽温度 − 95°C）'), turbineText);
check('蒸汽涡轮列出 10% 回热公式', turbineText.includes('涡轮回热 = 吸收热量 × 10% + 建筑自身发热'), turbineText);
check('蒸汽涡轮正确称为发电功率', turbineText.includes('发电功率 = min（850 W') && !turbineText.includes('发电量 = min（850 W'), turbineText);
check('蒸汽涡轮按实际运行规模折算周期发电量',
  turbineText.includes('周期发电量 = 单台发电功率 × 实际运行规模 × 600 秒 ÷ 1000')
  && turbineText.includes('= 850 W/台 × 1 台 × 600 秒 ÷ 1000')
  && turbineText.includes('= 510 kJ/周期'), turbineText);
check('蒸汽涡轮说明电力不是物质端口但已进入电量账本',
  turbineText.includes('电力不作为物质端口参与物质流平衡')
  && turbineText.includes('已进入电量账本')
  && !turbineText.includes('尚未参与电力供需约束'), turbineText);
check('蒸汽涡轮玩家文档不泄露内部变量名或节点 ID', !forbiddenVisibleTerms.test(turbineText), turbineText);
check('蒸汽涡轮测试配置已应用', turbineProcess?.steamTurbine?.steamTempC === 200, turbineProcess?.steamTurbine);

const m0Tune = generatorTuneStats({ enabled: true, tunerMachinery: 0, installerLit: false });
const m0TunePercent = `${(m0Tune.powerMultiplier * 100).toFixed(2)}%`;
st().setGeneratorTuneConfig(turbineId, { enabled: true, tunerMachinery: 0, installerLit: false });
st().solve();
const tunedTurbineText = visibleText(documentFor(turbineEdge));
check('调校后的蒸汽涡轮文档使用最终功率计算周期发电量',
  tunedTurbineText.includes('长期平均发电功率 = min（850 W')
  && tunedTurbineText.includes(`= 850 W/台 × ${m0TunePercent}`)
  && tunedTurbineText.includes('= 1268.032787 W/台 × 1 台 × 600 秒 ÷ 1000')
  && tunedTurbineText.includes('= 760.819672 kJ/周期')
  && tunedTurbineText.includes('Buff 激活时为 150%'), tunedTurbineText);

st().setGeneratorTuneConfig(turbineId, { enabled: false, tunerMachinery: 0 });
st().setSteamTurbineConfig(turbineId, { steamTempC: 620, openInlets: 1 });
st().solve();
const singleInletTurbineText = visibleText(documentFor(turbineEdge));
check('单入口蒸汽涡轮文档使用425W基础上限',
  singleInletTurbineText.includes('发电功率 = min（425 W')
  && singleInletTurbineText.includes('= 425 W/台')
  && singleInletTurbineText.includes('= 255 kJ/周期'), singleInletTurbineText);

st().setGeneratorTuneConfig(turbineId, { enabled: true, tunerMachinery: 0, installerLit: false });
st().solve();
const tunedSingleInletTurbineText = visibleText(documentFor(turbineEdge));
check('单入口调校先封顶425W再乘稳态长期平均倍率',
  tunedSingleInletTurbineText.includes('长期平均发电功率 = min（425 W')
  && tunedSingleInletTurbineText.includes(`= 425 W/台 × ${m0TunePercent}`)
  && tunedSingleInletTurbineText.includes('= 634.016393 W/台 × 1 台 × 600 秒 ÷ 1000')
  && tunedSingleInletTurbineText.includes('= 380.409836 kJ/周期'), tunedSingleInletTurbineText);

// 自动数量且没有可用求解结果时，不能使用旧运行规模。
st().setProcessCount(turbineId, undefined);
useStore.setState({ solveTrace: EMPTY_SOLVER_TRACE });
const unresolvedTurbineText = visibleText(documentFor(turbineEdge));
check('蒸汽涡轮实际运行规模待求时不伪造周期发电量',
  !unresolvedTurbineText.includes('周期发电量 = 单台发电功率')
  && unresolvedTurbineText.includes('周期发电量暂时待求'), unresolvedTurbineText);

console.log(failures === 0 ? '\n玩家公式文档检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
