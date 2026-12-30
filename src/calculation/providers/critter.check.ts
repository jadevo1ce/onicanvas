// 统一小动物繁殖 Provider 回归：node --import tsx src/calculation/providers/critter.check.ts
import type { CritterConfig } from '../../types';
import { critters } from '../../data/database';
import {
  DEFAULT_CRITTER_CONFIG,
  critterCalculationRecord,
  critterPorts,
  critterReproductionCalculation,
  isMooRepro,
  isPuft,
} from '../../data/critterModel';
import {
  GRUBGRUB_TENDING_ID,
  MOSQUITO_BITE_ID,
  SWEETLE_TENDING_ID,
} from '../../data/virtualResources';
import { critterCalculationProvider } from './critter';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number, epsilon = 1e-9): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= epsilon * scale;
}

const cfg = (overrides: Partial<CritterConfig> = {}): CritterConfig => ({
  ...DEFAULT_CRITTER_CONFIG,
  ...overrides,
  happyMods: { ...DEFAULT_CRITTER_CONFIG.happyMods, ...overrides.happyMods },
});

function bundle(critterId: string, critter: CritterConfig) {
  const normalized = critterCalculationProvider.normalize({ critterId, critter });
  return critterCalculationProvider.evaluate({
    identity: {
      processId: `c:${critterId}`,
      kind: 'critter',
      entityId: critterId,
      entityName: critterId === 'Squirrel' ? '树鼠养殖' : critterId,
      unitLabel: '只',
    },
    config: normalized,
    gameDataVersion: 'critter-provider-check',
    activeRecipeIds: [],
  });
}

function valueOf(value: { kind: 'quantity'; value: number } | { kind: 'unknown' }): number {
  if (value.kind !== 'quantity') throw new Error('Expected a quantity');
  return value.value;
}

const normalizedLegacyBites = critterCalculationProvider.normalize({
  critterId: 'Mosquito',
  critter: cfg({ biteBreedBoost: 0.5, biteHappyDelta: -0.5 }),
});
check('Provider 标准化会丢弃旧叮咬部分覆盖字段',
  normalizedLegacyBites.critter.biteBreedBoost == null
  && normalizedLegacyBites.critter.biteHappyDelta == null,
  normalizedLegacyBites.critter);

// 清空食物后残留的喂食开关不能让端口和繁殖证据使用不同的生命周期。
for (const critterId of ['Hatch', 'Mosquito']) {
  const raw = cfg({ foodIds: [], fed: true, provideBites: critterId === 'Mosquito' });
  const record = critterCalculationRecord(critterId, raw);
  const result = bundle(critterId, raw);
  check(`${critterId} 显式空食物按未喂食计算，证据和端口占栏周期一致`,
    !record.config.fed && record.turnover.lifecycle.lifeCycles === record.ports.meta.lifeCycles
    && valueOf(result.metrics['critter.reproduction.occupancy-cycles'].exact) === record.ports.meta.lifeCycles);
}
check('未记录食物的旧画布保留默认食谱', bundle('Hatch', cfg({ fed: true })).visiblePorts
  .some((port) => port.direction === 'input' && port.materialId === 'Sand'));

// 树鼠 h=5：19 蛋/生，95 周期占栏，毛产 0.2，换代 1/95，净 0.18947。
{
  const result = bundle('Squirrel', cfg({ happiness: 5 }));
  const port = result.visiblePorts.find((candidate) => candidate.materialId === 'SquirrelEgg' && candidate.direction === 'output');
  check('树鼠普通蛋存在原生输出端口', !!port);
  if (port) {
    check('树鼠玩家值=0.18947 个/周期·只', near(valueOf(port.playerValue.exact), 0.2 - 1 / 95));
    check('树鼠每秒质量流=玩家值×2kg×1000/600', near(valueOf(port.solverCoefficient.exact), (0.2 - 1 / 95) * 2 * 1000 / 600));
    const old = critterPorts('Squirrel', cfg({ happiness: 5 })).outputs.find((candidate) => candidate.materialId === 'SquirrelEgg');
    check('树鼠 Provider 与旧端口逐值一致', !!old && near(valueOf(port.solverCoefficient.exact), old.rate));
    const document = result.evidence.projectFormula(port.solverCoefficient.evidenceKey);
    const titles = document?.steps.map((step) => step.title) ?? [];
    check('公式链含繁殖倍率', titles.includes('当前繁殖倍率'));
    check('公式链含实际完整换代周期', titles.includes('实际完整换代周期'));
    check('公式链含向下取整的一生产蛋数', titles.includes('一生产蛋数'));
    check('公式链含毛产蛋率', titles.includes('毛产蛋率'));
    check('公式链含换代补充率', titles.includes('换代补充率'));
    check('公式链含本体蛋净额', titles.includes('本体蛋净额'));
    check('公式链最终使用玩家名称而非物质 ID', document?.title === '树鼠蛋每秒质量流', document?.title);
    check('普通树鼠公式覆盖为 full/native', document?.coverage.level === 'full' && document.coverage.mode === 'native');
  }
  const reproductionEvidence = result.visiblePorts
    .filter((candidate) => candidate.portKey.startsWith('reproduction/'))
    .flatMap((candidate) => [candidate.playerValue.evidenceKey, candidate.solverCoefficient.evidenceKey])
    .map((key) => result.evidence.evidence(key));
  check('普通树鼠的蛋证据没有 direct 或 unexplained 伪装', reproductionEvidence.every((evidence) => evidence.kind === 'formula'));
  check('普通树鼠非蛋端口均已迁移为原生公式', result.visiblePorts
    .filter((candidate) => !candidate.portKey.startsWith('reproduction/'))
    .every((candidate) => (
      result.evidence.evidence(candidate.playerValue.evidenceKey).kind === 'formula'
      && result.evidence.evidence(candidate.solverCoefficient.evidenceKey).kind === 'formula'
    )));
  const requiredConditions = [
    'critter.condition.tame',
    'critter.condition.fed',
    'critter.condition.happiness-positive',
    'critter.condition.replenish-baby',
    'critter.condition.replenish-egg',
    'critter.condition.egg-self-loop',
    'critter.condition.consider-morphs',
  ];
  check('Bundle 包含 tame/fed/happiness/replenish/selfLoop/morph 条件', requiredConditions.every((id) => result.conditions.some((entry) => entry.id === id)));
}

// 关闭内部自循环时，同一记录投影“全产出 + 全补充”两个端口。
{
  const result = bundle('Squirrel', cfg({ happiness: 5, eggSelfLoop: false }));
  const output = result.visiblePorts.find((port) => port.materialId === 'SquirrelEgg' && port.direction === 'output');
  const input = result.visiblePorts.find((port) => port.materialId === 'SquirrelEgg' && port.direction === 'input');
  check('不自循环时有本体蛋全产出', !!output && near(valueOf(output.playerValue.exact), 0.2));
  check('不自循环时有本体蛋换代输入', !!input && near(valueOf(input.playerValue.exact), 1 / 95));
  check('不自循环出−入仍等于净额', !!output && !!input && near(valueOf(output.playerValue.exact) - valueOf(input.playerValue.exact), 0.2 - 1 / 95));
}

// 考虑变种：本体 98% 扣换代，毛绒树鼠蛋 2% 作纯副产；质量各自参与换算。
{
  const result = bundle('Squirrel', cfg({ happiness: 5, considerMorphs: true }));
  const self = result.visiblePorts.find((port) => port.materialId === 'SquirrelEgg');
  const morph = result.visiblePorts.find((port) => port.materialId === 'SquirrelHugEgg');
  check('考虑变种时本体蛋按98%后扣换代', !!self && near(valueOf(self.playerValue.exact), 0.2 * 0.98 - 1 / 95));
  check('考虑变种时毛绒树鼠蛋按2%输出', !!morph && near(valueOf(morph.playerValue.exact), 0.2 * 0.02));
}

// 多种配置均由同一个 reproduction 记录投影旧端口；Provider 内也会再次做 shadow assert。
for (const [label, config] of [
  ['补幼崽', cfg({ happiness: 5, replenish: 'baby' })],
  ['补充蛋', cfg({ happiness: 5, replenish: 'egg' })],
  ['野生', cfg({ tame: false, happiness: 0 })],
  ['不喂高幸福', cfg({ fed: false, happiness: 12 })],
] as const) {
  const calculation = critterReproductionCalculation('Squirrel', config);
  const old = critterPorts('Squirrel', config);
  const oldEggRate = [...old.inputs, ...old.outputs]
    .filter((port) => port.materialId === 'SquirrelEgg' || port.materialId === 'SquirrelHugEgg')
    .reduce((sum, port) => sum + port.rate, 0);
  const newEggRate = calculation.eggFlows.reduce((sum, flow) => sum + flow.solverRateGsPerCritter, 0);
  check(`${label} reproduction 记录与旧蛋端口总量对拍`, near(oldEggRate, newEggRate));
  bundle('Squirrel', config);
}

// 目录级门禁：所有普通蛋生物的主要条件分支都必须能构建原生证据，
// 且 evaluate 内的 shadow parity 会逐端口确认旧模型与新记录相等。
{
  const variants: readonly Partial<CritterConfig>[] = [
    {},
    { fed: false, happiness: 12 },
    { replenish: 'baby' },
    { replenish: 'egg' },
    { eggSelfLoop: false },
    { considerMorphs: true },
  ];
  let audited = 0;
  let error: unknown;
  try {
    for (const critter of critters) {
      if (!critter.eggId || critter.id.endsWith('Baby') || isPuft(critter.id) || isMooRepro(critter.id)) continue;
      for (const variant of variants) {
        bundle(critter.id, cfg(variant));
        audited += 1;
      }
    }
  } catch (caught) {
    error = caught;
  }
  check('全部普通蛋生物×主要条件分支均通过原生证据与旧端口对拍', error == null && audited > 0, error instanceof Error ? error.message : error);
}

// 特殊繁殖必须和普通繁殖一样，由可回放的原生公式承担，不再保留解释债务。
for (const [label, critterId, config, portPrefix] of [
  ['飞鱼贵族邻接', 'Puft', cfg({ princeNearby: false }), 'reproduction/'],
  ['海马繁殖力挤奶', 'SeaHorse', cfg({ milked: true, happiness: 5 }), 'special/seahorse/'],
  ['海牛陨石召唤', 'Moo', cfg({ fed: true, spaceAccess: true }), 'special/moo/'],
] as const) {
  const result = bundle(critterId, config);
  const ports = result.visiblePorts.filter((port) => port.portKey.startsWith(portPrefix));
  const evidence = ports.flatMap((port) => [
    result.evidence.evidence(port.playerValue.evidenceKey),
    result.evidence.evidence(port.solverCoefficient.evidenceKey),
  ]);
  check(`${label}生成了专用机制端口`, ports.length > 0);
  check(`${label}端口全部由公式产生`, evidence.every((item) => item.kind === 'formula'));
  check(`${label}公式覆盖全部为 full/native`, evidence.every((item) => (
    item.coverage.level === 'full' && item.coverage.mode === 'native'
  )));
  check(`${label}没有 unexplained 证据或迁移诊断`,
    result.evidence.allEvidence().every((item) => item.kind !== 'unexplained')
    && result.diagnostics.every((diagnostic) => !diagnostic.code.includes('unexplained')));
}

// 海马共享池边界：短周期低幸福时全部繁殖力用于换代，因此没有卵浆边；
// 自然寿命配置则进入老年强制产蛋窗口，同时仍有卵浆产出。
{
  const reserve = bundle('SeaHorse', cfg({
    milked: true,
    fed: true,
    tame: true,
    happiness: 1,
    cullAtCycles: 4,
  }));
  check('海马保种边界不凭空生成卵浆端口', !reserve.visiblePorts.some((port) => port.materialId === 'FishMilk'));
  check('海马保种边界蛋缺口仍有完整原生公式', reserve.visiblePorts
    .filter((port) => port.materialId === 'SeaHorseEgg')
    .every((port) => {
      const evidence = reserve.evidence.evidence(port.solverCoefficient.evidenceKey);
      return evidence.kind === 'formula'
        && evidence.coverage.level === 'full'
        && evidence.coverage.mode === 'native';
    }));

  const elderly = bundle('SeaHorse', cfg({ milked: true, fed: true, tame: true, happiness: 5, replenish: 'adult' }));
  const milk = elderly.visiblePorts.find((port) => port.materialId === 'FishMilk');
  const document = milk ? elderly.evidence.projectFormula(milk.solverCoefficient.evidenceKey) : undefined;
  check('海马自然寿命配置生成卵浆端口', !!milk);
  check('海马卵浆公式公开老年窗口与共享繁殖力分配', !!document && [
    '老年强制产蛋窗口',
    '可挤奶繁殖窗口',
    '维持种群仍需预留的蛋当量',
    '可转换为卵浆的繁殖力',
  ].every((label) => document.steps.some((step) => step.title === label)));
}

// 照料与叮咬已经是普通端口：Provider 必须解释实际系数，也必须让能力扫描发现。
{
  const sweetle = bundle('DivergentBeetle', cfg({ provideTending: true }));
  const tending = sweetle.visiblePorts.find((port) => (
    port.direction === 'output' && port.materialId === SWEETLE_TENDING_ID
  ));
  check('甜素甲虫照料端口进入普通 Provider Bundle', !!tending
    && tending.solverCoefficient.exact.kind === 'quantity'
    && near(tending.solverCoefficient.exact.value, 8 * 1000 / 600));
  check('甜素甲虫照料端口使用完整原生证据', !!tending
    && sweetle.evidence.evidence(tending.solverCoefficient.evidenceKey).coverage.level === 'full'
    && sweetle.evidence.evidence(tending.solverCoefficient.evidenceKey).coverage.mode === 'native');

  const mosquito = bundle('Mosquito', cfg({ provideBites: true }));
  const biteOutput = mosquito.visiblePorts.find((port) => (
    port.direction === 'output' && port.materialId === MOSQUITO_BITE_ID
  ));
  check('蚋虱叮咬输出由 Provider 解释为1次/周期·只', !!biteOutput
    && biteOutput.solverCoefficient.exact.kind === 'quantity'
    && near(biteOutput.solverCoefficient.exact.value, 1000 / 600));

  const hatch = bundle('Hatch', cfg({ receiveBites: true, happiness: 3 }));
  const biteInput = hatch.visiblePorts.find((port) => (
    port.direction === 'input' && port.materialId === MOSQUITO_BITE_ID
  ));
  check('被叮目标输入由 Provider 解释为2次/周期·只', !!biteInput
    && biteInput.solverCoefficient.exact.kind === 'quantity'
    && near(biteInput.solverCoefficient.exact.value, 2 * 1000 / 600));

  const capabilities = (critterId: string) => critterCalculationProvider.capabilities?.(
    { processId: `c:${critterId}`, kind: 'critter', entityId: critterId, entityName: critterId, unitLabel: '只' },
    { critterId, critter: cfg() },
  ) ?? [];
  check('照料/叮咬的生产与消费都能被能力扫描发现',
    capabilities('DivergentBeetle').some((capability) => capability.expose.some((selector) => selector.materialId === SWEETLE_TENDING_ID))
    && capabilities('DivergentWorm').some((capability) => capability.expose.some((selector) => selector.materialId === GRUBGRUB_TENDING_ID))
    && capabilities('Mosquito').some((capability) => capability.expose.some((selector) => selector.direction === 'output' && selector.materialId === MOSQUITO_BITE_ID))
    && capabilities('Hatch').some((capability) => capability.expose.some((selector) => selector.direction === 'input' && selector.materialId === MOSQUITO_BITE_ID)));
}

// 配置实体与节点实体不一致必须立即失败，不能把别的物种证据挂到当前边上。
{
  let threw = false;
  try {
    const normalized = critterCalculationProvider.normalize({ critterId: 'Squirrel', critter: cfg() });
    critterCalculationProvider.evaluate({
      identity: { processId: 'c:Hatch', kind: 'critter', entityId: 'Hatch', entityName: '哈奇', unitLabel: '只' },
      config: normalized,
      gameDataVersion: 'check',
      activeRecipeIds: [],
    });
  } catch {
    threw = true;
  }
  check('Provider 拒绝 entityId 与 critterId 不一致', threw);
}

if (failures > 0) {
  console.error(`\n${failures} 项失败`);
  process.exit(1);
}
console.log('\n全部通过 ✅');
