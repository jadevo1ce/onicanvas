// node --import tsx src/data/rocketModel.check.ts
import { ROCKET_ENGINES, ROCKET_MODULES } from './rocketCatalog';
import { createRocketModuleInstance, DEFAULT_ROCKET_PILOT_SKILL, defaultRocketConfig, normalizeRocketConfig, rocketPorts, rocketStats, type RocketConfig } from './rocketModel';
import { rocketTravelMaterialId } from './rocketIdentity';

let failures = 0;
const check = (label: string, passed: boolean, detail?: unknown) => {
  console.log(`${passed ? '✅' : '❌'} ${label}${passed || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!passed) failures += 1;
};
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const module = (id: string, instance = id) => createRocketModuleInstance(id, instance);
const issue = (config: RocketConfig, code: string) => rocketStats(config).diagnostics.some((diagnostic) => diagnostic.code === code);

check('首版目录准确覆盖 8 引擎、24 模块且身份唯一', ROCKET_ENGINES.length === 8 && ROCKET_MODULES.length === 24
  && new Set(ROCKET_ENGINES.map((row) => row.id)).size === 8 && new Set(ROCKET_MODULES.map((row) => row.id)).size === 24);
check('所有引擎使用独立名称与来源；机器人保留附加 DLC 门槛', ROCKET_ENGINES.every((engine) => engine.name && engine.nameEn && engine.source)
  && ROCKET_MODULES.find((row) => row.robot)?.requiredDlc.includes('DLC3_ID') === true);

const small = defaultRocketConfig('KeroseneEngineClusterSmall', 'small');
check('新火箭与缺失字段默认驾驶等级为20；显式0级保持不变', small.pilotSkill === DEFAULT_ROCKET_PILOT_SKILL
  && normalizeRocketConfig({ engineId: small.engineId }).pilotSkill === 20
  && normalizeRocketConfig({ engineId: small.engineId, pilotSkill: 0 }).pilotSkill === 0);
small.pilotSkill = 0;
small.loadMode = 'custom'; small.modules = [{ ...module('SmallOxidizerTank'), loadAmount: 225 }, module('HabitatModuleSmall')];
const stats = rocketStats(small); const ports = rocketPorts(small);
check('小石油独立手算：高度9/20、负担10、速度3.1、燃料139.5、氧石69.75', stats.valid && stats.height === 9 && stats.maxHeight === 20 && stats.burden === 10
  && near(stats.speedHexPerCycle, 3.1) && near(stats.fuelPerCycle, 139.5) && near(stats.oxidizerPerCycle, 69.75));
check('小石油库存450/225支持10格，等效续航为10÷3.1', stats.rangeHex === 10 && stats.enduranceCycles !== null && near(stats.enduranceCycles, 10 / 3.1));
check('最远10格恰好耗尽小石油燃料和氧石', stats.fuelRemainingAfterRange === 0 && stats.oxidizerRemainingAfterRange === 0);
check('内部系数：燃料232.5g/s、氧石116.25g/s、唯一距离3.1/600hex/s', near(ports.inputs[0]!.rate, 232.5) && near(ports.inputs[1]!.rate, 116.25)
  && ports.outputs.length === 1 && ports.outputs[0]!.materialId === rocketTravelMaterialId('KeroseneEngineClusterSmall') && near(ports.outputs[0]!.rate, 3.1 / 600));
const empty = { ...small, engineFuelAmount: 0, modules: small.modules.map((row) => ({ ...row, loadAmount: 0 })) };
const emptyStats = rocketStats(empty);
check('有仓空载只改变航程，保留可比较额定工况', emptyStats.valid && emptyStats.rangeHex === 0 && emptyStats.enduranceCycles === 0
  && near(emptyStats.fuelPerCycle, stats.fuelPerCycle) && issue(empty, 'empty-fuel'));
check('有氧化剂舱但空载仍保留氧石额定输入', rocketPorts(empty).inputs.some((port) => port.materialId === 'OxyRock' && near(port.rate, 116.25)));
const noOxidizerTank = rocketPorts({ ...small, modules: [module('HabitatModuleSmall')] });
check('无氧化剂舱时构型受阻，仅保留燃料输入和距离输出', issue(noOxidizerTank.meta.config, 'missing-oxidizer-tank')
  && noOxidizerTank.inputs.length === 1 && noOxidizerTank.inputs[0]!.materialId === 'Petroleum'
  && noOxidizerTank.outputs.length === 1 && !noOxidizerTank.meta.valid);
check('所有裸引擎均不预设氧化剂输入', ROCKET_ENGINES.every((engine) => {
  const bare = rocketPorts(defaultRocketConfig(engine.id));
  return bare.inputs.length === 1 && bare.inputs[0]!.materialId === engine.fuelId
    && bare.outputs.length === 1 && (!engine.requiresOxidizer || issue(bare.meta.config, 'missing-oxidizer-tank'));
}));

const hydrogen = defaultRocketConfig('HydrogenEngineCluster', 'hydrogen');
hydrogen.oxidizerId = 'LiquidOxygen';
hydrogen.modules = [module('LiquidFuelTankCluster'), module('OxidizerTankLiquidCluster'), module('HabitatModuleSmall')];
check('液氢900kg＋液氧450kg支持16格，航后剩余225kg液氧', rocketStats(hydrogen).valid && rocketStats(hydrogen).rangeHex === 16
  && rocketStats(hydrogen).fuelRemainingAfterRange === 0 && rocketStats(hydrogen).oxidizerRemainingAfterRange === 225);
check('无内置燃料的引擎缺少油舱时受阻', issue({ ...hydrogen, modules: hydrogen.modules.filter((row) => row.moduleId !== 'LiquidFuelTankCluster') }, 'missing-fuel-tank'));
const tail = { ...hydrogen, loadMode: 'custom' as const, modules: hydrogen.modules.map((row) => row.moduleId === 'LiquidFuelTankCluster' ? { ...row, loadAmount: 56.01 } : row) };
check('液氢56.01kg保留游戏取整放行1格，但不输出伪精确等效续航', rocketStats(tail).rangeHex === 1 && rocketStats(tail).enduranceCycles === null && issue(tail, 'rounded-range'));

const longSmall = { ...small, loadMode: 'full' as const, oxidizerId: 'LiquidOxygen' as const,
  modules: [module('LiquidFuelTankCluster', 'fuel-a'), module('LiquidFuelTankCluster', 'fuel-b'), module('OxidizerTankLiquidCluster'), module('HabitatModuleSmall')] };
const longStats = rocketStats(longSmall);
check('两外挂油箱小石油：19/20格、物理油量2250、液氧限制40格', longStats.valid && longStats.height === 19 && longStats.fuelLoaded === 2250 && longStats.rangeHex === 40);
const exactHeight = { ...longSmall, modules: [module('SolarPanelModule', 'solar-a'), ...longSmall.modules] };
const overHeight = { ...exactHeight, modules: [module('SolarPanelModule', 'solar-b'), ...exactHeight.modules] };
check('恰到高度上限合法，超一格报错且保留全部模块', rocketStats(exactHeight).valid && rocketStats(exactHeight).height === 20
  && issue(overHeight, 'height-exceeded') && rocketStats(overHeight).config.modules.length === 6);
const reordered = { ...small, modules: [...small.modules].reverse() };
check('前锥非顶端受阻；移除前锥不抹掉理论读数', issue(reordered, 'top-only') && issue({ ...small, modules: [] }, 'missing-nosecone')
  && rocketPorts({ ...small, modules: [module('SmallOxidizerTank')] }).outputs.length === 1);
check('换引擎保留燃料身份并报告不兼容', normalizeRocketConfig({ ...small, engineId: 'SteamEngineCluster' }).fuelMaterialId === 'Petroleum'
  && issue({ ...small, engineId: 'SteamEngineCluster' }, 'incompatible-fuel'));
check('非法自定义装载不悄悄裁剪配置；同类罐可独立设置', normalizeRocketConfig({ ...small, engineFuelAmount: -4 }).engineFuelAmount === -4
  && issue({ ...small, engineFuelAmount: 451 }, 'load-exceeded') && normalizeRocketConfig(longSmall).modules[0]!.instanceId !== normalizeRocketConfig(longSmall).modules[1]!.instanceId);
const switched = normalizeRocketConfig({ ...small, engineId: 'KeroseneEngineCluster', modules: [module('LiquidFuelTankCluster'), ...small.modules] });
check('切到无内置仓大石油时保留450kg休眠设置，只计算外置仓900kg', switched.engineFuelAmount === 450 && rocketStats(switched).valid
  && rocketStats(switched).fuelCapacity === 900 && rocketStats(switched).fuelLoaded === 900 && rocketStats(switched).rangeHex === 5);
check('切回有内置仓时恢复原作者库存，真实燃料仓超容量仍报错', normalizeRocketConfig({ ...switched, engineId: small.engineId }).engineFuelAmount === 450
  && rocketStats({ ...switched, engineId: small.engineId }).fuelLoaded === 1350
  && issue({ ...switched, modules: switched.modules.map((row) => row.moduleId === 'LiquidFuelTankCluster' ? { ...row, loadAmount: 901 } : row) }, 'load-exceeded'));

const robot = defaultRocketConfig('HEPEngine', 'robot');
robot.loadMode = 'custom'; robot.modules = [{ ...module('RoboPilotModule'), loadAmount: 9 }, module('NoseconeBasic')];
const robotStats = rocketStats(robot);
check('纯机器驾驶：9个数据库限制4格且按2个/格消费', robotStats.valid && robotStats.rangeHex === 4 && near(robotStats.databanksPerCycle, robotStats.speedHexPerCycle * 2)
  && near(robotStats.speedHexPerCycle, 34 / 11 * 1.5));
check('机器人引擎粒子不作燃料质量；粒子率有独立计数口', rocketPorts(robot).inputs[0]!.materialId === 'HighEnergyParticle'
  && rocketPorts(robot).inputs[1]!.materialId === 'OrbitalResearchDatabank');
const assist = { ...robot, modules: [{ ...module('RoboPilotModule'), loadAmount: 2 }, module('HabitatModuleSmall')] };
check('载人舱和机器人可共存；辅助数据库不限制航程但可能改变续航速度', rocketStats(assist).valid && rocketStats(assist).rangeHex === 20
  && rocketStats(assist).enduranceCycles === null && issue(assist, 'robot-speed-changes'));
const spentAssist = { ...assist, modules: assist.modules.map((row) => row.moduleId === 'RoboPilotModule' ? { ...row, loadAmount: 0 } : row) };
check('辅助数据库耗尽保留载人速度；纯机器耗尽速度0且受阻', rocketStats(spentAssist).valid && rocketStats(spentAssist).speedHexPerCycle > 0
  && !rocketStats({ ...robot, modules: robot.modules.map((row) => ({ ...row, loadAmount: 0 })) }).valid
  && rocketStats({ ...robot, modules: robot.modules.map((row) => ({ ...row, loadAmount: 0 })) }).speedHexPerCycle === 0);
check('真实装配规则：最多一个机器人、最多一个载人舱', issue({ ...robot, modules: [module('RoboPilotModule', 'a'), module('RoboPilotModule', 'b'), module('NoseconeBasic')] }, 'duplicate-robot')
  && issue({ ...small, modules: [module('HabitatModuleMedium'), module('HabitatModuleSmall')] }, 'duplicate-command'));
const control = rocketStats({ ...small, pilotSkill: 20, missionControl: true });
check('任务控制加基础速度20%，续航仍用无临时加成速度', near(control.speedHexPerCycle, 3.1 * (1.5 + 0.20000005))
  && control.enduranceCycles !== null && near(control.enduranceCycles, 10 / (3.1 * 1.5)));

const normalized = normalizeRocketConfig({ ...longSmall, modules: longSmall.modules.map((row, index) => ({ ...row, loadAmount: index * 10 })) });
check('配置归一化幂等且稳定身份不变', JSON.stringify(normalizeRocketConfig(normalized)) === JSON.stringify(normalized));
const cargo = rocketStats({ ...hydrogen, modules: [module('SolidCargoBaySmall'), ...hydrogen.modules] });
check('货舱只增加负担/容量而不创造自动周期物料输出', cargo.burden === rocketStats(hydrogen).burden + 4
  && rocketPorts(cargo.config).outputs.length === 1 && issue(cargo.config, 'unmodeled-mission'));
const allCargo = rocketStats({ ...hydrogen, modules: [
  module('OrbitalCargoModule'), module('SolidCargoBaySmall'), module('LiquidCargoBaySmall'), module('GasCargoBaySmall'),
  module('ArtifactCargoBay'), module('SpecialCargoBayCluster'), module('SolarPanelModule', 'solar-a'),
  module('SolarPanelModule', 'solar-b'), ...hydrogen.modules,
] });
check('全部货舱类型按实际模块汇总，环轨货舱计入固体容量', allCargo.cargoCapacities.solid === 18000
  && allCargo.cargoCapacities.liquid === 9000 && allCargo.cargoCapacities.gas === 3600
  && allCargo.cargoCapacities.artifact === 1 && allCargo.cargoCapacities.critter === 1);
check('航行发电分别汇总引擎与太阳能舱并给出合计', allCargo.engineGenerationW === 600
  && allCargo.solarGenerationW === 120 && allCargo.inFlightGenerationW === 720);

const recoveryConfig = {
  ...small, exhaustRecovery: true, exhaustEventMode: 'both' as const,
  exhaustTravelDistance: 20, exhaustMissionInterval: 2, exhaustRecoveryRate: 0.5,
};
const recovery = rocketStats(recoveryConfig).exhaust;
const expectedMovement = Math.sqrt(rocketStats(small).height) * 20 ** 0.25;
const expectedBurn = Math.max(0, 5 + expectedMovement - 1.6) + expectedMovement + 2;
check('尾气起降时长按高度与升降距离曲线计算，任务间隔和回收率只折算长期平均',
  near(recovery.movementSeconds, expectedMovement) && near(recovery.selectedBurnSeconds, expectedBurn)
  && near(recovery.generatedKgPerMission, expectedBurn * 50)
  && near(recovery.recoveredKgPerCycle, expectedBurn * 50 * 0.5 / 2));
check('仅起飞与仅降落分别采用预热扣除和着陆等待时长',
  near(rocketStats({ ...recoveryConfig, exhaustEventMode: 'launch' }).exhaust.selectedBurnSeconds, recovery.launchBurnSeconds)
  && near(rocketStats({ ...recoveryConfig, exhaustEventMode: 'landing' }).exhaust.selectedBurnSeconds, recovery.landingBurnSeconds));
const recoveryPorts = rocketPorts(recoveryConfig).outputs;
check('开启回收后同时输出带990°C的二氧化碳与独立Heat边', recoveryPorts.length === 3
  && recoveryPorts.some((port) => port.materialId === 'CarbonDioxide' && port.temperatureC === 990
    && port.fixedProducerTemperature === true && near(port.rate, recovery.recoveredKgPerCycle * 1000 / 600))
  && recoveryPorts.some((port) => port.materialId === 'Heat' && near(port.rate, recovery.recoveredHeatKDTUPerSecond)));
check('干尾焰脉冲热功率和长期平均热功率使用反编译权重、0.2秒脉冲及任务占空比',
  near(recovery.dryHeatKDTUPerSecond, 6.686904761904763 / 0.2 * (990 + 273.15))
  && near(recovery.recoveredHeatKDTUPerSecond, recovery.dryHeatKDTUPerSecond * expectedBurn / 1200 * 0.5));
const steamRecovery = rocketPorts({ ...defaultRocketConfig('SteamEngineCluster'), exhaustRecovery: true });
check('蒸汽和二氧化碳引擎的同名燃料/尾气强制拆分温度身份', steamRecovery.outputs.some((port) => port.materialId === 'Steam' && port.split)
  && rocketPorts({ ...defaultRocketConfig('CO2Engine'), exhaustRecovery: true }).outputs.some((port) => port.materialId === 'CarbonDioxide' && port.split));
check('关闭回收不创建尾气端口；无效回收参数只在开启时诊断', rocketPorts({ ...recoveryConfig, exhaustRecovery: false }).outputs.length === 1
  && issue({ ...recoveryConfig, exhaustMissionInterval: 0 }, 'invalid-exhaust-interval')
  && !issue({ ...recoveryConfig, exhaustRecovery: false, exhaustMissionInterval: 0 }, 'invalid-exhaust-interval'));

console.log(failures ? `\n火箭领域：${failures} 项失败` : '\n火箭领域检查通过');
process.exit(failures ? 1 : 0);
