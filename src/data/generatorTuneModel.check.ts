// 电控站调校纯数据模型回归：pnpm exec tsx src/data/generatorTuneModel.check.ts
import {
  DEFAULT_GENERATOR_TUNE_CONFIG,
  DEFAULT_POWER_CONTROL_STATION_CONFIG,
  GENERATOR_TUNE_POWER_MULTIPLIER,
  POWER_CONTROL_STATION_REFINED_METAL_IDS,
  REEF_GENERATOR_AVERAGE_POWER_W,
  REEF_GENERATOR_PEAK_POWER_W,
  TUNABLE_GENERATOR_ENTITY_IDS,
  generatorTuneStats,
  isPowerControlStationRefinedMetal,
  isTunableGeneratorEntityId,
  normalizeGeneratorTuneConfig,
  normalizePowerControlStationConfig,
  powerControlStationStats,
  powerControlStationProcessId,
  tunedGeneratorPowerW,
} from './generatorTuneModel';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
};
const near = (a: number, b: number, tolerance = 1e-9) => Math.abs(a - b) <= tolerance;

const expectedGenerators = [
  'Generator',
  'HydrogenGenerator',
  'MethaneGenerator',
  'PeatGenerator',
  'PetroleumGenerator',
  'ReefGenerator',
  'SteamTurbine2',
  'WoodGasGenerator',
];
check('U59 可调校发电机严格为 8 类', TUNABLE_GENERATOR_ENTITY_IDS.length === 8);
check('U59 可调校发电机名单准确', JSON.stringify(TUNABLE_GENERATOR_ENTITY_IDS) === JSON.stringify(expectedGenerators));
for (const entityId of expectedGenerators) check(`${entityId} 可调校`, isTunableGeneratorEntityId(entityId));
for (const entityId of ['ManualGenerator', 'SolarPanel', 'Staterpillar', 'SteamTurbineConfig2']) {
  check(`${entityId} 不误判为可调校 entityId`, !isTunableGeneratorEntityId(entityId));
}

check('默认旧图关闭调校', !DEFAULT_GENERATOR_TUNE_CONFIG.enabled && !normalizeGeneratorTuneConfig().enabled);
check('Buff 激活期间的游戏原始倍率仍为 +50%', GENERATOR_TUNE_POWER_MULTIPLIER === 1.5);
check('关闭调校保持基础功率', near(tunedGeneratorPowerW(800, { enabled: false }), 800));
check('潮汐涡轮铭牌/平均功率为 300W/225W', REEF_GENERATOR_PEAK_POWER_W === 300 && REEF_GENERATOR_AVERAGE_POWER_W === 225);

const tuneExpected = (machinery: number, installerLit: boolean) => {
  const durationSeconds = 1800 * (1 + 0.025 * machinery);
  const workSpeed = 1 + 0.1 * machinery + (installerLit ? 0.15 : 0);
  const installWorkSeconds = 30 / workSpeed;
  const maintenanceIntervalSeconds = durationSeconds + installWorkSeconds;
  const buffUptime = durationSeconds / maintenanceIntervalSeconds;
  const chipsPerCycle = 600 / maintenanceIntervalSeconds;
  return {
    durationSeconds,
    workSpeed,
    installWorkSeconds,
    maintenanceIntervalSeconds,
    buffUptime,
    chipsPerCycle,
    refinedMetalKgPerCycle: 5 * chipsPerCycle,
    chipRateGs: 5000 / maintenanceIntervalSeconds,
    powerMultiplier: 1 + 0.5 * buffUptime,
  };
};

const m0Expected = tuneExpected(0, false);
const m0 = generatorTuneStats({ enabled: true, tunerMachinery: 0, installerLit: false });
check('M0 持续 3 周期', near(m0.durationCycles, 3), `got ${m0.durationCycles}`);
check('M0 暗光维护周期包含 1800s Buff + 30s 安装', near(m0.maintenanceIntervalSeconds, m0Expected.maintenanceIntervalSeconds));
check('M0 暗光覆盖率 = 1800/1830', near(m0.buffUptime, m0Expected.buffUptime), `got ${m0.buffUptime}`);
check('M0 暗光每周期消耗 600/1830 枚芯片',
  near(m0.chipsPerCycle, m0Expected.chipsPerCycle), `got ${m0.chipsPerCycle}`);
check('M0 暗光精炼金属与内部流率计入安装空窗',
  near(m0.refinedMetalKgPerCycle, m0Expected.refinedMetalKgPerCycle)
  && near(m0.chipRateGs, m0Expected.chipRateGs),
  `kg=${m0.refinedMetalKgPerCycle} rate=${m0.chipRateGs}`);
check('M0 暗光长期平均发电倍率 = 1 + 0.5 × 1800/1830',
  near(m0.powerMultiplier, m0Expected.powerMultiplier)
  && near(tunedGeneratorPowerW(800, { enabled: true, tunerMachinery: 0, installerLit: false }), 800 * m0Expected.powerMultiplier),
  `got ${m0.powerMultiplier}`);
check('M0 暗光安装耗时 30s', near(m0.installWorkSeconds, 30));

const m0LitExpected = tuneExpected(0, true);
const m0Lit = generatorTuneStats({ enabled: true, tunerMachinery: 0, installerLit: true });
check('M0 有光安装速度 +15%，净工时为 30/1.15s',
  m0Lit.installerLit === true
  && near(m0Lit.workSpeed, 1.15)
  && near(m0Lit.installWorkSeconds, m0LitExpected.installWorkSeconds));
check('M0 有光按 D+t 计算芯片率、覆盖率与长期倍率',
  near(m0Lit.maintenanceIntervalSeconds, m0LitExpected.maintenanceIntervalSeconds)
  && near(m0Lit.chipsPerCycle, m0LitExpected.chipsPerCycle)
  && near(m0Lit.buffUptime, m0LitExpected.buffUptime)
  && near(m0Lit.powerMultiplier, m0LitExpected.powerMultiplier), `got ${JSON.stringify(m0Lit)}`);

const m20Expected = tuneExpected(20, false);
const m20 = generatorTuneStats({ enabled: true, tunerMachinery: 20, installerLit: false });
check('M20 持续 4.5 周期', near(m20.durationCycles, 4.5), `got ${m20.durationCycles}`);
check('M20 暗光维护周期 = 2700s + 10s',
  near(m20.maintenanceIntervalSeconds, m20Expected.maintenanceIntervalSeconds)
  && near(m20.installWorkSeconds, 10));
check('M20 暗光每周期消耗 600/2710 枚芯片与对应精炼金属',
  near(m20.chipsPerCycle, m20Expected.chipsPerCycle)
  && near(m20.refinedMetalKgPerCycle, m20Expected.refinedMetalKgPerCycle));
check('M20 暗光覆盖率与长期倍率逼近但不等于满时 +50%',
  near(m20.buffUptime, m20Expected.buffUptime)
  && near(m20.powerMultiplier, m20Expected.powerMultiplier)
  && m20.powerMultiplier < m20.activePowerMultiplier
  && m20.activePowerMultiplier === 1.5);
const legacyTuneConfig = { enabled: true, tunerMachinery: 0, tunerLit: true };
const migratedLegacyTune = normalizeGeneratorTuneConfig(legacyTuneConfig);
check('旧 tunerLit 被忽略且不会误启用安装格光照', !('tunerLit' in migratedLegacyTune)
  && migratedLegacyTune.installerLit === false
  && near(generatorTuneStats(legacyTuneConfig).installWorkSeconds, 30));
check('新 installerLit 进入规范配置', normalizeGeneratorTuneConfig({ installerLit: true }).installerLit === true);
check('禁用时不产生芯片维护流', generatorTuneStats({ enabled: false, tunerMachinery: 20 }).chipRateGs === 0);
check('非法机械属性归一为 0', normalizeGeneratorTuneConfig({ tunerMachinery: Number.NaN }).tunerMachinery === 0);
check('负机械属性归一为 0', normalizeGeneratorTuneConfig({ tunerMachinery: -5 }).tunerMachinery === 0);

const expectedMetals = [
  'Aluminum',
  'Cobalt',
  'Copper',
  'DepletedUranium',
  'Gold',
  'Iridium',
  'Iron',
  'Lead',
  'Nickel',
  'Niobium',
  'SolidMercury',
  'Steel',
  'TempConductorSolid',
  'Tungsten',
  'Zinc',
];
check('U59 固态精炼金属动态派生为 15 种', POWER_CONTROL_STATION_REFINED_METAL_IDS.length === 15);
check('U59 固态精炼金属集合准确', JSON.stringify(POWER_CONTROL_STATION_REFINED_METAL_IDS) === JSON.stringify(expectedMetals),
  `got ${POWER_CONTROL_STATION_REFINED_METAL_IDS.join(',')}`);
for (const id of ['Steel', 'Niobium', 'TempConductorSolid', 'Zinc']) {
  check(`当前 U59 接受 ${id}`, isPowerControlStationRefinedMetal(id));
}
for (const id of ['Mercury', 'MoltenIron', 'IronGas', 'CopperOre']) {
  check(`排除非固态精炼金属 ${id}`, !isPowerControlStationRefinedMetal(id));
}

check('电控站默认材料为铜', DEFAULT_POWER_CONTROL_STATION_CONFIG.materialId === 'Copper');
check('电控站材料配方 ID 稳定', powerControlStationProcessId('Copper') === 'b:PowerControlStation:Copper');
check('无效原料归一为默认铜', normalizePowerControlStationConfig({ materialId: 'IronOre' }).materialId === 'Copper');
const station = powerControlStationStats({ makerMachinery: 0, makerLit: false, materialId: 'Steel' });
check('M0 电控站每枚制作 160s', near(station.craftSeconds, 160));
check('M0 电控站每周期制作 3.75 枚', near(station.chipsPerCycle, 3.75));
check('电控站 5kg 输入输出质量流守恒', near(station.inputRateGs, 31.25) && near(station.outputRateGs, 31.25));

console.log(fails === 0 ? '\n电控站调校纯数据模型 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
