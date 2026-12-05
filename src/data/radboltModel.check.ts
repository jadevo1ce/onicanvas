// 辐射粒子/钻石压机回归：pnpm exec tsx src/data/radboltModel.check.ts
import { flowDisplayValue, flowLabel, flowUnitLabel, nameOf } from './database';
import { library } from './library';
import { processById, processesConsuming, processesProducing, type ProcPort } from './processes';
import {
  DIAMOND_PRESS_PROCESS_ID,
  DIAMOND_PRESS_RADBOLTS,
  HIGH_ENERGY_PARTICLE_ID,
  MANUAL_RADBOLT_ACTIVE_RADIATION_RADS_PER_CYCLE,
  MANUAL_RADBOLT_ACTIVE_RADIATION_RADIUS_CELLS,
  MANUAL_RADBOLT_ENRICHED_RECIPE_ID,
  MANUAL_RADBOLT_GENERATOR_ID,
  MANUAL_RADBOLT_HEAT_KDTU_PER_S,
  MANUAL_RADBOLT_POWER_W,
  MANUAL_RADBOLT_URANIUM_RECIPE_ID,
  RADBOLT_GENERATOR_PROCESS_ID,
  diamondPressPorts,
  manualRadboltParticlePort,
  manualRadboltRecipeSpec,
  radboltCountToInternalRate,
  radboltGeneratorPorts,
  radboltGeneratorPowerW,
  radboltsPerCycleFromRadiation,
} from './radboltModel';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const near = (a: number, b: number, tol = 0.001) => Math.abs(a - b) <= tol;
const rateOf = (ports: ProcPort[] | undefined, materialId: string): number => ports?.find((p) => p.materialId === materialId)?.rate ?? 0;

check('辐射粒子名称来自物质表', nameOf(HIGH_ENERGY_PARTICLE_ID) === '辐射粒子', `got ${nameOf(HIGH_ENERGY_PARTICLE_ID)}`);
check('辐射粒子进入候选库', !!library.materials[HIGH_ENERGY_PARTICLE_ID]);
check('辐射粒子单位 = 个/周期', flowUnitLabel(HIGH_ENERGY_PARTICLE_ID) === '个/周期', `got ${flowUnitLabel(HIGH_ENERGY_PARTICLE_ID)}`);
check('21 个/周期 count roundtrip', flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, radboltCountToInternalRate(21)) === 21);
check('辐射显示标签', flowLabel(HIGH_ENERGY_PARTICLE_ID, radboltCountToInternalRate(21)) === '21 个/周期');

check('发生器浮点累计 rads/10: 218 -> 21.8', near(radboltsPerCycleFromRadiation(218), 21.8));
check('发生器浮点累计 rads/10: 200 -> 20', near(radboltsPerCycleFromRadiation(200), 20));
check('发生器浮点累计 rads/10: 4000 -> 400', near(radboltsPerCycleFromRadiation(4000), 400));
check('发生器辐射输入不封顶: 12345 -> 1234.5', near(radboltsPerCycleFromRadiation(12345), 1234.5));
check('发生器零辐射时不耗电', radboltGeneratorPowerW(0) === 0);
check('发生器低辐射时最低耗电 60W', radboltGeneratorPowerW(1) === 60);
check('发生器 218 rads/周期耗电约 103.913W', near(radboltGeneratorPowerW(218), (218 / 600) * 286));
check('发生器高辐射时最高耗电 480W', radboltGeneratorPowerW(4000) === 480);
{
  const ports = radboltGeneratorPorts({ radiationRadsPerCycle: 218 });
  check('发生器无物质输入', ports.inputs.length === 0);
  check('发生器输出辐射粒子 21.8 个/周期', flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, rateOf(ports.outputs, HIGH_ENERGY_PARTICLE_ID)) === 21.8);
  check('发生器元数据记录动态耗电', near(ports.meta.powerW, (218 / 600) * 286));
}

const gen = processById.get(RADBOLT_GENERATOR_PROCESS_ID);
check('辐射粒子发生器过程已注册', !!gen);
check('发生器过程默认输出 400 个/周期', flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, rateOf(gen?.outputs, HIGH_ENERGY_PARTICLE_ID)) === 400);

const manualCases = [
  {
    recipeId: MANUAL_RADBOLT_URANIUM_RECIPE_ID,
    fuelId: 'UraniumOre',
    depletedKg: 0.5,
    radboltsPerBatch: 5,
    radboltsPerCycle: 75,
    generatorsPerPress: 100,
  },
  {
    recipeId: MANUAL_RADBOLT_ENRICHED_RECIPE_ID,
    fuelId: 'EnrichedUranium',
    depletedKg: 0.8,
    radboltsPerBatch: 25,
    radboltsPerCycle: 375,
    generatorsPerPress: 20,
  },
] as const;

for (const c of manualCases) {
  const spec = manualRadboltRecipeSpec(c.recipeId);
  const particle = manualRadboltParticlePort(c.recipeId);
  const processId = `cr:${c.recipeId}`;
  const proc = processById.get(processId);
  check(`${c.fuelId} 人力配方元数据完整`, !!spec
    && spec.fuelMaterialId === c.fuelId
    && spec.depletedUraniumKg === c.depletedKg
    && spec.radbolts === c.radboltsPerBatch
    && spec.seconds === 40);
  check(`${c.fuelId} 人力配方辐射粒子产率=${c.radboltsPerCycle}个/周期`, !!particle
    && flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, particle.rate) === c.radboltsPerCycle,
  `got ${particle ? flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, particle.rate) : 'missing'}`);
  check(`${c.fuelId} 人力发生器过程已注册并保留普通质量产物`, !!proc
    && proc.entityId === MANUAL_RADBOLT_GENERATOR_ID
    && near(rateOf(proc.inputs, c.fuelId), 25)
    && near(rateOf(proc.outputs, 'DepletedUranium'), (c.depletedKg * 1000) / 40));
  check(`${c.fuelId} 人力发生器过程补入辐射粒子输出`, !!proc
    && flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, rateOf(proc.outputs, HIGH_ENERGY_PARTICLE_ID)) === c.radboltsPerCycle);
  check(`${c.fuelId} 人力发生器不耗电且不产热`, !!proc
    && (proc.powerConsumed ?? MANUAL_RADBOLT_POWER_W) === 0
    && rateOf(proc.outputs, 'Heat') === MANUAL_RADBOLT_HEAT_KDTU_PER_S);
  check(`${c.fuelId} 人力发生器说明记录基础效率与环境辐射`, !!proc
    && (proc.note ?? '').includes('100% 工作效率')
    && (proc.note ?? '').includes(`${MANUAL_RADBOLT_ACTIVE_RADIATION_RADS_PER_CYCLE} rads/周期`)
    && (proc.note ?? '').includes(`半径 ${MANUAL_RADBOLT_ACTIVE_RADIATION_RADIUS_CELLS} 格`));
}
check('未知配方不会伪造人力辐射粒子输出', manualRadboltParticlePort('not-a-manual-radbolt-recipe') == null);

const pressPorts = diamondPressPorts();
check('钻石压机 100kg 精炼碳 /80s = 1250g/s', near(rateOf(pressPorts.inputs, 'RefinedCarbon'), 1250), `got ${rateOf(pressPorts.inputs, 'RefinedCarbon')}`);
check('钻石压机 100kg 钻石 /80s = 1250g/s', near(rateOf(pressPorts.outputs, 'Diamond'), 1250), `got ${rateOf(pressPorts.outputs, 'Diamond')}`);
check(`钻石压机 ${DIAMOND_PRESS_RADBOLTS} 粒/80s = 7500 个/周期`, flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, rateOf(pressPorts.inputs, HIGH_ENERGY_PARTICLE_ID)) === 7500);

const press = processById.get(DIAMOND_PRESS_PROCESS_ID);
check('钻石压机过程已注册', !!press);
check('钻石压机过程消耗辐射粒子', flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, rateOf(press?.inputs, HIGH_ENERGY_PARTICLE_ID)) === 7500);
check('钻石压机过程不接入 Power', !press?.inputs.some((p) => p.materialId === 'Power'));
check('普通 Power 去处不包含发生器/钻石压机', !processesConsuming('Power').some((p) => p.id === RADBOLT_GENERATOR_PROCESS_ID || p.id === DIAMOND_PRESS_PROCESS_ID));
check('辐射粒子来源包含发生器', processesProducing(HIGH_ENERGY_PARTICLE_ID).some((p) => p.id === RADBOLT_GENERATOR_PROCESS_ID));
check('辐射粒子来源包含人力发生器两种配方', manualCases.every((c) =>
  processesProducing(HIGH_ENERGY_PARTICLE_ID).some((p) => p.id === `cr:${c.recipeId}`)));
check('辐射粒子去处包含钻石压机', processesConsuming(HIGH_ENERGY_PARTICLE_ID).some((p) => p.id === DIAMOND_PRESS_PROCESS_ID));

{
  const { useStore } = await import('../store');
  const st = () => useStore.getState();
  useStore.setState({ nodes: [], edges: [], balance: [] as any[] });
  const genId = st().addProcessNode(RADBOLT_GENERATOR_PROCESS_ID, { x: 0, y: 0 });
  const genNode = () => st().nodes.find((n: any) => n.id === genId)!;
  const hepFlow = () => flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, st().balance.find((b: any) => b.materialId === HIGH_ENERGY_PARTICLE_ID)?.flow ?? 0);
  check('发生器落子默认钉 1 台', (genNode().data as any).count === 1 && (genNode().data as any).pinned === true);
  check('发生器落子默认产出 400 个/周期', hepFlow() === 400, `got ${hepFlow()}`);
  st().setRadboltGeneratorConfig(genId, { radiationRadsPerCycle: 218 });
  check('发生器改 218 rads/周期后产出 21.8 个/周期', hepFlow() === 21.8, `got ${hepFlow()}`);
  st().setRadboltGeneratorConfig(genId, { radiationRadsPerCycle: 12345 });
  check('发生器可输入超过 5000 rads/周期', hepFlow() === 1234.5, `got ${hepFlow()}`);

  const pressId = st().addProcessNode(DIAMOND_PRESS_PROCESS_ID, { x: 500, y: 0 });
  st().addRecipeToProcess(pressId, DIAMOND_PRESS_PROCESS_ID);
  const hepEdge = st().edges.find((e: any) => {
    const source = st().nodes.find((n: any) => n.id === e.source);
    return e.target === pressId && source?.data?.kind === 'material' && source.data.materialId === HIGH_ENERGY_PARTICLE_ID;
  });
  check('钻石压机配方落子会生成辐射粒子输入边', !!hepEdge);
  const pressRadbolts = flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, (hepEdge?.data as any)?.rate ?? 0);
  check('钻石压机默认M20辐射粒子输入边 = 22500 个/周期·台', pressRadbolts === 22500, `got ${pressRadbolts}`);
}

// 真实计算图：一台满载钻石压机需要 7500 粒/周期，反推基础效率的人力发生器工作负载。
for (const c of manualCases) {
  const { useStore } = await import('../store');
  const st = () => useStore.getState();
  st().resetCanvas();
  const manualProcessId = `cr:${c.recipeId}`;
  const manualId = st().addProcessNode(manualProcessId, { x: 0, y: 0 });
  st().addRecipeToProcess(manualId, manualProcessId);
  const pressId = st().addProcessNode(DIAMOND_PRESS_PROCESS_ID, { x: 700, y: 0 });
  st().addRecipeToProcess(pressId, DIAMOND_PRESS_PROCESS_ID);
  const materialIdOf = (nodeId: string) => {
    const node = st().nodes.find((n: any) => n.id === nodeId);
    return node?.data?.kind === 'material' ? node.data.materialId : undefined;
  };
  const manualHepEdge = st().edges.find((e: any) => e.source === manualId && materialIdOf(e.target) === HIGH_ENERGY_PARTICLE_ID);
  const pressHepEdge = st().edges.find((e: any) => e.target === pressId && materialIdOf(e.source) === HIGH_ENERGY_PARTICLE_ID);
  check(`${c.fuelId} 人力发生器落图生成辐射粒子输出边`, !!manualHepEdge);
  const manualRadbolts = flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, (manualHepEdge?.data as any)?.rate ?? 0);
  check(`${c.fuelId} 人力发生器默认M20输出边=${c.radboltsPerCycle * 3}个/周期·台`,
    manualRadbolts === c.radboltsPerCycle * 3, `got ${manualRadbolts}`);
  if (manualHepEdge && pressHepEdge) st().mergeMaterialNodes(manualHepEdge.target, pressHepEdge.source);
  st().setProcessCount(pressId, 1);
  const manualNode = st().nodes.find((n: any) => n.id === manualId);
  check(`${c.fuelId} 人力发生器连接一台钻石压机反推=${c.generatorsPerPress}台基础工作负载`,
    near((manualNode?.data as any)?.count ?? NaN, c.generatorsPerPress, 0.001),
  `got ${(manualNode?.data as any)?.count}`);
}

console.log(fails === 0 ? '\n辐射粒子模型 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
