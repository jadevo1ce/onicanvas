// 小动物模型回归：npx tsx src/data/critterModel.check.ts
// 校验 critterPorts 对得上反编译公式 + 游戏经典值 + 统一蛋经济(净余蛋输出/缺蛋输入/饿死掉肉)。
import { critterPorts, critterFoods, metabolismMul, breedMul, computeHappiness, critterFoodHappinessBonus, critterFoodHappinessBonusActive, happySourcesFor, critterStatusTags, critterFacilities, crowdedForHappiness, morphTrigger, critterPopulation, canOvercrowd, plugSlugPowerProfile, isPlugSlug, critterCalorieLifecycle, critterTurnoverCalculation, normalizeCritterFeeding, DEFAULT_CRITTER_CONFIG, type CritterConfig } from './critterModel';
import { critters, flowDisplayValue, isBabyCritter } from './database';
import { driverTransformsConsuming, driverTransformsProducing, processById } from './processes';
import { SPACE_TREE_NECTAR_FEED_ID } from './specialMaterials';
import { library } from './library';
import {
  GRUBGRUB_TENDING_ID,
  MOSQUITO_BITE_ID,
  SWEETLE_TENDING_ID,
} from './virtualResources';

let fails = 0;
function check(name: string, got: number, want: number, eps = 0.5) {
  const ok = Math.abs(got - want) <= eps;
  if (!ok) fails++;
  console.log(`${ok ? '✅' : '❌'} ${name}: got ${Math.round(got * 100) / 100} want ${want}`);
}
const cfg = (o: Partial<CritterConfig>): CritterConfig => ({ ...DEFAULT_CRITTER_CONFIG, ...o });
const gs = (p: { materialId: string; rate: number }[], id: string) => p.find((x) => x.materialId === id)?.rate ?? 0;

{
  const explicitEmpty = cfg({ fed: true, foodIds: [] });
  const normalized = normalizeCritterFeeding(explicitEmpty);
  const emptyPorts = critterPorts('Hatch', explicitEmpty);
  const legacyPorts = critterPorts('Hatch', cfg({ fed: true }));
  check('显式删除全部食物后自动切换为不喂', normalized.fed ? 1 : 0, 0, 0.001);
  check('显式空食物不再回退到目录第一种食物', emptyPorts.meta.foodPorts.length, 0, 0.001);
  check('未记录 foodIds 的旧画布仍使用目录第一种食物', legacyPorts.meta.foodPorts.length, 1, 0.001);
}

// 代谢倍率（反编译全部 Metabolism modifier：wild −75、glum/miserable 驯化−80/野生−15；驯化不加代谢、快乐/满足无加成）
check('μ 驯化满足=1.0(base100,无加成)', metabolismMul(true, 6), 1.0, 0.001);
check('μ 驯化快乐 仍=1.0(快乐无代谢加成)', metabolismMul(true, 20), 1.0, 0.001);   // happy 不加代谢
check('μ 野生满足=0.25(100−75)', metabolismMul(false, 0), 0.25, 0.001);
check('μ 驯化郁闷=0.2(100−80)', metabolismMul(true, -3), 0.2, 0.001);
check('μ 野生郁闷=0.1(25−15)', metabolismMul(false, -3), 0.1, 0.001);              // wild glum
check('μ 驯化痛苦=0.2(100−80)', metabolismMul(true, -12), 0.2, 0.001);
check('驯化吃=野生×4(无tame加成,只是wild−75)', metabolismMul(true, 0) / metabolismMul(false, 0), 4, 0.001);

{
  const cycle = cfg({
    happinessMode: 'cycle',
    happinessCycle: {
      schemaVersion: 1,
      segments: [
        { id: 'happy', durationSeconds: 300, happiness: 4 },
        { id: 'glum', durationSeconds: 300, happiness: -1 },
      ],
    },
  });
  const fixed = critterPorts('Hatch', cfg({ happiness: 4 }));
  const cycled = critterPorts('Hatch', cycle);
  check('幸福度周期：半满足/半郁闷的平均代谢=0.6', cycled.meta.metabolismMul, 0.6, 0.001);
  check('幸福度周期：喂食与食谱产物按平均代谢缩放',
    gs(cycled.outputs, 'Carbon') / gs(fixed.outputs, 'Carbon'),
    0.6,
    0.001);
  check('幸福度周期：繁殖倍率逐段积分=(10+1)/2', cycled.meta.breedMul, 5.5, 0.001);

  const cycledMilk = critterPorts('Hatch', { ...cycle, feeder: 'milk' });
  check('幸福度周期：全局咸乳直饮器仍生成 5kg/周期输入',
    gs(cycledMilk.inputs, 'Milk'),
    5 * (1000 / 600),
    0.001);
  const cycledFacilities = critterFacilities({
    ...cycle,
    feeder: 'milk',
    happyMods: { groomed: true, condo: true },
  }, 'Hatch');
  check('幸福度周期：全局设施显示直饮器、梳理站和公寓',
    ['MilkFeeder', 'RanchStation', 'CritterCondo'].every((building) => cycledFacilities.some((facility) => facility.building === building)) ? 1 : 0,
    1,
    0.001);

  const freshAirCycle = critterPorts('ParrotFish', {
    ...cycle,
    happyMods: { freshAir: true },
  });
  check('幸福度周期：灯喙鱼呼吸新鲜空气生成 18kg氧气/周期输入',
    gs(freshAirCycle.inputs, 'Oxygen'),
    18 * (1000 / 600),
    0.001);
}

const mosquitoData = critters.find((c) => c.id === 'Mosquito');
check('蚋虱成人空间=TIER1=4格', mosquitoData?.spaceRequired ?? 0, 4, 0.001);
check('蚋虱舒适温区下限=5°C', mosquitoData?.tempComfortC?.[0] ?? -1, 5, 0.001);
check('蚋虱舒适温区上限=65°C', mosquitoData?.tempComfortC?.[1] ?? -1, 65, 0.001);
check('蚋虱致死温区下限=0°C', mosquitoData?.tempLethalC?.[0] ?? -1, 0, 0.001);
check('蚋虱致死温区上限=75°C', mosquitoData?.tempLethalC?.[1] ?? -1, 75, 0.001);

{
  const visitsToGs = 1000 / 600;
  const sweetle = critterPorts('DivergentBeetle', cfg({ provideTending: true }));
  const grubgrub = critterPorts('DivergentWorm', cfg({ provideTending: true }));
  check('甜素甲虫开启照料 → 8次/周期·只', gs(sweetle.outputs, SWEETLE_TENDING_ID), 8 * visitsToGs, 0.001);
  check('虫果果虫开启照料 → 8次/周期·只', gs(grubgrub.outputs, GRUBGRUB_TENDING_ID), 8 * visitsToGs, 0.001);
  check('其它小动物即使残留照料开关也不凭空产服务',
    gs(critterPorts('Hatch', cfg({ provideTending: true })).outputs, SWEETLE_TENDING_ID)
      + gs(critterPorts('Hatch', cfg({ provideTending: true })).outputs, GRUBGRUB_TENDING_ID),
    0,
    0.001);

  const mosquitoBase = critterPorts('Mosquito', cfg({ provideBites: false }));
  const mosquitoBites = critterPorts('Mosquito', cfg({ provideBites: true }));
  check('蚋虱开启叮咬 → 1次/周期·只', gs(mosquitoBites.outputs, MOSQUITO_BITE_ID), visitsToGs, 0.001);
  check('蚋虱开启叮咬 → 当前繁殖倍率再×2.25',
    mosquitoBites.meta.breedMul / mosquitoBase.meta.breedMul,
    2.25,
    0.001);

  const bittenHatch = critterPorts('Hatch', cfg({ receiveBites: true }));
  check('被叮小动物 → 输入2次/周期·只', gs(bittenHatch.inputs, MOSQUITO_BITE_ID), 2 * visitsToGs, 0.001);
  const cycleBittenHatch = critterPorts('Hatch', cfg({
    happinessMode: 'cycle',
    receiveBites: true,
  }));
  check('变化幸福度被叮小动物仍输入2次/周期·只',
    gs(cycleBittenHatch.inputs, MOSQUITO_BITE_ID),
    2 * visitsToGs,
    0.001);
  check('receiveBites 的幸福构成惩罚固定为−1',
    computeHappiness(cfg({ receiveBites: true }), 'Hatch'),
    computeHappiness(cfg({ receiveBites: false }), 'Hatch') - 1,
    0.001);

  const legacyMosquito = critterPorts('Mosquito', cfg({ biteBreedBoost: 0.5 }));
  const legacyHatch = critterPorts('Hatch', cfg({ biteHappyDelta: -0.5 }));
  check('旧 biteBreedBoost 不再生成叮咬输出或部分繁殖加成',
    gs(legacyMosquito.outputs, MOSQUITO_BITE_ID)
      + Math.abs(legacyMosquito.meta.breedMul - mosquitoBase.meta.breedMul),
    0,
    0.001);
  check('旧 biteHappyDelta 不再生成叮咬输入或幸福度惩罚',
    gs(legacyHatch.inputs, MOSQUITO_BITE_ID)
      + Math.abs(
        computeHappiness(cfg({ biteHappyDelta: -0.5 }), 'Hatch')
          - computeHappiness(cfg({ receiveBites: false }), 'Hatch'),
      ),
    0,
    0.001);
}

const seaHorseData = critters.find((c) => c.id === 'SeaHorse');
const seaHorseBabyData = critters.find((c) => c.id === 'SeaHorseBaby');
check('海马排泄阈值=100000', seaHorseData?.minCaloriesBeforePooping ?? 0, 100000, 0.001);
check('海马鱼苗排泄阈值=100000', seaHorseBabyData?.minCaloriesBeforePooping ?? 0, 100000, 0.001);

// U59-744825：郁闷只降低代谢，不移除基础繁殖力；痛苦才停止增长。
// 假定无狭窄/受限/暂停繁殖状态，见 docs/seahorse-reproduction-research.md。
// 覆盖实际蛋端口，防止把「不快乐不能挤奶」误写成「不快乐不能下蛋」。
{
  for (const replenish of ['adult', 'baby', 'egg'] as const) {
    for (const milked of [false, true]) {
      const base = cfg({ tame: true, fed: true, happiness: -9, happyMods: {}, foodIds: ['Pearl'], replenish, milked, eggSelfLoop: true });
      const glum = critterPorts('SeaHorse', base);
      const label = `海马 -9/${replenish}/挤奶${milked}`;
      check(`${label}：完整成年期能产1蛋`, glum.meta.eggsPerLife, 1, 1e-9);
      check(`${label}：留种后无需外部补蛋`, gs(glum.inputs, 'SeaHorseEgg'), 0, 1e-9);
      check(`${label}：留种后没有多余蛋`, gs(glum.outputs, 'SeaHorseEgg'), 0, 1e-9);
      check(`${label}：不快乐时没有卵浆`, gs(glum.outputs, 'FishMilk'), 0, 1e-9);

      const miserable = critterPorts('SeaHorse', { ...base, happiness: -10 });
      check(`${label}：降到 -10 后不产蛋`, miserable.meta.eggsPerLife, 0, 1e-9);
      check(`${label}：降到 -10 后必须补蛋`, gs(miserable.inputs, 'SeaHorseEgg') > 0 ? 1 : 0, 1, 1e-9);

      const unfed = critterPorts('SeaHorse', { ...base, fed: false });
      check(`${label}：从出生起不喂食无法产接班蛋`, unfed.meta.eggsPerLife, 0, 1e-9);
      check(`${label}：不喂食时必须补蛋`, gs(unfed.inputs, 'SeaHorseEgg') > 0 ? 1 : 0, 1, 1e-9);
    }
  }
  const separate = critterPorts('SeaHorse', cfg({
    tame: true, fed: true, happiness: -9, happyMods: {}, foodIds: ['Pearl'], replenish: 'egg', eggSelfLoop: false,
  }));
  check('海马 -9 关闭蛋自循环时显式显示补充蛋', gs(separate.inputs, 'SeaHorseEgg') > 0 ? 1 : 0, 1, 1e-9);
  check('海马 -9 关闭蛋自循环时产蛋与补充蛋守恒', gs(separate.outputs, 'SeaHorseEgg'), gs(separate.inputs, 'SeaHorseEgg'), 1e-9);
}

const glomData = critters.find((c) => c.id === 'Glom');
check('疫病章鱼舒适温区=30–100°C', glomData?.tempComfortC?.[0] === 30 && glomData?.tempComfortC?.[1] === 100 ? 1 : 0, 1, 0.001);
check('疫病章鱼致死温区=0–200°C', glomData?.tempLethalC?.[0] === 0 && glomData?.tempLethalC?.[1] === 200 ? 1 : 0, 1, 0.001);

const merpipId = 'SquirrelAquatic';
{
  const merpip = critters.find((critter) => critter.id === merpipId);
  const eggConfig = cfg({ tame: true, fed: false, happiness: 0, replenish: 'egg' });
  const natural = critterCalorieLifecycle(merpipId, eggConfig);
  const incubated = critterCalorieLifecycle(merpipId, { ...eggConfig, incubator: true });
  const turnover = cfg({ tame: true, fed: true, happiness: 4, replenish: 'adult' });
  check('树鼠鱼幼体阶段为 5 周期', natural.babyResidenceCycles, 5, 1e-9);
  check('树鼠鱼自然孵化需 20 周期', natural.eggResidenceCycles, 20, 1e-9);
  check('树鼠鱼摇篮曲孵化需 4 周期', incubated.eggResidenceCycles, 4, 1e-9);
  check('树鼠鱼出生持有 900 千卡', natural.birthCaloriesKcal, 900, 1e-9);
  check('树鼠鱼幼年消耗 50 千卡', natural.babyCaloriesBurnedKcal, 50, 1e-9);
  check('树鼠鱼成年继承 850 千卡', natural.adultEntryCaloriesKcal, 850, 1e-9);
  check('树鼠鱼卵质量为 2 kg', merpip?.eggMassKg ?? 0, 2, 1e-9);
  check('树鼠鱼卵壳占 50%', merpip?.eggShellRatio ?? 0, 0.5, 1e-9);
  check('成年补充时树鼠鱼每 95 周期更新一个繁殖席位', critterTurnoverCalculation(merpipId, turnover).deathsPerCycle, 1 / 95, 1e-9);
  check('成年补充时树鼠鱼每更新一个繁殖席位产 1 kg 蛋壳', gs(critterPorts(merpipId, turnover).outputs, 'EggShell') * 600 / 1000, 1 / 95, 1e-9);
}

// 有蛋、有幼体且使用标准卡路里的成体，统一执行出生90%→幼体10%代谢→成长继承。
{
  const affected = critters.filter((c) => !c.id.endsWith('Baby')
    && !!c.eggId && (c.babyGrowthCycles ?? 0) > 0
    && (c.maxCaloriesKcal ?? 0) > 0 && (c.caloriesPerCycle ?? 0) > 0);
  check('原有使用标准卡路里的幼体成体=52种', affected.filter((c) => c.id !== merpipId).length, 52, 0.001);
  check('树鼠鱼进入标准卡路里幼体审计', affected.filter((c) => c.id === merpipId).length, 1, 0.001);
  const invalid = affected.filter((c) => {
    const m = critterCalorieLifecycle(c.id, cfg({ tame: true, fed: false, happiness: 0 }));
    const expectedBirth = (c.maxCaloriesKcal ?? 0) * 0.9;
    const expectedBabyBurn = (c.caloriesPerCycle ?? 0) * 0.1 * (c.babyGrowthCycles ?? 0);
    return !m.hasBabyStage || !m.hasCalorieSystem
      || Math.abs(m.birthCaloriesKcal - expectedBirth) > 1e-6
      || Math.abs(m.babyCaloriesBurnedKcal - expectedBabyBurn) > 1e-6
      || Math.abs(m.adultEntryCaloriesKcal - (expectedBirth - expectedBabyBurn)) > 1e-6;
  });
  check(`全物种 出生/幼年代谢/成年继承公式${invalid.length ? `（异常：${invalid.map((c) => c.id).join(',')}）` : ''}`, invalid.length, 0, 0.001);
  check('全物种 标准幼体成长均为5周期', affected.filter((c) => c.babyGrowthCycles !== 5).length, 0, 0.001);

  const mosquito = critterCalorieLifecycle('Mosquito', cfg({ tame: true, fed: false }));
  check('例外 蚋虱有幼体阶段', mosquito.hasBabyStage ? 1 : 0, 1, 0.001);
  check('例外 蚋虱无标准卡路里系统', mosquito.hasCalorieSystem ? 1 : 0, 0, 0.001);
  check('例外 海牛无幼体阶段', critterCalorieLifecycle('Moo', cfg({})).hasBabyStage ? 1 : 0, 0, 0.001);
  check('例外 辐射蜂无标准卡路里系统', critterCalorieLifecycle('Bee', cfg({})).hasCalorieSystem ? 1 : 0, 0, 0.001);
}

// 正常蛋生物的蛋阶段进入完整生命周期，孵化器摇篮曲把该阶段缩到1/5。
{
  const eggSpecies = critters.filter((c) => !c.id.endsWith('Baby') && !!c.eggId && (c.incubationCycles ?? 0) > 0);
  check('原有正常蛋生物=53种', eggSpecies.filter((c) => c.id !== merpipId).length, 53, 0.001);
  check('树鼠鱼进入正常孵化审计', eggSpecies.filter((c) => c.id === merpipId).length, 1, 0.001);
  const invalid = eggSpecies.filter((c) => {
    const natural = critterCalorieLifecycle(c.id, cfg({ replenish: 'egg', incubator: false }));
    const incubated = critterCalorieLifecycle(c.id, cfg({ replenish: 'egg', incubator: true }));
    const postHatchCycles = natural.babyResidenceCycles + natural.adultLifeCycles;
    return !natural.hasEggStage
      || Math.abs(natural.eggResidenceCycles - (c.incubationCycles ?? 0)) > 1e-6
      || Math.abs(incubated.eggResidenceCycles - (c.incubationCycles ?? 0) / 5) > 1e-6
      || Math.abs(natural.lifeCycles - (postHatchCycles + (c.incubationCycles ?? 0))) > 1e-6
      || Math.abs(incubated.lifeCycles - (postHatchCycles + (c.incubationCycles ?? 0) / 5)) > 1e-6;
  });
  check(`全物种 自然孵化/摇篮曲×5公式${invalid.length ? `（异常：${invalid.map((c) => c.id).join(',')}）` : ''}`, invalid.length, 0, 0.001);

  const hatchNatural = critterCalorieLifecycle('Hatch', cfg({ replenish: 'egg', incubator: false }));
  const hatchIncubated = critterCalorieLifecycle('Hatch', cfg({ replenish: 'egg', incubator: true }));
  check('哈奇反编译基础孵化周期=20', hatchNatural.baseIncubationCycles, 20, 0.001);
  check('哈奇自然孵化蛋阶段=20周期', hatchNatural.eggResidenceCycles, 20, 0.001);
  check('哈奇孵化器摇篮曲蛋阶段=4周期', hatchIncubated.eggResidenceCycles, 4, 0.001);
}

// 自补充蛋壳：只计维持种群所孵化的一枚本体蛋，与可外送余蛋的下游转化分账。
{
  const adults = critters.filter((c) => !isBabyCritter(c));
  const eggSpecies = adults.filter((c) => !!c.eggId);
  const shellSpecies = eggSpecies.filter((c) => (c.eggShellRatio ?? 0) > 0);
  const zeroShellSpecies = eggSpecies.filter((c) => (c.eggShellRatio ?? 0) <= 0);
  check('蛋壳审计 原有成体实体=58', adults.filter((c) => c.id !== merpipId).length, 58, 0.001);
  check('蛋壳审计 原有有蛋物种=53', eggSpecies.filter((c) => c.id !== merpipId).length, 53, 0.001);
  check('蛋壳审计 原有自补充孵化会产蛋壳=47', shellSpecies.filter((c) => c.id !== merpipId).length, 47, 0.001);
  check('树鼠鱼进入自补充蛋壳审计', shellSpecies.filter((c) => c.id === merpipId).length, 1, 0.001);
  check('蛋壳审计 软壳蛋明确不产蛋壳=6', zeroShellSpecies.length, 6, 0.001);

  const invalidShellRates = shellSpecies.filter((c) => {
    const config = cfg({ tame: true, fed: true, happiness: 4 });
    const turnover = critterTurnoverCalculation(c.id, config);
    const port = critterPorts(c.id, config).outputs.find((candidate) => candidate.materialId === 'EggShell');
    const expectedKgPerCycle = turnover.deathsPerCycle * c.eggMassKg * c.eggShellRatio;
    return !turnover.replacementEggShell
      || !port
      || Math.abs(port.rate * 600 / 1000 - expectedKgPerCycle) > 1e-9;
  });
  check(`蛋壳审计 所有硬壳蛋物种端口=换代率×蛋质量×壳比${invalidShellRates.length ? `（异常：${invalidShellRates.map((c) => c.id).join(',')}）` : ''}`,
    invalidShellRates.length, 0, 0.001);
  const forbiddenShellPorts = [...zeroShellSpecies, ...adults.filter((c) => !c.eggId)].filter((c) => (
    critterPorts(c.id, cfg({ tame: true, fed: true, happiness: 4 })).outputs.some((port) => port.materialId === 'EggShell')
  ));
  check(`蛋壳审计 零壳比/无蛋实体不虚构蛋壳${forbiddenShellPorts.length ? `（异常：${forbiddenShellPorts.map((c) => c.id).join(',')}）` : ''}`,
    forbiddenShellPorts.length, 0, 0.001);

  const squirrelConfig = cfg({ tame: true, fed: true, happiness: 4, replenish: 'adult' });
  const squirrel = critterPorts('Squirrel', squirrelConfig);
  check('树鼠自补充蛋壳=1/95×2kg×50%', gs(squirrel.outputs, 'EggShell') * 600 / 1000, 1 / 95, 1e-9);
  check('树鼠蛋壳是多食物无关共享输出', squirrel.meta.sharedOutputs.filter((port) => port.materialId === 'EggShell').length, 1, 0.001);
  const squirrelExternalLoop = critterPorts('Squirrel', { ...squirrelConfig, eggSelfLoop: false });
  check('显式外部蛋循环不改变换代蛋壳', gs(squirrelExternalLoop.outputs, 'EggShell'), gs(squirrel.outputs, 'EggShell'), 1e-9);
  const puftShell = critterPorts('Puft', cfg({ tame: true, fed: true, happiness: 4, princeNearby: false }));
  const seaHorseShell = critterPorts('SeaHorse', cfg({ tame: true, fed: true, happiness: 5, milked: true }));
  check('飞鱼特殊繁殖仍产自补充蛋壳', gs(puftShell.outputs, 'EggShell') > 0 ? 1 : 0, 1, 0.001);
  check('海马繁殖力挤奶仍产自补充蛋壳', gs(seaHorseShell.outputs, 'EggShell') > 0 ? 1 : 0, 1, 0.001);
}
// 繁殖倍率
check('R 驯化h=4', breedMul(true, 4), 10, 0.001);
check('R 驯化h=12', breedMul(true, 12), 28, 0.001);
check('R 驯化h=4', breedMul(true, 4), 10, 0.001);
check('R 驯化h=12', breedMul(true, 12), 28, 0.001);

// 6 驯化哈奇吃土 → 700 g/s 煤（游戏经典值）
{
  const N = 6;
  const p = critterPorts('Hatch', cfg({ tame: true, happiness: 8, fed: true, foodIds: ['Dirt'] }));
  check('6哈奇 吃土 g/s', gs(p.inputs, 'Dirt') * N, 1400, 1);
  check('6哈奇 产煤 g/s', gs(p.outputs, 'Carbon') * N, 700, 1);
}

// 栓角海豹：糖心树食物不是普通 SpaceTree 材料，而是糖心树直饮容量；蔗糖兜底仍是普通材料。
{
  const seal = critterPorts('Seal', cfg({ tame: true, happiness: 8, fed: true, foodIds: [SPACE_TREE_NECTAR_FEED_ID] }));
  check('海豹 糖心树直饮输入=40kg/周期', gs(seal.inputs, SPACE_TREE_NECTAR_FEED_ID) / (1000 / 600), 40, 0.01);
  check('海豹 糖心树直饮产乙醇=40kg/周期', gs(seal.outputs, 'Ethanol') / (1000 / 600), 40, 0.01);
  check('海豹 满喂排泄糖心树种子=0.8颗/周期', flowDisplayValue('SpaceTreeSeed', gs(seal.outputs, 'SpaceTreeSeed')), 0.8, 0.001);
  check('海豹 种子是共享输出(混喂不重复)', seal.meta.sharedOutputs.some((p) => p.materialId === 'SpaceTreeSeed') ? 1 : 0, 1, 0.001);
  check('海豹 不再输入普通SpaceTree', gs(seal.inputs, 'SpaceTree'), 0, 0.001);
  const sucrose = critterPorts('Seal', cfg({ tame: true, happiness: 8, fed: true, foodIds: ['Sucrose'] }));
  check('海豹 蔗糖输入≈30.8kg/周期', gs(sucrose.inputs, 'Sucrose') / (1000 / 600), 30.8, 0.05);
  check('海豹 蔗糖喂食也排泄糖心树种子=0.8颗/周期', flowDisplayValue('SpaceTreeSeed', gs(sucrose.outputs, 'SpaceTreeSeed')), 0.8, 0.001);
  check('海豹食物列表含糖心树直饮', critterFoods('Seal').some((f) => f.id === SPACE_TREE_NECTAR_FEED_ID) ? 1 : 0, 1, 0.001);
}

// 辐射蜂巢：两模式（铀矿转换 / 活体输出）
{
  const KG = 1000 / 600;
  check('辐射蜂不再生成独立养殖过程', processById.has('c:Bee') ? 1 : 0, 0, 0.001);
  check('辐射蜂巢过程保留', processById.has('c:BeeHive') ? 1 : 0, 1, 0.001);
  const uranium = critterPorts('BeeHive', cfg({ beeHiveMode: 'uranium' }));
  check('辐射蜂巢 铀矿输入=10 kg/周期', gs(uranium.inputs, 'UraniumOre') / KG, 10, 0.001);
  check('辐射蜂巢 浓缩铀输出=9 kg/周期', gs(uranium.outputs, 'EnrichedUranium') / KG, 9, 0.001);
  const baby = critterPorts('BeeHive', cfg({ beeHiveMode: 'live', beeHiveOutput: 'baby' }));
  check('辐射蜂巢 活体幼虫=1只/周期', flowDisplayValue('LiveBeeBaby', gs(baby.outputs, 'LiveBeeBaby')), 1, 0.001);
  check('辐射蜂巢 活体模式不消耗铀矿', gs(baby.inputs, 'UraniumOre'), 0, 0.001);
  const adult = critterPorts('BeeHive', cfg({ beeHiveMode: 'live', beeHiveOutput: 'adult' }));
  check('辐射蜂巢 活体成蜂=1只/周期', flowDisplayValue('LiveBee', gs(adult.outputs, 'LiveBee')), 1, 0.001);
}

// 电弧蛞蝓：仅原种成年体发电；幸福度不直接降功率，不喂食按初始卡路里跨档后对生命周期积分。
{
  const fed = plugSlugPowerProfile(cfg({ tame: true, fed: true, happiness: 4 }));
  check('电弧蛞蝓 驯化满喂夜间峰值=1600W', fed.nightPeakW, 1600, 0.001);
  check('电弧蛞蝓 驯化满喂周期平均=200W', fed.averageW, 200, 0.001);
  const fedGlum = plugSlugPowerProfile(cfg({ tame: true, fed: true, happiness: -1 }));
  check('电弧蛞蝓 郁闷不直接降低满喂发电', fedGlum.averageW, 200, 0.001);

  const unfed = plugSlugPowerProfile(cfg({ tame: true, fed: false, happiness: 4 }));
  check('电弧蛞蝓 刚成年继承80%卡路里', critterPorts('Staterpillar', cfg({ tame: true, fed: false })).meta.adultEntryCalorieFraction, 0.8, 0.001);
  check('电弧蛞蝓 不喂成年后4周期耗尽', unfed.calorieDepleteCycles ?? 0, 4, 0.001);
  check('电弧蛞蝓 驯化不喂生命周期=14周期', unfed.lifeCycles, 14, 0.001);
  check('电弧蛞蝓 驯化不喂生命周期平均≈46.43W', unfed.averageW, 650 / 14, 0.001);

  const unfedGlum = plugSlugPowerProfile(cfg({ tame: true, fed: false, happiness: -1 }));
  check('电弧蛞蝓 郁闷不喂22周期耗尽', unfedGlum.calorieDepleteCycles ?? 0, 22, 0.001);
  check('电弧蛞蝓 郁闷不喂生命周期平均≈107.81W', unfedGlum.averageW, 3450 / 32, 0.001);

  const culled = plugSlugPowerProfile(cfg({ tame: true, fed: false, happiness: 4, cullAtCycles: 2 }));
  check('电弧蛞蝓 不喂且2周期处死跨入半功率档', culled.averageW, 187.5, 0.001);
  const wild = plugSlugPowerProfile(cfg({ tame: false, fed: true, happiness: 0 }));
  check('电弧蛞蝓 野生满喂周期平均=50W', wild.averageW, 50, 0.001);
  const baby = plugSlugPowerProfile(cfg({ tame: true, fed: true, happiness: 4, replenish: 'baby' }));
  check('电弧蛞蝓 补幼崽按95%成年体占比发电', baby.averageW, 190, 0.001);
  check('烟雾蛞蝓不是发电原种', isPlugSlug('StaterpillarGas') ? 1 : 0, 0, 0.001);
  check('海绵蛞蝓不是发电原种', isPlugSlug('StaterpillarLiquid') ? 1 : 0, 0, 0.001);
}

// 疫病章鱼：固定排污染氧；无进食/蛋/肉稳态。
{
  const KG = 1000 / 600;
  const glom = critterPorts('Glom', cfg({}));
  check('疫病章鱼 污染氧输出=6 kg/周期', gs(glom.outputs, 'ContaminatedOxygen') / KG, 6, 0.001);
  check('疫病章鱼 无输入', glom.inputs.length, 0, 0.001);
  check('疫病章鱼 无蛋净额', glom.meta.netEggsPerCycle, 0, 0.001);
  const death = driverTransformsConsuming('LiveGlom').find((transform) => transform.id === 'death:Glom');
  check('疫病章鱼 死亡路线存在', death ? 1 : 0, 1, 0.001);
  check('疫病章鱼 死亡路线每25kg活体释放3kg污氧', death?.ratio ?? 0, 3 / 25, 0.001);
  check('疫病章鱼 死亡路线可从污染氧来源发现', driverTransformsProducing('ContaminatedOxygen').some((transform) => transform.id === 'death:Glom') ? 1 : 0, 1, 0.001);
  check('活体疫病章鱼登记为计件物质', library.materials.LiveGlom?.unit === 'count' ? 1 : 0, 1, 0.001);
check('活体疫病章鱼按25kg/只换算', flowDisplayValue('LiveGlom', 25 * KG), 1, 0.001);
}

// 辐射蜂族：死亡掉落是离散路线，不混入蜂巢的稳态铀矿/活体产出。
{
  const KG = 1000 / 600;
  const adult = driverTransformsConsuming('LiveBee').find((transform) => transform.id === 'death:Bee');
  const baby = driverTransformsConsuming('LiveBeeBaby').find((transform) => transform.id === 'death:BeeBaby');
  const hive = driverTransformsConsuming('LiveBeeHive').find((transform) => transform.id === 'death:BeeHive');
  check('辐射蜂死亡路线每5kg活体掉1kg核废料', adult?.ratio ?? 0, 1 / 5, 0.001);
  check('辐射蜂幼虫死亡路线每5kg活体掉1kg核废料', baby?.ratio ?? 0, 1 / 5, 0.001);
  check('辐射蜂巢死亡路线每100kg活体掉5kg核废料', hive?.ratio ?? 0, 5 / 100, 0.001);
  check('核废料来源可发现辐射蜂三条死亡路线', driverTransformsProducing('NuclearWaste').filter((transform) => transform.id.startsWith('death:Bee')).length, 3, 0.001);
  check('活体辐射蜂按5kg/只换算', flowDisplayValue('LiveBee', 5 * KG), 1, 0.001);
  check('活体辐射蜂巢登记为计件物质', library.materials.LiveBeeHive?.unit === 'count' ? 1 : 0, 1, 0.001);
  check('活体辐射蜂巢按100kg/个换算', flowDisplayValue('LiveBeeHive', 100 * KG), 1, 0.001);
}

// 逸蜥：漂白石是食谱产物；氯气是可由所在格过压关闭的次级排放。
{
  const KG = 1000 / 600;
  const on = critterPorts('Chameleon', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['DewDrip'] }));
  const off = critterPorts('Chameleon', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['DewDrip'], chameleonChlorineEnabled: false }));
  const glum = critterPorts('Chameleon', cfg({ tame: true, fed: true, happiness: -3, foodIds: ['DewDrip'] }));
  const unfed = critterPorts('Chameleon', cfg({ tame: true, fed: false, happiness: 4 }));
  check('逸蜥 默认开启氯气=10kg/周期', gs(on.outputs, 'ChlorineGas') / KG, 10, 0.001);
  check('逸蜥 过压开关关闭氯气=0', gs(off.outputs, 'ChlorineGas'), 0, 0.001);
  check('逸蜥 关闭氯气不影响漂白石', gs(off.outputs, 'BleachStone'), gs(on.outputs, 'BleachStone'), 0.001);
  check('逸蜥 郁闷代谢20%→氯气2kg/周期', gs(glum.outputs, 'ChlorineGas') / KG, 2, 0.001);
  check('逸蜥 未喂食无氯气', gs(unfed.outputs, 'ChlorineGas'), 0, 0.001);
}

// 大嘴鱼：污水净化是显式开关，且独立于进食与代谢。
{
  const off = critterPorts('PacuCleaner', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['Algae'] }));
  const on = critterPorts('PacuCleaner', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['Algae'], pacuCleanerPurificationEnabled: true }));
  const unfed = critterPorts('PacuCleaner', cfg({ tame: true, fed: false, happiness: -3, pacuCleanerPurificationEnabled: true }));
  check('大嘴鱼 默认关闭净化无污水输入', gs(off.inputs, 'DirtyWater'), 0, 0.001);
  check('大嘴鱼 开启净化污水输入=200g/s', gs(on.inputs, 'DirtyWater'), 200, 0.001);
  check('大嘴鱼 开启净化水输出=200g/s', gs(on.outputs, 'Water'), 200, 0.001);
  check('大嘴鱼 不喂且郁闷仍净化污水=200g/s', gs(unfed.inputs, 'DirtyWater'), 200, 0.001);
  check('大嘴鱼 不喂且郁闷仍产水=200g/s', gs(unfed.outputs, 'Water'), 200, 0.001);
}

// 8 驯化帕库 幸福6 喂食 + 考虑变异：本体蛋净额(96.08%) + 热带/洁净变种蛋副产；一辈子蛋19、肉 0.4 kg/周期
{
  const N = 8;
  const EGGM = 0.75, KG = 1000 / 600;                    // 帕库系蛋质量(kg)→g/s
  const p = critterPorts('Pacu', cfg({ tame: true, happiness: 6, fed: true, foodIds: ['Algae'], considerMorphs: true }));
  const cnt = (id: string) => gs(p.outputs, id) / (EGGM * KG); // 个/周期(每只)
  check('8帕库 吃藻 g/s', gs(p.inputs, 'Algae') * N, 100, 1);
  check('8帕库 一辈子蛋 E', p.meta.eggsPerLife, 19, 0.001);
  check('8帕库 本体蛋净额(×96.08%)', p.meta.netEggsPerCycle * N, 6.9, 0.1);  // (0.95×0.9608 − 0.05)×8
  check('8帕库 热带变种蛋>0', cnt('PacuTropicalEgg') > 0 ? 1 : 0, 1, 0.001);
  check('8帕库 洁净变种蛋>0', cnt('PacuCleanerEgg') > 0 ? 1 : 0, 1, 0.001);
  // 守恒：本体净额 + 两变种 = 下蛋 − 补充 = 0.9 个/周期·只 → ×8 = 7.2
  check('8帕库 蛋守恒(本体+变种)', (p.meta.netEggsPerCycle + cnt('PacuTropicalEgg') + cnt('PacuCleanerEgg')) * N, 7.2, 0.05);
  check('8帕库 肉 kg/周期', p.meta.deathsPerCycle * N * 1, 0.4, 0.01);     // 8×(1/20)×1kg
}

// 变异（考虑变异+驯化）：按权重表拆蛋——本体蛋出净额(无输入)、变种蛋纯副产输出。
{
  const mc = (o: Partial<CritterConfig>) => cfg({ considerMorphs: true, ...o });
  const p = critterPorts('Pacu', mc({ happiness: 6, fed: true, foodIds: ['Algae'] }));
  check('本体蛋为净余(输出)', gs(p.outputs, 'PacuEgg') > 0 ? 1 : 0, 1, 0.001);
  check('本体蛋无输入(净额制)', gs(p.inputs, 'PacuEgg'), 0, 0.001);
  check('变种蛋作输出(热带)', gs(p.outputs, 'PacuTropicalEgg') > 0 ? 1 : 0, 1, 0.001);
  const hatch = critterPorts('Hatch', mc({ tame: true, happiness: 8, fed: true, foodIds: ['Dirt'] }));
  check('哈奇 石壳变种蛋>0', gs(hatch.outputs, 'HatchHardEgg') > 0 ? 1 : 0, 1, 0.001);
  check('哈奇 好运变种蛋>0', gs(hatch.outputs, 'HatchVeggieEgg') > 0 ? 1 : 0, 1, 0.001);
  const drecko = critterPorts('Drecko', mc({ tame: true, happiness: 8, fed: true }));
  check('毛鳞 光滑变种蛋>0(2%)', gs(drecko.outputs, 'DreckoPlasticEgg') > 0 ? 1 : 0, 1, 0.001);
  // 石壳哈奇养殖(变体节点)：自带 32% 漏普通哈奇蛋的副产
  const hard = critterPorts('HatchHard', mc({ tame: true, happiness: 8, fed: true, foodIds: ['Dirt'] }));
  check('石壳哈奇 漏普通哈奇蛋(32%副产)', gs(hard.outputs, 'HatchEgg') > 0 ? 1 : 0, 1, 0.001);
}

// 开关默认关 → 不拆变种(单一净蛋)；野生即使开也不拆(混合按自持)。
{
  const off = critterPorts('Pacu', cfg({ tame: true, happiness: 6, fed: true, foodIds: ['Algae'] })); // 默认 considerMorphs 关
  check('开关关 无变种蛋输出', gs(off.outputs, 'PacuTropicalEgg'), 0, 0.001);
  check('开关关 本体蛋=总净(单一)', off.meta.netEggsPerCycle, off.meta.laidPerCycle - off.meta.deathsPerCycle, 0.001);
  const wild = critterPorts('Pacu', cfg({ tame: false, happiness: 0, fed: true, foodIds: ['Algae'], considerMorphs: true }));
  check('野生开变异 仍不拆变种', gs(wild.outputs, 'PacuTropicalEgg'), 0, 0.001);
  check('野生开变异 morphSplit=false', wild.meta.morphSplit ? 1 : 0, 0, 0.001);
}

// 饲料触发变异检测：哈奇+沉积岩→石壳、哈奇+泥土→草质、毛鳞+米虱木→滑鳞、树鼠+芦苇→毛绒；非触发→null。
{
  check('哈奇+沉积岩→石壳', morphTrigger('Hatch', 'SedimentaryRock') === 'HatchHard' ? 1 : 0, 1, 0.001);
  check('哈奇+泥土→草质', morphTrigger('Hatch', 'Dirt') === 'HatchVeggie' ? 1 : 0, 1, 0.001);
  check('哈奇+砂(非触发)→null', morphTrigger('Hatch', 'Sand') === null ? 1 : 0, 1, 0.001);
  check('毛鳞+米虱木→滑鳞', morphTrigger('Drecko', 'BasicSingleHarvestPlant') === 'DreckoPlastic' ? 1 : 0, 1, 0.001);
  check('树鼠+芦苇→毛绒', morphTrigger('Squirrel', 'BasicFabricPlant') === 'SquirrelHug' ? 1 : 0, 1, 0.001);
}

// 野生帕库 喂食 幸福0：一辈子1蛋、总净≈0（自我维持；本体蛋因变异略亏 ~0.2%）
{
  const p = critterPorts('Pacu', cfg({ tame: false, happiness: 0, fed: true, foodIds: ['Algae'] }));
  check('野生帕库 一辈子蛋', p.meta.eggsPerLife, 1, 0.001);
  check('野生帕库 总净蛋≈0(自维持)', p.meta.laidPerCycle - p.meta.deathsPerCycle, 0, 0.001);
}

// 幸福度计算器：computeHappiness 加总（驯化−1 + 直饮器 + 勾选 − 拥挤 − 体温 + 手动）
check('幸福 野生裸态', computeHappiness(cfg({ tame: false, happyMods: {} })), 0, 0.001);
check('幸福 驯化裸态(−1)', computeHappiness(cfg({ tame: true, happyMods: {} })), -1, 0.001);
check('幸福 驯化+梳理+公寓', computeHappiness(cfg({ tame: true, happyMods: { groomed: true, condo: true } })), 5, 0.001);
check('幸福 满状态(灯喙鱼,梳理+公寓+新鲜+咸乳)', computeHappiness(cfg({ tame: true, feeder: 'milk', happyMods: { groomed: true, condo: true, freshAir: true } }), 'ParrotFish'), 12, 0.001);
check('幸福 拥挤超3只 −3', computeHappiness(cfg({ tame: true, happyMods: { groomed: true, crowdedOver: 3 } })), 1, 0.001); // −1+5−3
check('幸福 墨汁直饮 +3', computeHappiness(cfg({ tame: true, feeder: 'ink', happyMods: {} })), 2, 0.001); // −1+3
const pacuTreatConfig = cfg({ tame: true, fed: true, foodIds: ['FishFood'], happyMods: {} });
const jawboCookedFishConfig = cfg({ tame: true, fed: true, foodIds: ['CookedFish'], happyMods: {} });
check('帕库鱼食 自动幸福 +2', computeHappiness(pacuTreatConfig, 'Pacu'), 1, 0.001); // 驯化−1+鱼食2
check('帕库鱼三个成体变种均适用鱼食效果',
  ['Pacu', 'PacuCleaner', 'PacuTropical'].every((id) => computeHappiness(pacuTreatConfig, id) === 1) ? 1 : 0,
  1, 0.001);
check('颚鱼烤海鲜 自动幸福 +2', computeHappiness(jawboCookedFishConfig, 'PrehistoricPacu'), 1, 0.001); // 驯化−1+烤海鲜2
check('颚鱼鱼片不触发烤海鲜效果', computeHappiness(cfg({ tame: true, fed: true, foodIds: ['FishMeat'], happyMods: {} }), 'PrehistoricPacu'), -1, 0.001);
check('选中但关闭喂食不触发特制食物效果', computeHappiness({ ...pacuTreatConfig, fed: false }, 'Pacu'), -1, 0.001);
check('普通物种即使选择烤海鲜也不触发颚鱼效果', computeHappiness(jawboCookedFishConfig, 'Hatch'), -1, 0.001);
check('食物效果描述只对适用物种存在',
  critterFoodHappinessBonus('Pacu')?.foodId === 'FishFood'
    && critterFoodHappinessBonus('PrehistoricPacu')?.foodId === 'CookedFish'
    && critterFoodHappinessBonus('Hatch') === undefined ? 1 : 0,
  1, 0.001);
check('帕库鱼食生效判定读取喂食与所选食物', critterFoodHappinessBonusActive(pacuTreatConfig, 'Pacu') ? 1 : 0, 1, 0.001);
check('生效食物生成游戏状态标签',
  critterStatusTags(pacuTreatConfig, 'Pacu').some((tag) => tag.gameKey === 'CREATURES.MODIFIERS.FISHFOOD' && tag.delta === 2) ? 1 : 0,
  1, 0.001);
// 呼吸新鲜空气仅灯喙鱼(ParrotFish)：非灯喙鱼即使勾了也不计入
check('呼吸新鲜空气 灯喙鱼+2', computeHappiness(cfg({ tame: true, happyMods: { freshAir: true } }), 'ParrotFish'), 1, 0.001); // −1+2
check('呼吸新鲜空气 哈奇不计入', computeHappiness(cfg({ tame: true, happyMods: { freshAir: true } }), 'Hatch'), -1, 0.001); // 只 −1
check('happySourcesFor 灯喙鱼含新鲜空气', happySourcesFor('ParrotFish').some((s) => s.key === 'freshAir') ? 1 : 0, 1, 0.001);
check('happySourcesFor 哈奇无新鲜空气', happySourcesFor('Hatch').some((s) => s.key === 'freshAir') ? 1 : 0, 0, 0.001);

// 直饮器(喂奶器)：喂咸乳/墨汁 → 固定 5 kg/周期/只 消耗(× N)
{
  const N = 8;
  const milk = critterPorts('Pacu', cfg({ fed: true, foodIds: ['Algae'], feeder: 'milk' }));
  check('直饮器咸乳 消耗 g/s', gs(milk.inputs, 'Milk') * N, 5 * (1000 / 600) * N, 0.5);  // 5kg/周期/只
  const ink = critterPorts('Pacu', cfg({ fed: true, foodIds: ['Algae'], feeder: 'ink' }));
  check('直饮器墨汁 消耗 g/s', gs(ink.inputs, 'Ink') * N, 5 * (1000 / 600) * N, 0.5);
  const none = critterPorts('Pacu', cfg({ fed: true, foodIds: ['Algae'] }));
  check('不用直饮器 无咸乳', gs(none.inputs, 'Milk'), 0, 0.001);
}

// 散养：驯化·不喂 → 幼体出生90%卡路里，5周期按10%代谢后成年；无食物、缺蛋、饿死更快、仍掉肉。
{
  const p = critterPorts('Pacu', cfg({ tame: true, fed: false, happiness: 0 }));
  check('散养 无食物(藻=0)', gs(p.inputs, 'Algae'), 0, 0.001);
  check('散养 缺蛋(蛋为输入)', gs(p.inputs, 'PacuEgg') > 0 ? 1 : 0, 1, 0.001);
  check('散养 净蛋<0(缺口)', p.meta.netEggsPerCycle < 0 ? 1 : 0, 1, 0.001);
  check('散养 刚成年卡路里=80%', p.meta.adultEntryCalorieFraction, 0.8, 0.001);
  check('散养 饿死存活=14周期', p.meta.lifeCycles, 14, 0.1);
  check('散养 掉肉>0', gs(p.outputs, 'FishMeat') > 0 ? 1 : 0, 1, 0.001);
}

// 散养·郁闷代谢延寿（修正 2026-06-27，对齐大佬文档/游戏）：散养区故意拥挤压幸福 → 郁闷/痛苦(Metabolism−80,μ=0.2)
//  → 卡路里流失 ×0.2 → 耗粮慢 5× → 存活久。文档「壁虎散养消耗400/周期」=满代谢2000×0.2 即此。⇒ 精养供蛋不变时散养数量≈翻倍。
{
  const glum = critterPorts('DreckoPlastic', cfg({ tame: true, fed: false, happiness: -9 }));   // 郁闷
  check('散养滑鳞 郁闷存活=32(22+10)', glum.meta.lifeCycles, 32, 0.05);
  check('散养滑鳞 郁闷有粮期=22', glum.meta.breedWin1Cycles, 22, 0.05);
  check('散养滑鳞 郁闷死亡率=1/32', glum.meta.deathsPerCycle, 1 / 32, 0.001);
  const neutral = critterPorts('DreckoPlastic', cfg({ tame: true, fed: false, happiness: 0 })); // 满足(对照,μ=1不变)
  check('散养滑鳞 满足存活=14(μ=1)', neutral.meta.lifeCycles, 14, 0.05);
  check('散养滑鳞 郁闷数量是满足的 32/14 倍', neutral.meta.deathsPerCycle / glum.meta.deathsPerCycle, 32 / 14, 0.01);
  const miser = critterPorts('Pacu', cfg({ tame: true, fed: false, happiness: -12 }));          // 痛苦也 μ=0.2(繁殖停但仍延寿)
  check('散养帕库 痛苦延寿但不超过20周期成年寿命', miser.meta.lifeCycles, 20, 0.05);
}

// 种群分解：卡片数量 N 表示完整生命周期总数。补蛋时蛋、幼崽、成年三段合计仍为 N。
// 补刚成年则幼体在区外养到成年，本节点只显示成年；三种方式的成年入场卡路里相同。
{
  const N = 10.09; // 图例 散养成年数
  const mixed = critterPopulation('Drecko', cfg({ tame: true, fed: false, happiness: -15, replenish: 'baby' }), N);
  check('种群 混合区 成年=N×32/37', mixed.adults, N * 32 / 37, 0.02);
  check('种群 补幼崽不含蛋阶段', mixed.eggs, 0, 0.001);
  check('种群 混合区 幼崽=N×5/37', mixed.babies, N * 5 / 37, 0.02);
  check('种群 混合区 活体(幼+成)=N', mixed.live, N, 0.02);
  check('种群 补幼崽总数=活体N', mixed.total, N, 0.02);
  check('种群 混合区 mixed=1', mixed.mixed ? 1 : 0, 1, 0.001);
  const eggNatural = critterPopulation('Drecko', cfg({ tame: true, fed: false, happiness: -15, replenish: 'egg', incubator: false }), N);
  check('种群 补蛋自然孵化=30周期', eggNatural.effectiveIncubationCycles, 30, 0.001);
  check('种群 补蛋蛋库存=N×30/67', eggNatural.eggs, N * 30 / 67, 0.02);
  check('种群 补蛋活体=N×37/67', eggNatural.live, N * 37 / 67, 0.02);
  check('种群 补蛋三阶段总数=N', eggNatural.total, N, 0.001);
  const eggIncubator = critterPopulation('Drecko', cfg({ tame: true, fed: false, happiness: -15, replenish: 'egg', incubator: true }), N);
  check('种群 孵化器摇篮曲30/5=6周期', eggIncubator.effectiveIncubationCycles, 6, 0.001);
  check('种群 孵化器蛋库存=N×6/43', eggIncubator.eggs, N * 6 / 43, 0.02);
  check('种群 孵化器三阶段总数=N', eggIncubator.total, N, 0.001);
  check('种群 孵化器平均占用=蛋库存', eggIncubator.incubators, eggIncubator.eggs, 0.001);
  check('种群 孵化器实体数量向上取整=2', eggIncubator.incubatorBuildings, 2, 0.001);
  // 补刚成年(分离式好设计)→本区只成年,不分解
  const sep = critterPopulation('Drecko', cfg({ tame: true, fed: false, happiness: -15, replenish: 'adult' }), N);
  check('种群 分离式 成年=N', sep.adults, N, 0.001);
  check('种群 分离式 蛋=0', sep.eggs, 0, 0.001);
  check('种群 分离式 幼崽=0', sep.babies, 0, 0.001);
  check('种群 分离式 mixed=0', sep.mixed ? 1 : 0, 0, 0.001);
  // 缓螺(Snail)：粘蛋白(液,15基础/30干地·乘数野生0.25/不快乐0.5) + 缓螺壳(蜕壳,快乐+喂食 10kg/周期)。反编译校准。
{
  const KG = 1000 / 600;
  const kgcyc = (p: { outputs: { materialId: string; rate: number }[] }, id: string) => gs(p.outputs, id) / KG;
  // 驯化·喂食·快乐(h4)·泡液(默认)：粘蛋白15、缓螺壳10
  const happy = critterPorts('Snail', cfg({ tame: true, fed: true, happiness: 4 }));
  check('缓螺 泡液快乐 粘蛋白=15', kgcyc(happy, 'Mucus'), 15, 0.01);
  check('缓螺 快乐+喂食 缓螺壳=10', kgcyc(happy, 'SnailShell'), 10, 0.01);
  // 干地 → 粘蛋白30
  const dry = critterPorts('Snail', cfg({ tame: true, fed: true, happiness: 4, habitat: 'dryland' }));
  check('缓螺 干地 粘蛋白=30', kgcyc(dry, 'Mucus'), 30, 0.01);
  check('缓螺 干地 缓螺壳仍=10(壳与栖息无关)', kgcyc(dry, 'SnailShell'), 10, 0.01);
  // 不快乐(h0,中性 still 不快乐 tag? h≤−1 才×0.5)：h=-3 郁闷 → 粘蛋白×0.5=7.5、无壳
  const glum = critterPorts('Snail', cfg({ tame: true, fed: true, happiness: -3 }));
  check('缓螺 郁闷 粘蛋白×0.5=7.5', kgcyc(glum, 'Mucus'), 7.5, 0.01);
  check('缓螺 郁闷(幸福<1) 无缓螺壳', kgcyc(glum, 'SnailShell'), 0, 0.001);
  // 中性(h0,幸福<1)：无壳(需幸福≥1)，粘蛋白满额(h>−1 → ×1)
  const neutral = critterPorts('Snail', cfg({ tame: true, fed: true, happiness: 0 }));
  check('缓螺 中性 粘蛋白×1=15', kgcyc(neutral, 'Mucus'), 15, 0.01);
  check('缓螺 中性(幸福<1) 无缓螺壳', kgcyc(neutral, 'SnailShell'), 0, 0.001);
  // 不喂(快乐但饿)→ 无壳(蜕壳要不饿)，粘蛋白照常(不受食物门控)
  const unfed = critterPorts('Snail', cfg({ tame: true, fed: false, happiness: 4 }));
  check('缓螺 不喂 无缓螺壳(蜕壳要喂饱)', kgcyc(unfed, 'SnailShell'), 0, 0.001);
  check('缓螺 不喂 粘蛋白照常15(不受食物门控)', kgcyc(unfed, 'Mucus'), 15, 0.01);
  // 野生 → 粘蛋白×0.25=3.75、无壳(野生不快乐)
  const wild = critterPorts('Snail', cfg({ tame: false, fed: true, happiness: 0 }));
  check('缓螺 野生 粘蛋白×0.25=3.75', kgcyc(wild, 'Mucus'), 3.75, 0.01);
  // 金螺变体：蜕金螺壳
  const iron = critterPorts('SnailIron', cfg({ tame: true, fed: true, happiness: 4 }));
  check('金螺 快乐+喂食 蜕金螺壳=10', kgcyc(iron, 'SnailIronShell'), 10, 0.01);
  // 非缓螺物种无粘蛋白/壳
  check('哈奇 无粘蛋白', kgcyc(critterPorts('Hatch', cfg({ tame: true, fed: true, happiness: 4 })), 'Mucus'), 0, 0.001);
}

// 木壳蟹：死亡壳、幼体成熟壳、成年周期脱壳是三条独立机制，最终聚合为唯一木蟹壳端口。
{
  const KG = 1000 / 600;
  const kgcyc = (p: { outputs: { materialId: string; rate: number }[] }, id: string) => gs(p.outputs, id) / KG;
  const happy = critterPorts('CrabWood', cfg({
    tame: true,
    fed: true,
    happiness: 4,
    replenish: 'adult',
    crabWoodMoltCell: 'nonEthanol',
  }));
  check('木壳蟹 补刚成年占栏=95周期', happy.meta.lifeCycles, 95, 0.001);
  check('木壳蟹 死亡壳=500/95', happy.meta.crabDeathShellPerCycleKg ?? 0, 500 / 95, 1e-9);
  check('木壳蟹 成熟壳=50/95', happy.meta.crabMaturationShellPerCycleKg ?? 0, 50 / 95, 1e-9);
  check('木壳蟹 快乐+喂食+非乙醇格 周期脱壳=100', happy.meta.crabPeriodicShellPerCycleKg ?? 0, 100, 1e-9);
  check('木壳蟹 三类木蟹壳聚合=100+550/95', kgcyc(happy, 'CrabWoodShell'), 100 + 550 / 95, 1e-9);
  check('木壳蟹 木蟹壳只有一个共享端口', happy.meta.sharedOutputs.filter((port) => port.materialId === 'CrabWoodShell').length, 1, 0.001);

  const glum = critterPorts('CrabWood', cfg({
    tame: true,
    fed: true,
    happiness: -1,
    replenish: 'adult',
    crabWoodMoltCell: 'nonEthanol',
  }));
  check('木壳蟹 郁闷不周期脱壳但保留死亡+成熟壳', kgcyc(glum, 'CrabWoodShell'), 550 / 95, 1e-9);
  check('木壳蟹 郁闷仍掉1200kcal生壳肉/95周期≈13 kcal/周期（界面取整）', flowDisplayValue('ShellfishMeat', gs(glum.outputs, 'ShellfishMeat')), 13, 0.001);

  const ethanol = critterPorts('CrabWood', cfg({
    tame: true,
    fed: true,
    happiness: 4,
    replenish: 'adult',
    crabWoodMoltCell: 'ethanol',
  }));
  check('木壳蟹 乙醇格阻止周期脱壳', ethanol.meta.crabPeriodicShellPerCycleKg ?? 0, 0, 1e-9);
  check('木壳蟹 乙醇格仍保留死亡+成熟壳', kgcyc(ethanol, 'CrabWoodShell'), 550 / 95, 1e-9);

  const mixed = critterPorts('CrabWood', cfg({
    tame: true,
    fed: true,
    happiness: 4,
    replenish: 'baby',
    crabWoodMoltCell: 'nonEthanol',
  }));
  check('木壳蟹 补幼崽周期脱壳按成年占比95%折算', mixed.meta.crabPeriodicShellPerCycleKg ?? 0, 95, 1e-9);
  check('木壳蟹 补幼崽总壳=95+(500+50)/100', kgcyc(mixed, 'CrabWoodShell'), 100.5, 1e-9);

  const live = critterPorts('CrabWood', cfg({
    tame: true,
    fed: true,
    happiness: 4,
    replenish: 'adult',
    crabWoodMoltCell: 'nonEthanol',
    deathProduct: 'live',
  }));
  check('木壳蟹 活取不再计死亡壳', live.meta.crabDeathShellPerCycleKg ?? 0, 0, 1e-9);
  check('木壳蟹 活取仍保留成熟+周期脱壳', kgcyc(live, 'CrabWoodShell'), 100 + 50 / 95, 1e-9);
  check('木壳蟹 活取仍输出活体', gs(live.outputs, 'LiveCrabWood') > 0 ? 1 : 0, 1, 0.001);
}

// 抛壳蟹：死亡壳与幼体成熟时的 30kg 蟹壳聚合；成年体没有周期脱壳组件。
{
  const KG = 1000 / 600;
  const kgcyc = (p: { outputs: { materialId: string; rate: number }[] }, id: string) => gs(p.outputs, id) / KG;
  const adult = critterPorts('Crab', cfg({
    tame: true,
    fed: true,
    happiness: 4,
    replenish: 'adult',
  }));
  check('抛壳蟹 补刚成年占栏=95周期', adult.meta.lifeCycles, 95, 0.001);
  check('抛壳蟹 死亡壳=60/95', adult.meta.crabDeathShellPerCycleKg ?? 0, 60 / 95, 1e-9);
  check('抛壳蟹 成熟脱壳=30/95', adult.meta.crabMaturationShellPerCycleKg ?? 0, 30 / 95, 1e-9);
  check('抛壳蟹 没有成年周期脱壳', adult.meta.crabPeriodicShellPerCycleKg ?? 0, 0, 1e-9);
  check('抛壳蟹 蟹壳聚合=(60+30)/95', kgcyc(adult, 'CrabShell'), 90 / 95, 1e-9);
  check('抛壳蟹 蟹壳只有一个共享端口', adult.meta.sharedOutputs.filter((port) => port.materialId === 'CrabShell').length, 1, 0.001);

  const baby = critterPorts('Crab', cfg({
    tame: true,
    fed: true,
    happiness: 4,
    replenish: 'baby',
  }));
  check('抛壳蟹 补幼崽总壳=(60+30)/100', kgcyc(baby, 'CrabShell'), 0.9, 1e-9);

  const live = critterPorts('Crab', cfg({
    tame: true,
    fed: true,
    happiness: 4,
    replenish: 'adult',
    deathProduct: 'live',
  }));
  check('抛壳蟹 活取不再计死亡壳', live.meta.crabDeathShellPerCycleKg ?? 0, 0, 1e-9);
  check('抛壳蟹 活取仍保留成熟脱壳', kgcyc(live, 'CrabShell'), 30 / 95, 1e-9);
  check('抛壳蟹 活取仍输出活体', gs(live.outputs, 'LiveCrab') > 0 ? 1 : 0, 1, 0.001);
}

// 田鼠(Mole)族 spaceRequiredPerCreature=0 → 永不拥挤：无「拥挤」幸福项；其余物种正常会拥挤
  check('田鼠 不会拥挤', canOvercrowd('Mole') ? 1 : 0, 0, 0.001);
  check('珍馐田鼠 不会拥挤', canOvercrowd('MoleDelicacy') ? 1 : 0, 0, 0.001);
  check('哈奇 会拥挤', canOvercrowd('Hatch') ? 1 : 0, 1, 0.001);
  check('热带帕库 会拥挤(spaceTiles null→fallback spaceRequired)', canOvercrowd('PacuTropical') ? 1 : 0, 1, 0.001);
  // 田鼠即使配了 crowdedOver 也不扣幸福；状态标签也不显拥挤
  check('田鼠 crowdedOver 不扣幸福', computeHappiness(cfg({ tame: true, happyMods: { groomed: true, crowdedOver: 5 } }), 'Mole'), computeHappiness(cfg({ tame: true, happyMods: { groomed: true } }), 'Mole'), 0.001);
  check('田鼠 无拥挤状态标签', critterStatusTags(cfg({ tame: true, happyMods: { crowdedOver: 5 } }), 'Mole').some((t) => t.name === '拥挤') ? 1 : 0, 0, 0.001);
  check('哈奇 crowdedOver 照常扣幸福', computeHappiness(cfg({ tame: true, happyMods: { crowdedOver: 5 } }), 'Hatch'), computeHappiness(cfg({ tame: true, happyMods: {} }), 'Hatch') - 5, 0.001);

  // 补幼崽会把5周期幼体计入卡片数量，因此总占栏变长，成年产出按成年占比32/37折算。
  const a = critterPorts('DreckoPlastic', cfg({ tame: true, fed: false, happiness: -9, replenish: 'adult' }));
  const b = critterPorts('DreckoPlastic', cfg({ tame: true, fed: false, happiness: -9, replenish: 'baby' }));
  check('补刚成年 散养成年期=32', a.meta.lifeCycles, 32, 0.001);
  check('补幼崽 散养总占栏=37', b.meta.lifeCycles, 37, 0.001);
  check('补幼崽 散养塑料=补成年×32/37', (b.outputs.find((o) => o.materialId === 'Polypropylene')?.rate ?? 0), (a.outputs.find((o) => o.materialId === 'Polypropylene')?.rate ?? 0) * 32 / 37, 0.001);
  // 喂食补幼崽:成年<N(N=活体含幼崽),成+幼=N
  const fedBaby = critterPopulation('Drecko', cfg({ tame: true, fed: true, happiness: 4, replenish: 'baby' }), N);
  check('种群 喂食补幼崽 成+幼=N(活体)', fedBaby.adults + fedBaby.babies, N, 0.02);
}

// 野生不喂：不饿死(无饥饿惩罚)→ 整个20周期成年期繁殖 → 一辈子1蛋、净≈0(自我维持)。
{
  const p = critterPorts('Pacu', cfg({ tame: false, fed: false, happiness: 0 }));
  check('野生不喂 补刚成年存活=成年寿命20', p.meta.lifeCycles, 20, 0.1);
  check('野生不喂 一辈子1蛋(整成年期繁殖)', p.meta.eggsPerLife, 1, 0.001);
  check('野生不喂 总净≈0(自维持,不缺蛋)', p.meta.laidPerCycle - p.meta.deathsPerCycle, 0, 0.001);
}

// 驯化·不喂·分段 R 精算（反编译：食物不门控繁殖，停繁殖只在痛苦 h≤−10；OUT_OF_CALORIES 幸福−10、再10周期饿死）。
//  有粮期 R1=breedMul(h) + 饿肚期 R2=breedMul(h−10) 分段积累 Fertility；梳理(h>0)→饿肚期不痛苦→照常下蛋直到饿死。
{
  // 哈奇 h12 不喂：成年入场卡路里80%，有粮8.5周期；238 + 饿肚55 = 293，⌊293/60⌋=4蛋。
  const hatch = critterPorts('Hatch', cfg({ tame: true, fed: false, happiness: 12 }));
  check('驯化不喂 哈奇h12 分段下4蛋', hatch.meta.eggsPerLife, 4, 0.001);
  check('哈奇h12 饿肚期R2=5.5(h−10=2)', hatch.meta.breedMul2, 5.5, 0.001);
  // 帕库 h12 不喂：有粮4周期×28 + 饿肚10周期×5.5 = 167，⌊167/15⌋=11蛋。
  const pacu = critterPorts('Pacu', cfg({ tame: true, fed: false, happiness: 12 }));
  check('驯化不喂 帕库h12 分段下11蛋', pacu.meta.eggsPerLife, 11, 0.001);
}

// 田鼠(Mole)「只摸不喂」= 驯化·不喂·已梳理(h>0)：饿肚期幸福−6=郁闷(非痛苦)→ 照常下蛋直到饿死 → ~1蛋自维持纯肉场。
//  反编译核对(2026-06-27)：baseFertileCycles=60、unfedDeplete=9、unfedSurvivalTame=19、spaceRequired=0(永不拥挤)。
{
  // 已梳理 h4：成年入场后有粮8.5周期，85 + 饿肚10 = 95，仍为1蛋自维持。
  const groomed = critterPorts('Mole', cfg({ tame: true, fed: false, happiness: 4 }));
  check('田鼠只摸不喂 有粮期8.5周期', groomed.meta.breedWin1Cycles, 8.5, 0.001);
  check('田鼠只摸不喂 饿肚期10周期', groomed.meta.breedWin2Cycles, 10, 0.001);
  check('田鼠只摸不喂 饿肚期R2=1(郁闷不停)', groomed.meta.breedMul2, 1, 0.001);
  check('田鼠只摸不喂 一辈子1蛋', groomed.meta.eggsPerLife, 1, 0.001);
  check('田鼠只摸不喂 净蛋≈0(自维持非缺蛋)', groomed.meta.netEggsPerCycle, 0, 0.001);
  check('田鼠只摸不喂 不要求供蛋(无蛋输入)', gs(groomed.inputs, 'MoleEgg'), 0, 0.001);
  check('田鼠只摸不喂 掉肉>0(纯肉场)', gs(groomed.outputs, 'Meat') > 0 ? 1 : 0, 1, 0.001);
  // 未梳理 h0(对照)：饿肚期幸福−10=痛苦→R2=0→只有粮期 9×1=9 ÷60=0 蛋 → 缺蛋(需供入)
  const ungroomed = critterPorts('Mole', cfg({ tame: true, fed: false, happiness: 0 }));
  check('田鼠不摸不喂 R2=0(痛苦停)', ungroomed.meta.breedMul2, 0, 0.001);
  check('田鼠不摸不喂 0蛋', ungroomed.meta.eggsPerLife, 0, 0.001);
  check('田鼠不摸不喂 缺蛋(净<0)', ungroomed.meta.netEggsPerCycle < 0 ? 1 : 0, 1, 0.001);
}

// 剪毛：连续剪 = dropMass/生长周期；初始成长度高→首剪便宜。Drecko 芦苇纤维~0.25、Glossy 塑料~50 kg/周期/只。
{
  const expectedShearableIds = ['Drecko', 'DreckoPlastic', 'GlassDeer', 'GoldBelly', 'IceBelly', 'MoleDelicacy', 'Raptor', 'SeaTurtle', 'WoodDeer'];
  const actualShearableIds = critters.filter((c) => !!c.shear).map((c) => c.id);
  check('反编译可剪毛成体共9种', actualShearableIds.length, expectedShearableIds.length, 0.001);
  for (const id of expectedShearableIds) check(`剪毛表包含 ${id}`, actualShearableIds.includes(id) ? 1 : 0, 1, 0.001);
  const KG = 1000 / 600;
  const kgcyc = (p: { outputs: { materialId: string; rate: number }[] }, id: string) => gs(p.outputs, id) / KG;
  const drecko = critterPorts('Drecko', cfg({ tame: true, fed: true, happiness: 8 }));
  check('毛鳞 芦苇纤维~0.25 kg/周期', kgcyc(drecko, 'BasicFabric'), 0.26, 0.03);  // 略高于0.25(初始90%头剪)
  check('滑鳞壁虎正常孵化后首次鳞片为100%',
    critters.find((c) => c.id === 'DreckoPlastic')?.shear?.initialPct ?? -1, 1, 0.001);
  const glossy = critterPorts('DreckoPlastic', cfg({ tame: true, fed: true, happiness: 8 }));
  check('滑鳞 塑料~50 kg/周期', kgcyc(glossy, 'Polypropylene'), 50.7, 1);
  check('滑鳞100%初始鳞片可在刚成年后立即首剪',
    critterPorts('DreckoPlastic', cfg({ tame: true, fed: true, happiness: 8, cullAtCycles: 0.1 })).meta.shearsPerLife,
    1, 0.001);
  check('野生毛鳞的ScaleGrowth额外降为0.25倍',
    critterPorts('Drecko', cfg({ tame: false, fed: false, happiness: 0 })).meta.shearGrowthCycles ?? 0,
    32, 0.001);
  check('痛苦毛鳞停止ScaleGrowth与剪毛产出',
    kgcyc(critterPorts('Drecko', cfg({ tame: true, fed: true, happiness: -10 })), 'BasicFabric'),
    0, 0.001);
  const raptorNat = critterPorts('Raptor', cfg({ tame: true, fed: true, happiness: 8 }));
  check('霸王鹦 自然 羽毛~1 kg/周期(连续率)', kgcyc(raptorNat, 'FeatherFabric'), 1.0, 0.05);
  check('郁闷霸王鹦按成人代谢0.2把长羽周期拉长到20周期',
    critterPorts('Raptor', cfg({ tame: true, fed: true, happiness: -1 })).meta.shearGrowthCycles ?? 0,
    20, 0.001);
  check('野生霸王鹦同时受代谢0.25与ScaleGrowth0.25，长羽周期64周期',
    critterPorts('Raptor', cfg({ tame: false, fed: true, happiness: 0 })).meta.shearGrowthCycles ?? 0,
    64, 0.001);
  check('痛苦WellFed剪毛物种停止生长',
    kgcyc(critterPorts('Raptor', cfg({ tame: true, fed: true, happiness: -10 })), 'FeatherFabric'),
    0, 0.001);
  const glassWrongFood = critterPorts('GlassDeer', cfg({ fed: true, foodIds: ['PrickleFruit'] }));
  const glassKatairite = critterPorts('GlassDeer', cfg({ fed: true, foodIds: ['Katairite'] }));
  check('碎晶狐鹿只有吃深渊晶石才长玻璃角',
    kgcyc(glassWrongFood, 'Glass') === 0 && kgcyc(glassKatairite, 'Glass') > 0 ? 1 : 0, 1, 0.001);
  const glassMixed = critterPorts('GlassDeer', cfg({ fed: true, foodIds: ['Katairite', 'PrickleFruit'] }));
  const katairiteBranch = glassMixed.meta.foodPorts.find((port) => port.foodId === 'Katairite');
  const prickleBranch = glassMixed.meta.foodPorts.find((port) => port.foodId === 'PrickleFruit');
  check('碎晶狐鹿多食物时玻璃输出只挂深渊晶石分支',
    katairiteBranch?.extraOutputs?.some((port) => port.materialId === 'Glass') === true
    && !prickleBranch?.extraOutputs?.some((port) => port.materialId === 'Glass')
    && !glassMixed.meta.sharedOutputs.some((port) => port.materialId === 'Glass') ? 1 : 0,
    1, 0.001);
  check('皇犸兔只有吃胡萝卜薯条才长头冠',
    kgcyc(critterPorts('GoldBelly', cfg({ fed: true, foodIds: ['Carrot'] })), 'GoldBellyCrown') === 0
    && kgcyc(critterPorts('GoldBelly', cfg({ fed: true, foodIds: ['FriesCarrot'] })), 'GoldBellyCrown') > 0 ? 1 : 0,
    1, 0.001);
  const turtle = critterPorts('SeaTurtle', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['SeaFairy'] }));
  check('矿甲龟 满喂剪铁矿=250/10=25 kg/周期', kgcyc(turtle, 'IronOre'), 25, 0.001);
  const delicacy = critterPorts('MoleDelicacy', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['Regolith'] }));
  check('珍馐田鼠 适温食物产滋补根', kgcyc(delicacy, 'GingerConfig') > 0 ? 1 : 0, 1, 0.001);
  check('珍馐田鼠 适温长满=8周期', delicacy.meta.shearGrowthCycles ?? 0, 8, 0.001);
  const delicacyStunted = critterPorts('MoleDelicacy', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['Regolith'], shearGrowth: 'stunted' }));
  check('珍馐田鼠 非适温长满=40周期', delicacyStunted.meta.shearGrowthCycles ?? 0, 40, 0.001);
  check('珍馐田鼠ElementGrowth不受野性与痛苦ScaleGrowth倍率影响',
    critterPorts('MoleDelicacy', cfg({ tame: false, fed: true, happiness: -10, foodIds: ['Regolith'] })).meta.shearGrowthCycles ?? 0,
    8, 0.001);
  check('珍馐田鼠 不喂时不长刺毛', gs(critterPorts('MoleDelicacy', cfg({ tame: true, fed: false, happiness: 4 })).outputs, 'GingerConfig'), 0, 0.001);
  check('剪毛关 → 无剪毛产物', gs(critterPorts('Drecko', cfg({ tame: true, fed: true, happiness: 8, shear: false })).outputs, 'BasicFabric'), 0, 0.001);
  check('不喂 wellfed型不长鳞(霸王鹦)', gs(critterPorts('Raptor', cfg({ tame: true, fed: false, happiness: 8 })).outputs, 'FeatherFabric'), 0, 0.001);
}

// 处死年龄：缩短占栏 → 死亡率=1/处死、肉↑、剪毛次数受限。霸王鹦 喂一口剪一次即杀(初始90%→cull@2 得1次剪毛)。
{
  const KG = 1000 / 600;
  const r = critterPorts('Raptor', cfg({ tame: true, fed: true, happiness: 8, cullAtCycles: 2 }));
  check('霸王鹦 cull@2 死亡率=0.5', r.meta.deathsPerCycle, 0.5, 0.001);
  check('霸王鹦 cull@2 剪毛=1次', r.meta.shearsPerLife, 1, 0.001);
  check('霸王鹦 cull@2 羽毛=2 kg/周期(1次×4÷2)', gs(r.outputs, 'FeatherFabric') / KG, 2, 0.01);
  check('霸王鹦 cull@2 肉=2.5 kg/周期(5÷2)', gs(r.outputs, 'DinosaurMeat') / KG, 2.5, 0.01);
  check('霸王鹦 cull@2 已处死(<自然)', r.meta.culled ? 1 : 0, 1, 0.001);
  // 处死年龄 ≥ 自然 → 无效（不截断）
  const big = critterPorts('Hatch', cfg({ tame: true, fed: true, happiness: 8, foodIds: ['Sand'], cullAtCycles: 999 }));
  check('处死≥自然 不截断', big.meta.culled ? 1 : 0, 0, 0.001);
  // 提前处死 → 死亡率↑ → 肉↑（Hatch cull@10 → 死亡率0.1）
  const h = critterPorts('Hatch', cfg({ tame: true, fed: true, happiness: 8, foodIds: ['Sand'], cullAtCycles: 10 }));
  check('Hatch cull@10 死亡率=0.1', h.meta.deathsPerCycle, 0.1, 0.001);
}

// 阶段代谢：成年100%、幼崽10%、蛋0%；补刚成年(默认)不打折。
{
  const adult = critterPorts('Pacu', cfg({ tame: true, fed: true, happiness: 6, foodIds: ['Algae'], replenish: 'adult' }));
  const baby = critterPorts('Pacu', cfg({ tame: true, fed: true, happiness: 6, foodIds: ['Algae'], replenish: 'baby' }));
  const egg = critterPorts('Pacu', cfg({ tame: true, fed: true, happiness: 6, foodIds: ['Algae'], replenish: 'egg', incubator: true }));
  check('补刚成年 无幼崽折扣(feedMul=μ)', adult.meta.feedMul, adult.meta.metabolismMul, 0.001);
  check('补刚成年 幼崽占比=0', adult.meta.babyFrac, 0, 0.001);
  // Pacu 寿命25/幼体5 → 补幼崽占比0.2 → feedMul=μ×(1−0.9×0.2)=μ×0.82
  check('补幼崽 占比=0.2(5÷25)', baby.meta.babyFrac, 0.2, 0.001);
  check('补幼崽 feedMul=μ×0.82', baby.meta.feedMul, adult.meta.metabolismMul * 0.82, 0.001);
  check('补幼崽 吃料↓18%', gs(baby.inputs, 'Algae'), gs(adult.inputs, 'Algae') * 0.82, 0.001);
  // Pacu 孵化器蛋阶段1周期，总周期26 → (成年20 + 幼崽5×10% + 蛋1×0%)/26。
  check('补充蛋 孵化器阶段=1周期', egg.meta.eggResidenceCycles, 1, 0.001);
  check('补充蛋 feedMul=μ×20.5/26', egg.meta.feedMul, adult.meta.metabolismMul * 20.5 / 26, 0.001);
  check('补充蛋 蛋阶段按0%稀释食物消耗', gs(egg.inputs, 'Algae'), gs(adult.inputs, 'Algae') * 20.5 / 26, 0.001);

  const cleaner = critterPorts('PacuCleaner', cfg({
    tame: true,
    fed: true,
    foodIds: ['Algae'],
    replenish: 'egg',
    incubator: false,
    pacuCleanerPurificationEnabled: true,
  }));
  const cleanerLiveShare = cleaner.meta.popAdultsPerCount + cleaner.meta.popBabiesPerCount;
  check('补充蛋 固定净化在蛋阶段也为0', gs(cleaner.inputs, 'DirtyWater'), 200 * cleanerLiveShare, 0.001);
  check('补充蛋 固定产水在蛋阶段也为0', gs(cleaner.outputs, 'Water'), 200 * cleanerLiveShare, 0.001);
  check('补充蛋 蛋+幼崽+成年占比严格为1',
    cleaner.meta.popEggsPerCount + cleaner.meta.popBabiesPerCount + cleaner.meta.popAdultsPerCount,
    1,
    1e-9);
}

// 养殖区块：状态标签 + 圈养设施 + 目标幸福度反推拥挤
{
  const c = cfg({ tame: true, fed: true, happiness: 4, feeder: 'milk', happyMods: { groomed: true, condo: true } });
  const tags = critterStatusTags(c, 'Hatch');
  check('状态标签 含温顺', tags.some((t) => t.name === '温顺') ? 1 : 0, 1, 0.001);
  check('状态标签 含打扮+5', tags.some((t) => t.name === '打扮' && t.delta === 5) ? 1 : 0, 1, 0.001);
  check('状态标签 含舒适+1', tags.some((t) => t.name === '舒适' && t.delta === 1) ? 1 : 0, 1, 0.001);
  check('状态标签 含补水咸乳+5', tags.some((t) => t.name.includes('咸乳') && t.delta === 5) ? 1 : 0, 1, 0.001);
  check('哈奇 无呼吸新鲜空气标签', critterStatusTags(cfg({ tame: true, happyMods: { freshAir: true } }), 'Hatch').some((t) => t.name === '呼吸新鲜空气') ? 1 : 0, 0, 0.001);
  const fac = critterFacilities(c, 'Hatch');
  check('设施 驯化:喂食器+直饮器+梳理站+公寓=4', fac.length, 4, 0.001);
  check('散养(不喂)无喂食器', critterFacilities(cfg({ fed: false, happyMods: {} }), 'Hatch').some((f) => f.building === 'CreatureFeeder') ? 1 : 0, 0, 0.001);
  check('补充蛋+孵化器 显示孵化器设施', critterFacilities(cfg({ replenish: 'egg', incubator: true }), 'Hatch').some((f) => f.building === 'EggIncubator') ? 1 : 0, 1, 0.001);
  check('补充蛋自然孵化 不显示孵化器设施', critterFacilities(cfg({ replenish: 'egg', incubator: false }), 'Hatch').some((f) => f.building === 'EggIncubator') ? 1 : 0, 0, 0.001);
  // 野生：喂食器/梳理站会驯化 → 不显（即使 fed+groomed）；直饮器/公寓不减野性 → 仍显
  const wild = critterFacilities({ ...c, tame: false }, 'Hatch');
  check('野生 无喂食器(地面投喂)', wild.some((f) => f.building === 'CreatureFeeder') ? 1 : 0, 0, 0.001);
  check('野生 无梳理站(梳理会驯化)', wild.some((f) => f.building === 'RanchStation') ? 1 : 0, 0, 0.001);
  check('野生 仍有直饮器+公寓(不减野性)', wild.length, 2, 0.001);
  check('野生 无打扮标签', critterStatusTags({ ...c, tame: false }, 'Hatch').some((t) => t.name === '打扮') ? 1 : 0, 0, 0.001);
  const wildTooltip = critterStatusTags({ ...c, tame: false }, 'Hatch').find((t) => t.name === '野性')?.tooltip ?? '';
  check('野生提示区分代谢×0.25与繁殖×1', wildTooltip.includes('代谢 ×0.25、繁殖 ×1') && !wildTooltip.includes('代谢/繁殖 ×0.25') ? 1 : 0, 1, 0.001);
  check('野生+梳理 不计入打扮+5', computeHappiness({ ...cfg({ tame: false, happyMods: { groomed: true } }) }, 'Hatch'), 0, 0.001);
  // 反推：梳理(h=-1+5=4)，目标幸福度1 → 需超额3只
  check('反推 目标h=1→超额3只', crowdedForHappiness(cfg({ tame: true, happyMods: { groomed: true } }), 'Hatch', 1), 3, 0.001);
}

// 修剪站(ShearingStation/UnderwaterShearingStation)：可剪毛物种 + 开启剪毛(默认开) 才显。
//  鳞片型(毛鳞/滑鳞)氢气自动长鳞→野生也剪(不门控驯化)；喂养型(霸王鹦/矿甲龟)须喂饱；水生(矿甲龟)用水生版。游戏建筑 po 名「修剪站」。
{
  const has = (fac: { building: string }[], b: string) => (fac.some((f) => f.building === b) ? 1 : 0);
  const glossy = critterFacilities(cfg({ tame: true, fed: true }), 'DreckoPlastic');
  check('滑鳞 显修剪站', has(glossy, 'ShearingStation'), 1, 0.001);
  check('滑鳞 修剪站官方名=修剪站', glossy.find((f) => f.building === 'ShearingStation')?.name === '修剪站' ? 1 : 0, 1, 0.001);
  check('滑鳞 关剪毛→无修剪站', has(critterFacilities(cfg({ tame: true, fed: true, shear: false }), 'DreckoPlastic'), 'ShearingStation'), 0, 0.001);
  check('滑鳞 野生不喂 仍显修剪站(鳞片型氢气长鳞)', has(critterFacilities(cfg({ tame: false, fed: false, happyMods: {} }), 'DreckoPlastic'), 'ShearingStation'), 1, 0.001);
  check('霸王鹦 喂养型 不喂→无修剪站', has(critterFacilities(cfg({ tame: true, fed: false }), 'Raptor'), 'ShearingStation'), 0, 0.001);
  check('霸王鹦 喂养型 喂饱→显修剪站', has(critterFacilities(cfg({ tame: true, fed: true }), 'Raptor'), 'ShearingStation'), 1, 0.001);
  check('珍馐田鼠 喂饱→显修剪站', has(critterFacilities(cfg({ tame: true, fed: true }), 'MoleDelicacy'), 'ShearingStation'), 1, 0.001);
  check('珍馐田鼠 不喂→无修剪站', has(critterFacilities(cfg({ tame: true, fed: false }), 'MoleDelicacy'), 'ShearingStation'), 0, 0.001);
  check('矿甲龟 水生→水生修剪站', has(critterFacilities(cfg({ tame: true, fed: true }), 'SeaTurtle'), 'UnderwaterShearingStation'), 1, 0.001);
  check('哈奇 不可剪毛 无修剪站', has(critterFacilities(cfg({ tame: true, fed: true }), 'Hatch'), 'ShearingStation'), 0, 0.001);
}

// 活体小动物链（霸王鹦吃活体 2× 冰）+ 进阶开关 B(死亡产物 肉/活体) + C(蛋自循环)
{
  const KGc = 1000 / 600;
  check('霸王鹦吃活体 浓盐冰=128(2×)', gs(critterPorts('Raptor', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['LiveHatch'] })).outputs, 'BrineIce') / KGc, 128, 1);
  check('霸王鹦食谱包含幼体 LiveHatchBaby', critterFoods('Raptor').some((f) => f.id === 'LiveHatchBaby') ? 1 : 0, 1, 0.001);
  check('霸王鹦吃幼体活体 浓盐冰=128(2×)', gs(critterPorts('Raptor', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['LiveHatchBaby'] })).outputs, 'BrineIce') / KGc, 128, 1);
  check('霸王鹦吃肉 浓盐冰=64', gs(critterPorts('Raptor', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['DinosaurMeat'] })).outputs, 'BrineIce') / KGc, 64, 1);
  // B 死亡产物：壁虎 活体 → 出 LiveDrecko、不出肉、塑料不变(剪满毛)；鱼类活体 → 可喂颚鱼
  const dMeat = critterPorts('Drecko', cfg({ tame: true, fed: true, happiness: 8 }));
  const dLive = critterPorts('Drecko', cfg({ tame: true, fed: true, happiness: 8, deathProduct: 'live' }));
  check('B 壁虎默认出肉', gs(dMeat.outputs, 'Meat') > 0 ? 1 : 0, 1, 0.001);
  check('B 壁虎活取出 LiveDrecko', gs(dLive.outputs, 'LiveDrecko') > 0 ? 1 : 0, 1, 0.001);
  check('B 壁虎活取不出肉', gs(dLive.outputs, 'Meat'), 0, 0.001);
  check('B 壁虎活取塑料不变', gs(dLive.outputs, 'Polypropylene'), gs(dMeat.outputs, 'Polypropylene'), 0.001);
  const pacuLive = critterPorts('Pacu', cfg({ tame: true, fed: true, happiness: 6, foodIds: ['Algae'], deathProduct: 'live' }));
  check('B 帕库活取出 LivePacu 0.05条/周期', flowDisplayValue('LivePacu', gs(pacuLive.outputs, 'LivePacu')), 1 / 20, 0.001);
  check('B 帕库活取不出鱼片', gs(pacuLive.outputs, 'FishMeat'), 0, 0.001);
  // C 蛋自循环：默认净额(蛋无输入)；关→本体蛋同时进+出、净额守恒
  const net = critterPorts('Hatch', cfg({ tame: true, fed: true, happiness: 8, foodIds: ['Dirt'] }));
  const gross = critterPorts('Hatch', cfg({ tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], eggSelfLoop: false }));
  check('C 自循环默认 蛋无输入', gs(net.inputs, 'HatchEgg'), 0, 0.001);
  check('C 不自循环 蛋有输出', gs(gross.outputs, 'HatchEgg') > 0 ? 1 : 0, 1, 0.001);
  check('C 不自循环 蛋有输入', gs(gross.inputs, 'HatchEgg') > 0 ? 1 : 0, 1, 0.001);
  check('C 不自循环 净额(出−入)=自循环净额', gs(gross.outputs, 'HatchEgg') - gs(gross.inputs, 'HatchEgg'), gs(net.outputs, 'HatchEgg') - gs(net.inputs, 'HatchEgg'), 0.5);
}

// 颚鱼：吃活体水生小动物或鱼片/烤海鲜 → 60kg 铁锈；活鱼按 200kg/条显示为 1 条/周期。
{
  const KGc = 1000 / 600;
  const foods = critterFoods('PrehistoricPacu').map((f) => f.id);
  check('颚鱼食谱映射 LivePacu', foods.includes('LivePacu') ? 1 : 0, 1, 0.001);
  check('颚鱼食谱不再暴露原始 Pacu', foods.includes('Pacu') ? 1 : 0, 0, 0.001);
  check('颚鱼食谱包含五种活鱼', ['LivePacu', 'LivePacuCleaner', 'LivePacuTropical', 'LiveParrotFish', 'LivePufferFish'].every((id) => foods.includes(id)) ? 1 : 0, 1, 0.001);
  check('颚鱼食谱不吃鱼苗 LivePacuBaby', foods.includes('LivePacuBaby') ? 1 : 0, 0, 0.001);

  const jawLive = critterPorts('PrehistoricPacu', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['LivePacu'] }));
  check('颚鱼吃 LivePacu = 1条/周期', flowDisplayValue('LivePacu', gs(jawLive.inputs, 'LivePacu')), 1, 0.001);
  check('颚鱼吃 LivePacu 产铁锈 60kg/周期', gs(jawLive.outputs, 'Rust') / KGc, 60, 0.001);

  const jawFillet = critterPorts('PrehistoricPacu', cfg({ tame: true, fed: true, happiness: 4, foodIds: ['FishMeat'] }));
  check('颚鱼吃鱼片 1000kcal/周期', flowDisplayValue('FishMeat', gs(jawFillet.inputs, 'FishMeat')), 1000, 0.001);
  check('颚鱼吃鱼片产铁锈 60kg/周期', gs(jawFillet.outputs, 'Rust') / KGc, 60, 0.001);

  const hatch = driverTransformsProducing('LivePacu').find((d) => d.id === 'hatch:adult:PacuEgg');
  const hatchBaby = driverTransformsProducing('LivePacuBaby').find((d) => d.id === 'hatch:baby:PacuEgg');
  const butcher = driverTransformsConsuming('LivePacu').find((d) => d.id === 'butcher:LivePacu');
  check('LivePacu 孵化成年 1蛋→1条(200/0.75)', hatch?.ratio ?? 0, 200 / 0.75, 0.01);
  check('LivePacuBaby 孵化幼体 1蛋→1条(200/0.75)', hatchBaby?.ratio ?? 0, 200 / 0.75, 0.01);
  check('LivePacu 屠宰 1条→1kg鱼片(1/200)', butcher?.ratio ?? 0, 1 / 200, 0.0001);
  for (const [liveId, secondaryRatio] of [['LiveCrab', 1.2 / 60], ['LiveCrabBaby', 1.2 / 30], ['LiveCrabWood', 1.2 / 500], ['LiveCrabWoodBaby', 1.2 / 100]] as const) {
    const crabButcher = driverTransformsConsuming(liveId).find((d) => d.id === `butcher:${liveId}`);
    check(`${liveId} 屠宰同步产1.2kg生壳肉`, crabButcher?.secondary?.target === 'ShellfishMeat' ? 1 : 0, 1, 0.001);
    check(`${liveId} 生壳肉比例按活体计数质量换算`, crabButcher?.secondary?.ratio ?? 0, secondaryRatio, 0.000001);
  }
  const hatchEggDests = driverTransformsConsuming('HatchEgg');
  check('所有蛋统一有孵化成年', hatchEggDests.some((d) => d.id === 'hatch:adult:HatchEgg' && d.short === '孵化成年') ? 1 : 0, 1, 0.001);
  check('所有蛋统一有孵化幼体', hatchEggDests.some((d) => d.id === 'hatch:baby:HatchEgg' && d.short === '孵化幼体') ? 1 : 0, 1, 0.001);
}

// 海牛(释气海牛 Moo / 魁梧海牛 DieselMoo) 陨石繁殖（反编译 BeckoningMonitor/MooTuning/GassyMooCometConfig + wiki 校准）。
//  无蛋/无孵化/无幼崽：吃饱累积 Accu-moo-lation(6.25%/周期)，满100%+太空视野→召唤陨石带来野生成体；过剩作活体X。
{
  const KGc = 1000 / 600;
  const pc = (p: { materialId: string; rate: number }[], id: string) => gs(p, id) / (10 * KGc); // 活体 g/s → 只/周期(掉肉10kg)
  // 驯化·吃饱·快乐(h6)·有太空：常态满代谢 μ=1 → factor 1、每16周期1只、一辈子⌊75/16⌋=4只
  const moo = critterPorts('Moo', cfg({ tame: true, fed: true, happiness: 6, milked: true }));
  check('海牛 buff在线率 factor=1(min(1,μ1×10/9)封顶)', moo.meta.mooBeckonFactor, 1, 0.001);
  check('海牛 一辈子召唤=4(⌊75/16⌋)', moo.meta.eggsPerLife, 4, 0.001);
  check('海牛 吃释气草 2kg/周期', gs(moo.inputs, 'GasGrass') / KGc, 2, 0.05);
  check('海牛 产天然气 10kg/周期', gs(moo.outputs, 'Methane') / KGc, 10, 0.05);
  check('海牛 挤奶咸乳 50kg/周期', gs(moo.outputs, 'Milk') / KGc, 50, 0.1);
  const glumMilk = critterPorts('Moo', cfg({ tame: true, fed: true, happiness: -1, milked: true }));
  const wildMilk = critterPorts('Moo', cfg({ tame: false, fed: true, happiness: 0, milked: true }));
  check('郁闷海牛产奶按成人代谢0.2/0.9折算',
    gs(glumMilk.outputs, 'Milk') / KGc, 50 * (0.2 / 0.9), 0.01);
  check('野生海牛产奶按成人代谢0.25/0.9折算',
    gs(wildMilk.outputs, 'Milk') / KGc, 50 * (0.25 / 0.9), 0.01);
  check('海牛 老死掉肉 1/75×10kg/周期', gs(moo.outputs, 'Meat') / KGc, 10 / 75, 0.01);
  check('海牛 无蛋(不输出 MooEgg)', gs(moo.outputs, 'MooEgg'), 0, 0.001);
  // 过剩活体(不考虑变种)= 召唤4/75 − 维持1/75 = 0.04只/周期；自持(无活体输入)
  check('海牛 过剩活体 LiveMoo 0.04只/周期', pc(moo.outputs, 'LiveMoo'), 4 / 75 - 1 / 75, 0.002);
  check('海牛 自持(无 LiveMoo 输入)', gs(moo.inputs, 'LiveMoo'), 0, 0.001);
  check('海牛 守恒:过剩+老死=召唤', pc(moo.outputs, 'LiveMoo') + 1 / 75, moo.meta.laidPerCycle, 0.002);
  check('海牛 净额≥0→自动整数(固定群)', moo.meta.netEggsPerCycle >= 0 ? 1 : 0, 1, 0.001);

  // 变种开关(用户选 2)：考虑变异 → 本体98% LiveMoo + 变种2% LiveDieselMoo
  const mooM = critterPorts('Moo', cfg({ tame: true, fed: true, happiness: 6, considerMorphs: true }));
  check('海牛变种 LiveMoo(本体98%过剩)', pc(mooM.outputs, 'LiveMoo'), (4 / 75) * 0.98 - 1 / 75, 0.002);
  check('海牛变种 LiveDieselMoo(2%副产)', pc(mooM.outputs, 'LiveDieselMoo'), (4 / 75) * 0.02, 0.002);
  check('海牛变种守恒:本体+变种+老死=召唤', pc(mooM.outputs, 'LiveMoo') + pc(mooM.outputs, 'LiveDieselMoo') + 1 / 75, mooM.meta.laidPerCycle, 0.003);

  // 太空视野门控(用户选 3·默认开)：无视野(Moo-ted) → 不繁殖、无活体过剩；喂食仍产气/奶/肉
  const noSpace = critterPorts('Moo', cfg({ tame: true, fed: true, happiness: 6, milked: true, spaceAccess: false }));
  check('海牛 无太空视野 factor=0', noSpace.meta.mooBeckonFactor, 0, 0.001);
  check('海牛 无太空视野 召唤=0', noSpace.meta.eggsPerLife, 0, 0.001);
  check('海牛 无太空视野 无活体过剩', gs(noSpace.outputs, 'LiveMoo'), 0, 0.001);
  check('海牛 无太空视野 仍产气', gs(noSpace.outputs, 'Methane') / KGc, 10, 0.05);

  // 不喂 → 不累积 → 不繁殖(纯衰减肉场)
  const unfed = critterPorts('Moo', cfg({ tame: true, fed: false, happiness: 6 }));
  check('海牛 不喂 factor=0', unfed.meta.mooBeckonFactor, 0, 0.001);
  check('海牛 不喂 无气无奶', gs(unfed.outputs, 'Methane') + gs(unfed.outputs, 'Milk'), 0, 0.001);

  // 野生：μ0.25 → factor≈0.278、一辈子仅1次、≈break-even(无过剩)；幸福只经μ间接影响繁殖
  const wild = critterPorts('Moo', cfg({ tame: false, fed: true, happiness: 0 }));
  check('海牛 野生 factor≈0.278(min(1,0.25×10/9))', wild.meta.mooBeckonFactor, 0.2778, 0.005);
  check('海牛 野生 一辈子召唤=1', wild.meta.eggsPerLife, 1, 0.001);
  check('海牛 野生≈自持(过剩≈0)', gs(wild.outputs, 'LiveMoo'), 0, 0.001);

  // 魁梧海牛(DieselMoo)：挤奶=生物柴油200、排CO2；song chance 本体2/3·海牛1/3
  const diesel = critterPorts('DieselMoo', cfg({ tame: true, fed: true, happiness: 6, milked: true, considerMorphs: true }));
  check('魁梧海牛 挤生物柴油 200kg/周期', gs(diesel.outputs, 'RefinedLipid') / KGc, 200, 0.5);
  check('魁梧海牛 排CO2 10kg/周期', gs(diesel.outputs, 'CarbonDioxide') / KGc, 10, 0.05);
  check('魁梧海牛变种 LiveDieselMoo(本体2/3过剩)', pc(diesel.outputs, 'LiveDieselMoo'), (4 / 75) * (2 / 3) - 1 / 75, 0.003);
  check('魁梧海牛变种 LiveMoo(1/3副产)', pc(diesel.outputs, 'LiveMoo'), (4 / 75) * (1 / 3), 0.003);

  // 变异饲料警告：海牛吃 Plant Husk(PlantFiber) → 渐召唤魁梧海牛(song chance 漂移)；吃释气草不触发
  check('海牛 喂PlantFiber→渐变魁梧海牛', morphTrigger('Moo', 'PlantFiber') === 'DieselMoo' ? 1 : 0, 1, 0.001);
  check('海牛 喂释气草 不触发变异', morphTrigger('Moo', 'GasGrass') ? 0 : 1, 1, 0.001);
}

// 飞鱼(Puft 浮空鱼家族) 贵族邻近双稳态繁殖（反编译 PuftTuning/FertilityModifier PuftAlphaBalance + wiki 校准）
//  连贵族边→纯繁殖自己；不连(空窗)→产贵族蛋+补自身蛋；贵族→产普通蛋+补贵族蛋。蛋经济边互喂(分养模块)。
{
  const KGc = 1000 / 600;
  const EGG = 0.5; // 飞鱼蛋质量
  const pe = (p: { materialId: string; rate: number }[], id: string) => gs(p, id) / (EGG * KGc); // 蛋 g/s → 个/周期
  // ① 厚壳·生产间（连贵族边）：吃氧→氧石 + 纯繁殖自身（净厚壳蛋余出），不需外部蛋、不产贵族蛋
  const prod = critterPorts('PuftOxylite', cfg({ tame: true, fed: true, happiness: 4, princeNearby: true }));
  check('厚壳生产 吃氧 50kg/周期', gs(prod.inputs, 'Oxygen') / KGc, 50, 0.5);
  check('厚壳生产 产氧石 47.5kg/周期', gs(prod.outputs, 'OxyRock') / KGc, 47.5, 0.5);
  check('厚壳生产 净厚壳蛋余出 0.2个/周期', pe(prod.outputs, 'PuftOxyliteEgg'), 0.2, 0.01);
  check('厚壳生产 不需任何蛋输入(自维持)', prod.inputs.filter((x) => /Egg$/.test(x.materialId)).length, 0, 0.001);
  check('厚壳生产 不产贵族蛋', gs(prod.outputs, 'PuftAlphaEgg'), 0, 0.001);
  check('厚壳生产 puftRepro 标记', prod.meta.puftRepro ? 1 : 0, 1, 0.001);

  // ② 喷浮·繁殖间（不连贵族边/空窗态）：吃污染氧→菌泥 + 狂产贵族蛋 + 补自身普通蛋
  const breeder = critterPorts('Puft', cfg({ tame: true, fed: true, happiness: 4, princeNearby: false }));
  check('喷浮繁殖间 吃污染氧 50', gs(breeder.inputs, 'ContaminatedOxygen') / KGc, 50, 0.5);
  check('喷浮繁殖间 产菌泥 47.5', gs(breeder.outputs, 'SlimeMold') / KGc, 47.5, 0.5);
  check('喷浮繁殖间 产贵族蛋(全产出 laid)≈0.214个/周期', pe(breeder.outputs, 'PuftAlphaEgg'), 15 / 70, 0.01);
  check('喷浮繁殖间 补普通蛋(deaths)≈0.014个/周期', pe(breeder.inputs, 'PuftEgg'), 1 / 70, 0.005);
  check('喷浮繁殖间 不产普通蛋(自身蛋只入不出)', gs(breeder.outputs, 'PuftEgg'), 0, 0.001);

  // ③ 贵族飞鱼：98% 普通蛋副产 + 补 1只/寿命 贵族蛋（不能自繁殖）
  const prince = critterPorts('PuftAlpha', cfg({ tame: true, fed: true, happiness: 4 }));
  check('贵族 puftPrince 标记', prince.meta.puftPrince ? 1 : 0, 1, 0.001);
  check('贵族 产普通蛋(98%×laid)≈0.21个/周期', pe(prince.outputs, 'PuftEgg'), 0.98 * 15 / 70, 0.01);
  check('贵族 补贵族蛋(deaths−2%laid)≈0.01个/周期', pe(prince.inputs, 'PuftAlphaEgg'), 1 / 70 - 0.02 * 15 / 70, 0.005);
  check('贵族 不产贵族蛋净出(自身亏)', gs(prince.outputs, 'PuftAlphaEgg'), 0, 0.001);

  // ④ 互喂自洽（Module 2 分养）：繁殖间贵族蛋产出 ≫ 贵族需求；贵族普通蛋产出 ≫ 繁殖间需求
  check('互喂 贵族蛋:繁殖间供≫贵族需', pe(breeder.outputs, 'PuftAlphaEgg') > pe(prince.inputs, 'PuftAlphaEgg') ? 1 : 0, 1, 0.001);
  check('互喂 普通蛋:贵族供≫繁殖间需', pe(prince.outputs, 'PuftEgg') > pe(breeder.inputs, 'PuftEgg') ? 1 : 0, 1, 0.001);

  // ⑤ Puft 不走基础权重变种拆分（即使 considerMorphs 开也不拆变种蛋）
  const cm = critterPorts('Puft', cfg({ tame: true, fed: true, happiness: 4, princeNearby: false, considerMorphs: true }));
  check('Puft considerMorphs 开也不拆变种蛋(无厚壳/洁净蛋输出)', gs(cm.outputs, 'PuftOxyliteEgg') + gs(cm.outputs, 'PuftBleachstoneEgg'), 0, 0.001);
}

console.log(fails === 0 ? '\n全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
