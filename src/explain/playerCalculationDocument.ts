import type { Edge, Node } from '@xyflow/react';
import {
  cycleToGs,
  critterFoodCalculations,
  critters,
  foodCaloriesPerKgOf,
  flowDisplayValue,
  flowLabel,
  flowUnitWord,
  nameOf,
} from '../data/database';
import {
  critterPorts,
  critterTurnoverCalculation,
  happinessBracket,
} from '../data/critterModel';
import { averageHappiness, happinessCycleDurationSeconds } from '../data/critterHappinessCycle';
import {
  STEAM_TURBINE,
  specificHeatCapacityOf,
  steamTurbineNodePorts,
  temperatureChangeNodePorts,
} from '../data/heatModel';
import { processPowerProfile } from '../data/powerModel';
import { localizedIndeterminateReason } from '../i18n/solverStatus';
import { generatorTuneStats } from '../data/generatorTuneModel';
import { isServiceVisitProcess, processById, processScaleUnitLabel, type Process } from '../data/processes';
import type { SolverTrace } from '../store';
import type {
  AppNodeData,
  CritterConfig,
  MaterialNodeData,
  ProcessNodeData,
} from '../types';
import {
  buildEdgeCertificate,
  locateGraphAtPath,
  type EdgeCertificate,
  type EdgeCertificateError,
  type EdgeInspectionRef,
} from './edgeCertificate';

export type PlayerCalculationStatus = 'complete' | 'needs-input' | 'explanation-only';
export type PlayerCalculationCoverage = 'full-derivation' | 'final-scaling-only' | 'relationship-only';
export type PlayerFactSource = '游戏数据' | '当前设置' | '计算图求解' | '模型处理' | '机制说明';

export type PlayerCalculationFact = {
  label: string;
  value: string;
  source: PlayerFactSource;
  note?: string;
  status?: 'known' | 'missing';
};

export type PlayerCalculationEquation = {
  symbolic: string;
  substitution?: string;
  result?: string;
  resultTone?: 'positive' | 'warning' | 'muted';
};

export type PlayerDerivationStep = {
  /** 稳定语义键只供反馈定位，不得渲染给玩家。 */
  key: string;
  title: string;
  equation?: PlayerCalculationEquation;
  explanation?: string;
  factors?: PlayerCalculationFact[];
  children?: PlayerDerivationStep[];
};

export type PlayerCalculationDocument = {
  schemaVersion: 1;
  eyebrow: string;
  title: string;
  route: string[];
  status: PlayerCalculationStatus;
  coverage: PlayerCalculationCoverage;
  summary: string;
  mainStep?: PlayerDerivationStep;
  explanation: string[];
  missingInputs: string[];
  conditions: string[];
  caveats: string[];
};

type BuildInput = {
  certificate: EdgeCertificate;
  edge: Edge;
  sourceNode: Node<AppNodeData>;
  targetNode: Node<AppNodeData>;
  solveTrace?: SolverTrace;
  graphNodes?: readonly Node<AppNodeData>[];
  graphEdges?: readonly Edge[];
};

type ProcessMaterialContext = {
  processNode: Node<AppNodeData>;
  materialNode: Node<AppNodeData>;
  process: ProcessNodeData;
  material: MaterialNodeData;
  direction: 'input' | 'output';
};

type SpecializedDerivation = {
  coverage: PlayerCalculationCoverage;
  children: PlayerDerivationStep[];
  explanation: string[];
  conditions: string[];
  caveats: string[];
  /** 用于总量代入式的未显示舍入单位量；最终边标签仍沿用统一单位格式。 */
  unitRateExpression?: string;
};

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function formatNumber(value: number, maximumFractionDigits = 6): string {
  return new Intl.NumberFormat('zh-CN', {
    maximumFractionDigits,
    useGrouping: false,
  }).format(Object.is(value, -0) ? 0 : value);
}

function formatPercent(value: number): string {
  return `${formatNumber(value * 100, 2)}%`;
}

function processMaterialContext(
  edge: Edge,
  source: Node<AppNodeData>,
  target: Node<AppNodeData>,
): ProcessMaterialContext | null {
  if (source.data.kind === 'material' && target.data.kind === 'process' && edge.source === source.id && edge.target === target.id) {
    return {
      processNode: target,
      materialNode: source,
      process: target.data as ProcessNodeData,
      material: source.data as MaterialNodeData,
      direction: 'input',
    };
  }
  if (source.data.kind === 'process' && target.data.kind === 'material' && edge.source === source.id && edge.target === target.id) {
    return {
      processNode: source,
      materialNode: target,
      process: source.data as ProcessNodeData,
      material: target.data as MaterialNodeData,
      direction: 'output',
    };
  }
  return null;
}

function routeOf(sourceName: string, targetName: string): string[] {
  return [sourceName, targetName];
}

function entitySubject(process: Process | undefined, fallback: string): string {
  const name = process?.entityName ?? fallback;
  return process?.kind === 'critter' ? name.replace(/养殖$/, '') : name;
}

function recipeLedgerStep(
  input: BuildInput,
  context: ProcessMaterialContext,
  process: Process | undefined,
  unitLabel: string,
): PlayerDerivationStep | null {
  const nodes = input.graphNodes ?? [input.sourceNode, input.targetNode];
  const edges = input.graphEdges ?? [input.edge];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const inputs: Array<{ name: string; value: string }> = [];
  const outputs: Array<{ name: string; value: string }> = [];

  for (const edge of edges) {
    if (edge.source !== context.processNode.id && edge.target !== context.processNode.id) continue;
    const data = (edge.data && typeof edge.data === 'object') ? edge.data as Record<string, unknown> : {};
    if (data.pending || data.thermalPending || data.fold || data.logistics || data.pool) continue;
    const rate = data.rate;
    if (!finite(rate) || rate < 0) continue;
    const otherId = edge.source === context.processNode.id ? edge.target : edge.source;
    const other = nodeById.get(otherId);
    if (!other || other.data.kind !== 'material') continue;
    const materialId = (other.data as MaterialNodeData).materialId;
    const row = {
      name: nameOf(materialId),
      value: isServiceVisitProcess(process)
        ? `${flowDisplayValue(materialId, rate)} ${flowUnitWord(materialId)}/人次`
        : flowLabel(materialId, rate, `·${unitLabel}`),
    };
    if (edge.target === context.processNode.id) inputs.push(row);
    else outputs.push(row);
  }
  if (inputs.length === 0 && outputs.length === 0) return null;

  return {
    key: 'process.recipe-ledger',
    title: '当前单位过程的物质账',
    equation: {
      symbolic: `${inputs.length ? inputs.map((row) => row.name).join(' + ') : '无物质输入'} → ${outputs.length ? outputs.map((row) => row.name).join(' + ') : '无物质输出'}`,
      substitution: `${inputs.length ? inputs.map((row) => row.value).join(' + ') : '无物质输入'} → ${outputs.length ? outputs.map((row) => row.value).join(' + ') : '无物质输出'}`,
    },
    explanation: '这里直接汇总当前计算图中连接到该过程的有效端口；所有输入和输出共享同一个运行规模，可用于交叉核对物质账。',
    ...(process ? {
      factors: [{
        label: '当前配方',
        value: process.name,
        source: '游戏数据' as const,
      }],
    } : {}),
  };
}

function critterConditions(
  config: CritterConfig,
  critterName: string,
  foodName?: string,
  babyFraction?: number,
  eggFraction?: number,
): string[] {
  const replenish = config.replenish === 'baby' ? '补充幼崽'
    : config.replenish === 'egg' ? (config.incubator ? '补充蛋，并使用孵化器摇篮曲' : '补充蛋，自然孵化')
      : '补充成年个体';
  return [
    `${critterName}为${config.tame ? '驯化' : '野生'}状态，当前${config.fed ? '已喂食' : '未喂食'}。`,
    config.happinessMode === 'cycle'
      ? `幸福度每 ${formatNumber(happinessCycleDurationSeconds(config), 2)} 秒循环变化，时间加权均值为 ${formatNumber(averageHappiness(config), 2)}。`
      : `幸福度 ${formatNumber(config.happiness, 2)}，属于“${happinessBracket(config.happiness)}”状态。`,
    `${replenish}${babyFraction != null ? `；幼崽占总数 ${formatPercent(babyFraction)}` : ''}${eggFraction != null && eggFraction > 0 ? `，蛋占总数 ${formatPercent(eggFraction)}` : ''}。`,
    ...(foodName ? [`当前审查的食物是${foodName}。`] : []),
  ];
}

function buildCritterDeathDropDerivation(
  process: Process,
  config: CritterConfig,
  materialId: string,
  direction: 'input' | 'output',
): SpecializedDerivation | null {
  if (direction !== 'output') return null;
  const critter = critters.find((candidate) => candidate.id === process.entityId);
  if (!critter) return null;

  const turnover = critterTurnoverCalculation(process.entityId, config);
  const drop = turnover.drops.find((candidate) => candidate.outputMaterialId === materialId);
  if (!drop || turnover.deathsPerCycle <= 0) return null;

  const lifecycle = turnover.lifecycle;
  const critterName = critter.name ?? nameOf(process.entityId);
  const materialName = nameOf(materialId);
  const originalDropName = nameOf(drop.dropMaterialId);
  const deathWord = turnover.cause === 'early-cull' ? '处死'
    : turnover.cause === 'starvation' ? '饿死'
      : '老死';
  const preciseMass = `${formatNumber(drop.outputKgPerCycle, 9)} kg/周期·只`;
  const edgeDisplay = flowLabel(materialId, cycleToGs(drop.outputKgPerCycle), '·只');
  const caloriesPerKg = drop.asLive ? undefined : foodCaloriesPerKgOf(materialId);
  const exactEnergy = caloriesPerKg == null ? undefined : drop.outputKgPerCycle * caloriesPerKg;

  const children: PlayerDerivationStep[] = [];
  if (turnover.cause === 'starvation') {
    children.push({
      key: 'critter.turnover.starvation-window',
      title: '未喂食时的成年存活期',
      equation: {
        symbolic: '自然成年存活期 = min（成年寿命，卡路里耗尽时间 + 饿死倒计时）',
        substitution: `= min（${formatNumber(lifecycle.adultCycles)}，${formatNumber(lifecycle.adultDepleteCycles, 6)} + ${formatNumber(lifecycle.starveTimerCycles)}）周期`,
        result: `= ${formatNumber(lifecycle.naturalAdultLifeCycles, 6)} 周期`,
      },
      explanation: '驯化小动物未喂食时会先消耗继承的卡路里，耗尽后再进入饿死倒计时；若自然寿命先到，则仍按老死处理。',
      factors: [
        { label: '成年时继承的卡路里', value: `${formatNumber(lifecycle.adultEntryCaloriesKcal, 3)} kcal`, source: '模型处理' },
        { label: '饿死倒计时', value: `${formatNumber(lifecycle.starveTimerCycles)} 周期`, source: '机制说明' },
      ],
    });
  }
  if (turnover.cause === 'early-cull') {
    children.push({
      key: 'critter.turnover.cull-window',
      title: '提前处死截断成年阶段',
      equation: {
        symbolic: '实际成年阶段 = min（自然成年存活期，设定的处死年龄）',
        substitution: `= min（${formatNumber(lifecycle.naturalAdultLifeCycles, 6)}，${formatNumber(config.cullAtCycles ?? 0, 6)}）周期`,
        result: `= ${formatNumber(lifecycle.adultLifeCycles, 6)} 周期`,
      },
      explanation: '处死年龄从成年开始计；若栏内包含幼崽，幼体阶段仍会另外占栏。',
      factors: [{ label: '处死年龄', value: `${formatNumber(config.cullAtCycles ?? 0, 6)} 个成年周期`, source: '当前设置' }],
    });
  }

  children.push({
    key: 'critter.turnover.occupancy',
    title: '每只小动物的完整换代周期',
    equation: {
      symbolic: '完整换代周期 = 蛋阶段 + 幼体阶段 + 实际成年阶段',
      substitution: `= ${formatNumber(lifecycle.eggResidenceCycles, 6)} + ${formatNumber(lifecycle.babyResidenceCycles, 6)} + ${formatNumber(lifecycle.adultLifeCycles, 6)} 周期`,
      result: `= ${formatNumber(lifecycle.lifeCycles, 6)} 周期`,
    },
    explanation: config.replenish === 'adult'
      ? `当前补充成年${critterName}，幼体在栏外成长，因此这里只计算成年阶段。`
      : config.replenish === 'egg'
        ? '当前从蛋开始补充，孵化、幼体成长与成年阶段共同构成卡片数量；蛋期不消耗资源、不产生资源，也不繁殖。'
        : '当前从幼崽开始补充，幼体成长阶段与成年阶段共同构成卡片数量。',
    factors: [
      { label: '完整寿命', value: `${formatNumber(lifecycle.maxAgeCycles)} 周期`, source: '游戏数据' },
      { label: '基础孵化周期', value: `${formatNumber(lifecycle.baseIncubationCycles)} 周期`, source: '游戏数据' },
      ...(config.replenish === 'egg' ? [{
        label: '当前孵化方式',
        value: config.incubator ? `孵化器摇篮曲 ×${lifecycle.incubationMultiplier}` : '自然孵化',
        source: '当前设置' as const,
      }] : []),
      { label: '幼体成长阶段', value: `${formatNumber(lifecycle.babyGrowthCycles)} 周期`, source: '游戏数据' },
      { label: '补充方式', value: config.replenish === 'adult' ? '成年' : config.replenish === 'baby' ? '幼崽' : '蛋', source: '当前设置' },
    ],
  }, {
    key: 'critter.turnover.rate',
    title: '稳定种群的换代频率',
    equation: {
      symbolic: '每只每周期换代频率 = 1 ÷ 完整换代周期',
      substitution: `= 1 ÷ ${formatNumber(lifecycle.lifeCycles, 6)}`,
      result: `= ${formatNumber(turnover.deathsPerCycle, 9)} 次/周期·只`,
    },
    explanation: `稳态下，每个栏位平均每 ${formatNumber(lifecycle.lifeCycles, 6)} 周期经历一次${deathWord}并由下一只补上。`,
  });

  if (drop.asLive) {
    children.push({
      key: 'critter.turnover.live-output',
      title: `${materialName}的活取数量`,
      equation: {
        symbolic: '活体产出 = 换代频率 × 每次转出 1 只（条）',
        substitution: `= ${formatNumber(turnover.deathsPerCycle, 9)} × 1`,
        result: `= ${edgeDisplay}`,
      },
      explanation: `当前选择在${deathWord}前活取；计算图按活体数量显示。其内部计数质量只用于守恒，不是每只的肉量。`,
      factors: [{ label: `屠宰后的${originalDropName}掉落`, value: `${formatNumber(drop.dropKgPerDeath)} kg/只`, source: '游戏数据' }],
    });
  } else {
    children.push({
      key: 'critter.turnover.drop-mass',
      title: `${materialName}的质量产出`,
      equation: {
        symbolic: `每只${materialName}质量产出 = 换代频率 × 每次${deathWord}掉落量`,
        substitution: `= ${formatNumber(turnover.deathsPerCycle, 9)} × ${formatNumber(drop.dropKgPerDeath)} kg`,
        result: `= ${preciseMass}`,
      },
      factors: [{ label: `每只${critterName}${deathWord}掉落`, value: `${formatNumber(drop.dropKgPerDeath)} kg ${materialName}`, source: '游戏数据' }],
    });
  }

  if (caloriesPerKg != null && exactEnergy != null) {
    children.push({
      key: 'critter.turnover.food-energy',
      title: '边标签的食物热量',
      equation: {
        symbolic: `${materialName}热量 = ${materialName}质量 × 热量密度`,
        substitution: `= ${formatNumber(drop.outputKgPerCycle, 9)} kg/周期·只 × ${formatNumber(caloriesPerKg)} kcal/kg`,
        result: `= ${formatNumber(exactEnergy, 9)} kcal/周期·只 ≈ ${edgeDisplay}`,
      },
      explanation: `模型内部仍保存${materialName}的质量流；因为它是食物，边标签才换算为 kcal 并取整。${edgeDisplay}不是独立写入的产量常量。`,
      factors: [{ label: `${materialName}热量密度`, value: `${formatNumber(caloriesPerKg)} kcal/kg`, source: '游戏数据' }],
    });
  }

  return {
    coverage: 'full-derivation',
    children,
    explanation: [
      `${materialName}不是按固定周期连续生成，而是把稳定种群中的${deathWord}掉落摊到每个栏位、每个周期。`,
    ],
    conditions: [
      ...critterConditions(
        config,
        critterName,
        undefined,
        lifecycle.lifeCycles > 0 ? lifecycle.babyResidenceCycles / lifecycle.lifeCycles : 0,
        lifecycle.lifeCycles > 0 ? lifecycle.eggResidenceCycles / lifecycle.lifeCycles : 0,
      ),
      `本次按“${deathWord}”计算换代；每次换代都会立即补入下一只，以保持种群规模稳定。`,
      ...(config.replenish === 'egg' && lifecycle.hasEggStage
        ? [`蛋的孵化阶段为 ${formatNumber(lifecycle.eggResidenceCycles, 6)} 周期，并计入完整换代分母；孵化越慢，单位总数中的成年占比与换代产率越低。`]
        : []),
    ],
    caveats: [
      ...(exactEnergy != null ? [`边标签把 ${formatNumber(exactEnergy, 9)} kcal/周期·只显示为 ${edgeDisplay}；求解时仍使用未显示舍入的质量流。`] : []),
      '这是稳定种群的长期平均值；刚开场、断代或补充不及时的瞬态过程不在本公式内。',
      '内置数据目前没有统一记录对应的游戏构建版本与 DLC 范围，因此寿命、掉落量与热量密度仍需社区按目标版本交叉核验。',
    ],
    unitRateExpression: exactEnergy != null
      ? `${formatNumber(exactEnergy, 9)} kcal/周期·只（边标签显示 ${edgeDisplay}）`
      : drop.asLive
        ? `${formatNumber(turnover.deathsPerCycle, 9)} 只（条）/周期·只`
        : preciseMass,
  };
}

function buildCritterFoodDerivation(
  process: Process,
  config: CritterConfig,
  materialId: string,
  direction: 'input' | 'output',
): SpecializedDerivation | null {
  // 食物输入边以 kcal/周期展示，而食谱表记录的是 kg/周期；在热量密度换算
  // 也进入同一结构化单位系统前，只对产物边承诺完整推导，避免混用单位。
  if (direction !== 'output') return null;
  const critter = critters.find((candidate) => candidate.id === process.entityId);
  if (!critter || !config.fed) return null;
  const ports = critterPorts(process.entityId, config);
  if (ports.meta.multiFood) return null;
  const foodId = process.inputs.find((port) => port.materialId !== 'Heat')?.materialId
    ?? ports.meta.foodPorts[0]?.foodId;
  const calculation = critterFoodCalculations(critter).find((row) => (
    row.food === foodId
    && row.product === materialId
  ));
  if (!calculation) return null;

  const critterName = critter.name ?? nameOf(process.entityId);
  const foodName = nameOf(calculation.food);
  const materialName = nameOf(materialId);
  const unitWord = 'kg/周期·只';
  const metabolism = ports.meta.metabolismMul;
  const babyFraction = ports.meta.babyFrac;
  const adultFraction = ports.meta.popAdultsPerCount;
  const eggFraction = ports.meta.popEggsPerCount;
  const effectiveMetabolism = ports.meta.feedMul;
  const currentUnitAmount = calculation.produceKg * effectiveMetabolism;
  const exactUnitAmount = calculation.unroundedProduceKg * effectiveMetabolism;
  const roundingDifference = currentUnitAmount - exactUnitAmount;

  const calorieStep: PlayerDerivationStep = {
    key: 'critter.food.base-consumption',
    title: `${foodName}的基础进食量`,
    equation: {
      symbolic: '基础进食量 = 每周期基础卡路里消耗 ÷ 食物热量密度',
      substitution: `= ${formatNumber(calculation.baseCaloriesPerCycleKcal)} kcal/周期 ÷ ${formatNumber(calculation.foodCaloriesPerKgKcal)} kcal/kg`,
      result: `≈ ${formatNumber(calculation.eatKg, 2)} kg/周期·只`,
    },
    factors: [
      {
        label: '基础卡路里消耗',
        value: `${formatNumber(calculation.baseCaloriesPerCycleKcal)} kcal/周期`,
        source: '游戏数据',
      },
      {
        label: `${foodName}热量密度`,
        value: `${formatNumber(calculation.foodCaloriesPerKgKcal)} kcal/kg`,
        source: '游戏数据',
      },
      {
        label: '未舍入进食量',
        value: `${formatNumber(calculation.unroundedEatKg, 9)} kg/周期·只`,
        source: '模型处理',
        note: '取整规则：保留两位小数。',
      },
    ],
  };

  const statusStep: PlayerDerivationStep = {
    key: 'critter.food.effective-metabolism',
    title: '当前状态的有效代谢倍率',
    equation: {
      symbolic: '有效代谢倍率 = 状态代谢倍率 ×（成年占比 + 10% × 幼崽占比）',
      substitution: `= ${formatNumber(metabolism, 4)} ×（${formatPercent(adultFraction)} + 10% × ${formatPercent(babyFraction)}）`,
      result: `= ${formatPercent(effectiveMetabolism)}`,
    },
    explanation: '野生、郁闷等状态会改变代谢；幼崽按成年体 10% 的进食和消化产出计入，蛋阶段按 0% 计入。',
    factors: [
      { label: '状态代谢倍率', value: formatPercent(metabolism), source: '当前设置' },
      { label: '成年占总数', value: formatPercent(adultFraction), source: '模型处理' },
      { label: '幼崽占总数', value: formatPercent(babyFraction), source: '模型处理' },
      { label: '蛋占总数', value: formatPercent(eggFraction), source: '模型处理' },
    ],
  };

  const children: PlayerDerivationStep[] = [calorieStep, {
    key: 'critter.food.base-output',
    title: `${materialName}的基础产量`,
    equation: {
      symbolic: `基础${materialName}产量 = 基础进食量 × 食谱转化率`,
      substitution: `= ${formatNumber(calculation.eatKg, 2)} kg/周期·只 × ${formatNumber(calculation.conversionRate)} kg/kg`,
      result: `≈ ${formatNumber(calculation.produceKg, 2)} ${unitWord}`,
    },
    factors: [{
      label: '食谱转化率',
      value: `${formatNumber(calculation.conversionRate)} kg/kg`,
      source: '游戏数据',
    }],
  }];
  children.push(statusStep, {
    key: 'critter.food.current-unit-result',
    title: `当前每只${materialName}产量`,
    equation: {
      symbolic: '当前每只产量 = 基础量 × 有效代谢倍率',
      substitution: `= ${formatNumber(calculation.produceKg, 2)} × ${formatPercent(effectiveMetabolism)}`,
      result: `= ${formatNumber(currentUnitAmount, 4)} ${unitWord}`,
    },
  });

  return {
    coverage: 'full-derivation',
    children,
    explanation: [
      `${critterName}的消化产物先由基础卡路里消耗换算进食量，再按食谱转化率得到基础产量，最后由当前状态与年龄结构缩放。`,
    ],
    conditions: critterConditions(config, critterName, foodName, babyFraction, eggFraction),
    caveats: [
      `当前模型会先把基础进食量保留两位，再按转化率计算，并把基础产量保留两位。若全程使用未舍入值，本项约为 ${formatNumber(exactUnitAmount, 6)} ${unitWord}；当前模型结果相差 ${formatNumber(roundingDifference, 6)} ${unitWord}。`,
      '内置数据目前没有统一记录对应的游戏构建版本与 DLC 范围，因此基础值仍需社区按目标版本交叉核验。',
    ],
  };
}

function buildSteamTurbineDerivation(processData: ProcessNodeData, actualScale?: number): SpecializedDerivation {
  const ports = steamTurbineNodePorts(processData.steamTurbine);
  const stats = ports.meta.turbine;
  const processDefinition = processById.get(processData.processId);
  const finalPowerW = processDefinition
    ? processPowerProfile(processDefinition, processData).generatedW
    : stats.powerW;
  const tune = generatorTuneStats(processData.generatorTune);
  const isTuned = tune.enabled;
  const steamShc = specificHeatCapacityOf(STEAM_TURBINE.steamMaterialId);
  const deltaC = Math.max(0, stats.steamTempC - STEAM_TURBINE.outputWaterTempC);
  const basePowerCapW = stats.openInlets === 1 ? STEAM_TURBINE.maxPowerW / 2 : STEAM_TURBINE.maxPowerW;
  const cycleEnergyKJ = actualScale == null ? undefined : finalPowerW * actualScale * 600 / 1000;
  return {
    coverage: 'full-derivation',
    children: [
      {
        key: 'steam-turbine.steam-flow',
        title: '每台蒸汽处理量',
        equation: {
          symbolic: '蒸汽流量 = 开启进气口数量 × 每口蒸汽流量',
          substitution: `= ${stats.openInlets} × ${STEAM_TURBINE.steamFlowKgSPerInlet} kg/s`,
          result: `= ${formatNumber(stats.steamFlowKgS)} kg/s`,
        },
        factors: [
          { label: '开启进气口', value: `${stats.openInlets} 个`, source: '当前设置' },
          { label: '每口流量', value: `${STEAM_TURBINE.steamFlowKgSPerInlet} kg/s`, source: '机制说明' },
        ],
      },
      {
        key: 'steam-turbine.absorbed-heat',
        title: '蒸汽降温释放的热量',
        equation: {
          symbolic: '吸收热量 = 蒸汽流量 × 蒸汽比热容 ×（蒸汽温度 − 95°C）',
          substitution: `= ${formatNumber(stats.steamFlowKgS)} × ${formatNumber(steamShc)} ×（${formatNumber(stats.steamTempC)} − ${STEAM_TURBINE.outputWaterTempC}）`,
          result: `= ${formatNumber(stats.heatAbsorbedKDTUPerS)} kDTU/s·台`,
        },
        factors: [
          { label: '蒸汽温度', value: `${formatNumber(stats.steamTempC)}°C`, source: '当前设置' },
          { label: '蒸汽比热容', value: `${formatNumber(steamShc)} kDTU/(kg·°C)`, source: '游戏数据' },
        ],
      },
      {
        key: 'steam-turbine.returned-heat',
        title: '涡轮回热',
        equation: {
          symbolic: '涡轮回热 = 吸收热量 × 10% + 建筑自身发热',
          substitution: `= ${formatNumber(stats.heatAbsorbedKDTUPerS)} × ${formatPercent(STEAM_TURBINE.wasteHeatFraction)} + ${STEAM_TURBINE.selfHeatKDTUPerS}`,
          result: `= ${formatNumber(stats.turbineHeatKDTUPerS)} kDTU/s·台`,
        },
      },
      {
        key: 'steam-turbine.power',
        title: '发电功率',
        equation: {
          symbolic: isTuned
            ? `长期平均发电功率 = min（${formatNumber(basePowerCapW)} W，温度倍率 × 流量倍率 × 850 W）× 调校长期平均倍率`
            : `发电功率 = min（${formatNumber(basePowerCapW)} W，温度倍率 × 流量倍率 × 850 W）`,
          substitution: isTuned
            ? `= ${formatNumber(stats.powerW)} W/台 × ${formatPercent(tune.powerMultiplier)}`
            : `温差 ${formatNumber(deltaC)}°C，蒸汽 ${formatNumber(stats.steamFlowKgS)} kg/s`,
          result: `= ${formatNumber(finalPowerW)} W/台`,
        },
      },
      ...(cycleEnergyKJ == null ? [] : [{
        key: 'steam-turbine.cycle-energy',
        title: '周期发电量',
        equation: {
          symbolic: '周期发电量 = 单台发电功率 × 实际运行规模 × 600 秒 ÷ 1000',
          substitution: `= ${formatNumber(finalPowerW)} W/台 × ${formatNumber(actualScale!)} 台 × 600 秒 ÷ 1000`,
          result: `= ${formatNumber(cycleEnergyKJ)} kJ/周期`,
        },
        factors: [{
          label: '实际运行规模',
          value: `${formatNumber(actualScale!)} 台`,
          source: '计算图求解' as const,
        }],
      }]),
    ],
    explanation: [
      '蒸汽涡轮把蒸汽降到 95°C 水；模型先计算这段降温释放的热量，再把其中 10% 与建筑自身发热返回环境，其余视为删除。',
      ...(isTuned ? [`工程师的调校 Buff 激活时为 150%；这里按 ${formatPercent(tune.buffUptime)} 在线率计入重新安装空窗，故长期平均倍率为 ${formatPercent(tune.powerMultiplier)}。`] : []),
    ],
    conditions: [
      `蒸汽温度为 ${formatNumber(stats.steamTempC)}°C，开启 ${stats.openInlets} 个进气口。`,
      stats.active ? '蒸汽温度达到 125°C，涡轮处于可运行状态。' : '蒸汽温度或流量未达到运行条件。',
    ],
    caveats: [
      '当前热量模型只使用蒸汽显热公式，没有单独列出凝结潜热。',
      '电力不作为物质端口参与物质流平衡；发电功率和周期发电量已进入电量账本。',
      ...(actualScale == null ? ['实际运行规模尚未唯一确定，因此周期发电量暂时待求。'] : []),
      '小数运行规模表示稳态满载等效量，不一定等于实际建造的整数台数。',
    ],
  };
}

function buildTemperatureChangeDerivation(processData: ProcessNodeData, actualScale?: number): SpecializedDerivation {
  const ports = temperatureChangeNodePorts(processData.temperatureChange, processData.processId);
  const cfg = ports.meta.config;
  const plan = ports.meta.plan;
  const temperatureSteps = plan.steps.filter((step) => step.kind === 'temperature');
  const phaseSteps = plan.steps.filter((step) => step.kind === 'phase');
  return {
    coverage: 'full-derivation',
    children: temperatureSteps.map((step, index) => {
      const segmentFlowKgS = actualScale == null ? undefined : actualScale * step.flowGs / 1000;
      const deltaC = Math.abs(step.toC - step.fromC);
      const heatKDTUPerS = segmentFlowKgS == null ? undefined : segmentFlowKgS * step.specificHeatCapacity * deltaC;
      return {
        key: `temperature-change.sensible-heat.${index}`,
        title: `${step.materialName} ${formatNumber(step.fromC)}°C → ${formatNumber(step.toC)}°C 的显热`,
        equation: {
          symbolic: '热量 = 分段质量流量 × 比热容 × 分段温差',
          substitution: `= ${segmentFlowKgS == null ? '待求流量' : `${formatNumber(segmentFlowKgS)} kg/s`} × ${formatNumber(step.specificHeatCapacity)} kDTU/(kg·°C) × ${formatNumber(deltaC)}°C`,
          ...(heatKDTUPerS == null
            ? { result: '= 待计算', resultTone: 'warning' as const }
            : { result: `= ${formatNumber(heatKDTUPerS)} kDTU/s` }),
        },
        factors: [
          { label: '分段物质', value: step.materialName, source: '模型处理' as const },
          { label: '比热容', value: `${formatNumber(step.specificHeatCapacity)} kDTU/(kg·°C)`, source: '游戏数据' },
        ],
      };
    }),
    explanation: [plan.phaseChanged
      ? `温度路径自动经过 ${[nameOf(cfg.materialId), ...phaseSteps.flatMap((step) => step.outputs.map((output) => output.materialName))].join(' → ')}；总热量是各物态显热之和。`
      : '同一物态内的升温或降温使用质量流量、比热容和温差计算。'],
    conditions: [`${nameOf(cfg.materialId)}从 ${formatNumber(cfg.fromC)}°C 变化到 ${formatNumber(cfg.toC)}°C，最终输出 ${plan.outputs.map((output) => output.materialName).join(' + ')}。`],
    caveats: [
      'ONI 自然相变不额外计算潜热；相变前后的显热分别使用各自产物的比热容。',
      ...(actualScale == null ? ['当前物质流量尚未唯一确定，因此只能审查单位公式。'] : []),
    ],
  };
}

function genericSpecializedDerivation(ledger: PlayerDerivationStep | null): SpecializedDerivation {
  return {
    coverage: 'final-scaling-only',
    children: ledger ? [ledger] : [],
    explanation: ['当前可以核对这条边在单位过程中的物质账；单位数值内部更细的游戏机制仍需继续结构化。'],
    conditions: [],
    caveats: [
      '当前只确认单位过程的端口数值与物质账，尚未承诺其内部机制已经完整展开。',
      '内置数据目前没有统一记录对应的游戏构建版本与 DLC 范围。',
    ],
  };
}

function buildGeneratorTuneMaintenanceDerivation(process: ProcessNodeData): SpecializedDerivation {
  const stats = generatorTuneStats(process.generatorTune);
  const machinery = stats.tunerMachinery;
  const lightBonus = stats.installerLit ? 0.15 : 0;
  return {
    coverage: 'full-derivation',
    unitRateExpression: `${formatNumber(stats.chipsPerCycle, 6)} 枚/周期·台`,
    children: [
      {
        key: 'generator-tune.duration',
        title: '调校效果持续时间 D',
        equation: {
          symbolic: 'D = 1800秒 ×（1 + 0.025 × 机械属性）',
          substitution: `= 1800 ×（1 + 0.025 × ${formatNumber(machinery)}）`,
          result: `= ${formatNumber(stats.durationSeconds, 3)} 秒（${formatNumber(stats.durationCycles, 3)} 周期）`,
          resultTone: 'positive',
        },
      },
      {
        key: 'generator-tune.install',
        title: '重新安装净工时 t',
        equation: {
          symbolic: 't = 30秒 ÷（1 + 0.1 × 机械属性 + 光照加成）',
          substitution: `= 30 ÷（1 + 0.1 × ${formatNumber(machinery)} + ${formatNumber(lightBonus)}）`,
          result: `= ${formatNumber(stats.installWorkSeconds, 3)} 秒`,
          resultTone: 'positive',
        },
      },
      {
        key: 'generator-tune.chips',
        title: '单台长期微芯片消耗',
        equation: {
          symbolic: '芯片/周期 = 600秒 ÷（D + t）',
          substitution: `= 600 ÷（${formatNumber(stats.durationSeconds, 3)} + ${formatNumber(stats.installWorkSeconds, 3)}）`,
          result: `= ${formatNumber(stats.chipsPerCycle, 6)} 枚/周期·台`,
          resultTone: 'positive',
        },
      },
    ],
    explanation: [
      `每枚微芯片质量为 5 kg，因此单台还对应 ${formatNumber(stats.refinedMetalKgPerCycle, 6)} kg/周期的精炼金属。`,
      `同一时间轴给出 Buff 在线率 ${formatPercent(stats.buffUptime)}，发电长期平均倍率为 ×${formatNumber(stats.powerMultiplier, 6)}；Buff 激活期间仍是游戏原始 +50%。`,
    ],
    conditions: [
      '发电机位于发电厂，安装者具备电气工程技能。',
      stats.installerLit ? '安装工作格按有光 +15% 工作速度计算。' : '安装工作格按无光计算。',
    ],
    caveats: ['不计原料搬运、等待、寻路和安装中断；只计可重复稳态的净安装工作。'],
  };
}

function buildProcessMaterialDocument(input: BuildInput, context: ProcessMaterialContext): PlayerCalculationDocument {
  const { certificate, edge, solveTrace } = input;
  const processDefinition = processById.get(context.process.processId);
  const processName = processDefinition?.entityName
    ?? (certificate.source.kind === 'process' ? certificate.source.name : certificate.target.name);
  const subject = entitySubject(processDefinition, processName);
  const materialName = nameOf(context.material.materialId);
  const action = context.direction === 'input' ? '消耗' : '产出';
  const unitLabel = processDefinition?.unitLabel || (processDefinition?.kind === 'critter' ? '只' : '单位');
  const scaleUnitLabel = processScaleUnitLabel(processDefinition) || unitLabel;
  const serviceVisits = isServiceVisitProcess(processDefinition);
  const traceEdge = solveTrace?.edges[edge.id];
  const traceProcess = solveTrace?.processes[context.processNode.id];
  const indeterminateReason = traceEdge?.determined ? undefined
    : traceEdge?.indeterminateReason ?? traceProcess?.indeterminateReason;
  const hasEdgeTrace = traceEdge != null;
  const actualTotal = hasEdgeTrace
    ? traceEdge.determined && finite(traceEdge.value) ? traceEdge.value : undefined
    : certificate.values.total;
  const actualScale = traceProcess
    ? traceProcess.determined && finite(traceProcess.actualScale) ? traceProcess.actualScale : undefined
    : certificate.values.count;
  const unitRate = certificate.values.rate;
  const unitRateDisplay = unitRate == null
    ? undefined
    : serviceVisits
      ? `${flowDisplayValue(context.material.materialId, unitRate)} ${flowUnitWord(context.material.materialId)}/人次`
      : flowLabel(context.material.materialId, unitRate, `·${unitLabel}`);
  const totalDisplay = actualTotal == null ? undefined : flowLabel(context.material.materialId, actualTotal);
  const isRecipeSum = traceEdge?.basis === 'recipe-sum';
  const isFixedMaintenance = traceEdge?.basis === 'fixed-maintenance';
  const isGeneratorTuneMaintenance = !!(edge.data as { generatorTuneMaintenance?: boolean } | undefined)?.generatorTuneMaintenance;
  const maintenanceScale = isFixedMaintenance
    ? traceProcess?.capacity ?? (context.process.pinned && finite(context.process.count) ? context.process.count : undefined) ?? actualScale
    : undefined;
  const equationScale = isFixedMaintenance ? maintenanceScale : actualScale;
  const scaleDisplay = equationScale == null ? undefined : `${formatNumber(equationScale)} ${scaleUnitLabel}`;
  const ledger = isRecipeSum || isFixedMaintenance
    ? null
    : recipeLedgerStep(input, context, processDefinition, unitLabel);
  let specialized = genericSpecializedDerivation(ledger);
  if (isGeneratorTuneMaintenance && context.process.generatorTune?.enabled) {
    specialized = buildGeneratorTuneMaintenanceDerivation(context.process);
  } else if (processDefinition?.kind === 'critter' && context.process.critter) {
    specialized = buildCritterDeathDropDerivation(
      processDefinition,
      context.process.critter,
      context.material.materialId,
      context.direction,
    ) ?? buildCritterFoodDerivation(
      processDefinition,
      context.process.critter,
      context.material.materialId,
      context.direction,
    ) ?? specialized;
  } else if (processDefinition?.entityId === STEAM_TURBINE.id) {
    specialized = buildSteamTurbineDerivation(context.process, actualScale);
  } else if (context.process.temperatureChange) {
    specialized = buildTemperatureChangeDerivation(context.process, actualScale);
  }

  const scaleFact: PlayerCalculationFact = {
    label: isFixedMaintenance
      ? `${subject}安装并维持数量`
      : serviceVisits ? `${subject}总服务量` : `${subject}${unitLabel === '台' ? '实际运行规模' : '数量'}`,
    value: scaleDisplay ?? '尚未唯一确定',
    source: isFixedMaintenance || (equationScale != null && context.process.pinned) ? '当前设置' : '计算图求解',
    status: equationScale == null ? 'missing' : 'known',
    ...(!isFixedMaintenance && traceProcess?.capacity != null
      ? { note: `${serviceVisits ? '服务上限' : '建造容量'} ${formatNumber(traceProcess.capacity)} ${scaleUnitLabel}${actualScale != null ? `，利用率 ${formatPercent(actualScale / traceProcess.capacity)}` : ''}` }
      : {}),
  };
  const factors: PlayerCalculationFact[] = isRecipeSum
    ? [{
      label: `${materialName}总${action}量`,
      value: totalDisplay ?? '尚未唯一确定',
      source: '计算图求解',
      status: totalDisplay ? 'known' : 'missing',
      note: '由当前过程的各配方贡献汇总。',
    }]
    : [
      {
        label: `每${unitLabel}${materialName}${action}量`,
        value: unitRateDisplay ?? '尚未确定',
        source: specialized.coverage === 'full-derivation' ? '模型处理' : '游戏数据',
        status: unitRateDisplay ? 'known' : 'missing',
      },
      scaleFact,
    ];

  const mainStep: PlayerDerivationStep = {
    key: 'edge.total-flow',
    title: `${materialName}总${action}量`,
    equation: isRecipeSum
      ? {
        symbolic: `总${action}量 = 各配方${action}贡献之和`,
        substitution: '= 本次计算图逐配方汇总',
        result: totalDisplay ? `= ${totalDisplay}` : '= 待计算',
        resultTone: totalDisplay ? 'positive' : 'warning',
      }
      : {
        symbolic: isFixedMaintenance
          ? `总${action}量 = 每${unitLabel}维护量 × 安装并维持数量`
          : serviceVisits ? `总${action}量 = 每人次${action}量 × 总服务人次/周期` : `总${action}量 = 单位${action}量 × 运行规模`,
        substitution: `= ${specialized.unitRateExpression ?? unitRateDisplay ?? '待确定'} × ${scaleDisplay ?? '待确定'}`,
        result: totalDisplay ? `= ${totalDisplay}` : '= 待计算',
        resultTone: totalDisplay ? 'positive' : 'warning',
      },
    factors,
    children: specialized.children,
  };

  // 调校维护边和画布上的 RateEdge 一样展示当前求解出的总流量；
  // 单台维护率仍保留在下面的公式因子中，避免标题把 3 台的总耗量写成单台耗量。
  const edgeValueDisplay = isRecipeSum || (isGeneratorTuneMaintenance && totalDisplay != null)
    ? totalDisplay
    : unitRateDisplay;
  const edgeValueKnown = edgeValueDisplay != null;
  const visibleStatus: PlayerCalculationStatus = !edgeValueKnown
    ? 'needs-input'
    : specialized.coverage === 'full-derivation'
      ? 'complete'
      : 'explanation-only';

  return {
    schemaVersion: 1,
    eyebrow: `${certificate.semantic === 'thermal' ? '热量关系' : '物质流'} · ${action}`,
    title: edgeValueDisplay ? `${materialName} · ${edgeValueDisplay}` : `${materialName}${action}量`,
    route: routeOf(certificate.source.name, certificate.target.name),
    status: visibleStatus,
    coverage: specialized.coverage,
    summary: edgeValueDisplay
      ? `这条边显示 ${edgeValueDisplay}。下面说明这个数值为什么成立。`
      : `当前模型能够说明${processName}与${materialName}的${action}关系，但这条边的数值尚未确定。`,
    mainStep,
    explanation: specialized.explanation,
    missingInputs: edgeValueKnown ? [] : ['还需要补齐这条边本身的单位数值或转换比例。'],
    conditions: specialized.conditions,
    caveats: [
      ...specialized.caveats,
      ...(indeterminateReason ? [localizedIndeterminateReason(indeterminateReason)!]
        : isRecipeSum && !traceEdge?.determined && traceProcess && !traceProcess.determined
          ? ['这条汇总边存在多个可行运行规模；页面不会把其中一个推荐值伪装成唯一结果。'] : []),
    ],
  };
}

function relationshipDocument(input: BuildInput): PlayerCalculationDocument {
  const { certificate } = input;
  const route = routeOf(certificate.source.name, certificate.target.name);
  const base = {
    schemaVersion: 1 as const,
    route,
    explanation: [] as string[],
    missingInputs: [] as string[],
    conditions: [] as string[],
    caveats: [] as string[],
  };

  switch (certificate.semantic) {
    case 'hidden-conversion': {
      const ratio = certificate.values.ratio;
      return {
        ...base,
        eyebrow: '物质转化',
        title: '转化比例',
        status: 'needs-input',
        coverage: 'final-scaling-only',
        summary: ratio == null
          ? '当前关系表示一种物质向另一种物质转化，但转化比例尚未确定。'
          : `当前已经知道转化比例为 ${formatNumber(ratio)}，但来源总量尚未确定。`,
        mainStep: {
          key: 'conversion.total',
          title: '目标物质数量',
          equation: {
            symbolic: '目标物质数量 = 来源物质数量 × 转化比例',
            substitution: `= 待确定 × ${ratio == null ? '待确定' : formatNumber(ratio)}`,
            result: '= 待计算',
            resultTone: 'warning',
          },
          factors: [
            { label: '来源物质数量', value: '尚未确定', source: '计算图求解', status: 'missing' },
            { label: '转化比例', value: ratio == null ? '尚未确定' : formatNumber(ratio), source: '机制说明', status: ratio == null ? 'missing' : 'known' },
          ],
        },
        explanation: ['转化关系只有在来源数量和转化比例都确定后，才能得到目标数量。'],
        missingInputs: ['需要先确定来源物质的实际数量。'],
        caveats: ['当前页面不会从可视标签猜测缺失数字。'],
      };
    }
    case 'logistics':
      return {
        ...base,
        eyebrow: '物流关系',
        title: '通道输送关系',
        status: 'explanation-only',
        coverage: 'relationship-only',
        summary: '实际输送量由整条通道上的供给、需求和优先级共同决定。',
        explanation: ['单条连接只说明这些端点属于同一物流账本，不能单独代表整条通道的净输送量。'],
        caveats: ['逐通道贡献尚未进入结构化推导，因此暂不显示伪精确总量。'],
      };
    case 'pending':
      return {
        ...base,
        eyebrow: '待完成配置',
        title: certificate.title,
        status: 'needs-input',
        coverage: 'relationship-only',
        summary: '这项连接意图已经存在，但游戏对象或配方配置尚未完成，因此暂不参与数值计算。',
        missingInputs: ['完成对应对象、材料或配方选择后，页面才会生成可复算公式。'],
        caveats: ['占位关系不代表真实消耗或产出。'],
      };
    case 'fold-proxy':
      return {
        ...base,
        eyebrow: '折叠系统关系',
        title: '内部计算的汇总入口',
        status: 'explanation-only',
        coverage: 'relationship-only',
        summary: '这条关系表示折叠系统内部存在对应的生产或消耗，真实推导位于内部计算图。',
        explanation: ['一个外部入口可能汇总多个内部贡献，因此不能把它当成单一配方。'],
        conditions: ['进入折叠图并点击对应内部边，可查看实际公式。'],
        caveats: ['外部汇总关系本身不承诺单位速率。'],
      };
    case 'thermal':
      return {
        ...base,
        eyebrow: '热量关系',
        title: '热量计算待展开',
        status: 'needs-input',
        coverage: 'relationship-only',
        summary: '热量可能由质量流量、比热容、温差或相变共同决定；当前条件尚不足以给出唯一推导。',
        missingInputs: ['需要确定参与换热的物质流量和温度条件。'],
        caveats: ['不同热量关系的系数基准不同，不能统一当作每台热流量。'],
      };
    case 'unknown':
    case 'material-flow':
      return {
        ...base,
        eyebrow: '模型说明',
        title: '推导尚未接入',
        status: 'explanation-only',
        coverage: 'relationship-only',
        summary: '当前模型还没有为这类关系提供玩家可复算的推导。',
        caveats: ['在结构化公式接入前，页面不会从显示文字推测数值。'],
      };
  }
}

/**
 * 把内部计算凭证映射成面向资深玩家的数值推导文档。
 * 内部边、节点、字段和定位键都不会进入返回文案。
 */
export function buildPlayerCalculationDocument(input: BuildInput): PlayerCalculationDocument {
  const context = processMaterialContext(input.edge, input.sourceNode, input.targetNode);
  if (context && (input.certificate.semantic === 'material-flow' || input.certificate.semantic === 'thermal')) {
    return buildProcessMaterialDocument(input, context);
  }
  return relationshipDocument(input);
}

export type PlayerCalculationDocumentResult =
  | { ok: true; document: PlayerCalculationDocument }
  | { ok: false; error: EdgeCertificateError };

/**
 * UI 入口：从当前图中的边定位、旧凭证分类与求解侧车一次构建玩家文档。
 * 定位失败沿用同一个错误类型，调用方可以安全关闭已经失效的检查面板。
 */
export function buildPlayerCalculationDocumentForEdge(
  nodes: readonly Node<AppNodeData>[],
  edges: readonly Edge[],
  ref: EdgeInspectionRef,
  solveTrace?: SolverTrace,
): PlayerCalculationDocumentResult {
  const certificate = buildEdgeCertificate(nodes, edges, ref);
  if (!certificate.ok) return certificate;

  const located = locateGraphAtPath(nodes, edges, ref);
  if (!located.ok) return located;
  const edge = located.location.edges.find((candidate) => candidate.id === ref.edgeId);
  if (!edge) {
    // buildEdgeCertificate 已做过完全相同的边检查；此分支只防御未来定位实现变化。
    return {
      ok: false,
      error: {
        code: 'edge-not-found',
        message: '当前计算关系已经不存在。',
        edgeId: ref.edgeId,
        groupPath: [...(ref.groupPath ?? [])],
      },
    };
  }
  const sourceNode = located.location.nodes.find((node) => node.id === edge.source);
  const targetNode = located.location.nodes.find((node) => node.id === edge.target);
  if (!sourceNode || !targetNode) {
    return {
      ok: false,
      error: {
        code: 'endpoint-not-found',
        message: '当前计算关系的端点已经不存在。',
        edgeId: ref.edgeId,
        groupPath: [...(ref.groupPath ?? [])],
      },
    };
  }

  return {
    ok: true,
    document: buildPlayerCalculationDocument({
      certificate: certificate.certificate,
      edge,
      sourceNode,
      targetNode,
      solveTrace,
      graphNodes: located.location.nodes,
      graphEdges: located.location.edges,
    }),
  };
}
