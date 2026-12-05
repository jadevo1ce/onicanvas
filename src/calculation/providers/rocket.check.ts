// node --import tsx src/calculation/providers/rocket.check.ts
import { ROCKET_ENGINES } from '../../data/rocketCatalog';
import { defaultRocketConfig, rocketPorts } from '../../data/rocketModel';
import { isRocketTravelMaterialId, rocketProcessId } from '../../data/rocketIdentity';
import type { ProcessIdentity } from '../runtime';
import { normalizeRocketProviderConfig, rocketCalculationProviderForEngine, rocketCalculationProviders } from './rocket';

let failures = 0; let scenarioCount = 0; let portCount = 0;
const check = (label: string, passed: boolean, detail?: unknown) => {
  console.log(`${passed ? '✅' : '❌'} ${label}${passed || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!passed) failures += 1;
};
const issues: string[] = [];
check('每种引擎分别注册一个原生 Provider', rocketCalculationProviders.length === 8 && new Set(rocketCalculationProviders.map((provider) => provider.id)).size === 8);
for (const engine of ROCKET_ENGINES) {
  const identity: ProcessIdentity = { processId: rocketProcessId(engine.id), entityId: engine.id, entityName: engine.name, kind: 'rocket', unitLabel: '艘' };
  const provider = rocketCalculationProviderForEngine(engine.id);
  const scenarios = provider.scenarios(identity);
  for (const scenario of scenarios) {
    scenarioCount += 1;
    const bundle = provider.evaluate({ identity, config: scenario.config, gameDataVersion: '744825-check', activeRecipeIds: [identity.processId] });
    const oracle = rocketPorts(scenario.config.rocket);
    const expected = [...oracle.inputs.map((port) => ({ ...port, direction: 'input' })), ...oracle.outputs.map((port) => ({ ...port, direction: 'output' }))];
    if (bundle.visiblePorts.length !== expected.length || bundle.recipes.length !== 1 || bundle.recipes[0]!.ports.length !== expected.length) issues.push(`${engine.id}/${scenario.scenarioId}/topology`);
    expected.forEach((port, index) => {
      portCount += 1;
      const actual = bundle.visiblePorts[index];
      if (!actual || actual.direction !== port.direction || actual.materialId !== port.materialId || actual.portKey !== port.portKey) { issues.push(`${engine.id}/${scenario.scenarioId}/identity/${index}`); return; }
      if (actual.solverCoefficient.exact.kind !== 'quantity' || Math.abs(actual.solverCoefficient.exact.value - port.rate) > 1e-8 * Math.max(1, port.rate)) issues.push(`${engine.id}/${scenario.scenarioId}/value/${index}`);
      if (bundle.evidence.evidence(actual.solverCoefficient.evidenceKey).kind !== 'formula' || bundle.evidence.evidence(actual.playerValue.evidenceKey).kind !== 'formula') issues.push(`${engine.id}/${scenario.scenarioId}/non-native-port/${index}`);
      if (actual.role === 'service') issues.push(`${engine.id}/${scenario.scenarioId}/skipped-role`);
      if (port.direction === 'output' && actual.solverCoefficient.exact.kind === 'quantity') {
        const dimension = actual.solverCoefficient.exact.unit.dimension;
        if (isRocketTravelMaterialId(port.materialId) && (dimension.distance !== 1 || dimension.mass)) issues.push(`${engine.id}/${scenario.scenarioId}/distance-dimension`);
        if (port.materialId === 'Heat' && (dimension.heat !== 1 || dimension.mass || dimension.distance)) issues.push(`${engine.id}/${scenario.scenarioId}/heat-dimension`);
        if (!isRocketTravelMaterialId(port.materialId) && port.materialId !== 'Heat' && (dimension.mass !== 1 || dimension.distance || dimension.heat)) issues.push(`${engine.id}/${scenario.scenarioId}/material-dimension`);
      }
    });
    for (const evidence of bundle.evidence.allEvidence()) {
      if (evidence.kind === 'unexplained') issues.push(`${engine.id}/${scenario.scenarioId}/unexplained`);
      if (evidence.kind === 'formula' && !bundle.evidence.projectFormula(evidence.key)) issues.push(`${engine.id}/${scenario.scenarioId}/missing-document`);
    }
    const range = bundle.metrics['rocket.range']?.exact;
    if (range?.kind !== 'quantity' || range.value !== oracle.meta.rangeHex) issues.push(`${engine.id}/${scenario.scenarioId}/range`);
  }
}
check(`8 引擎 ${scenarioCount} 场景、${portCount} 真实端口与领域模型逐项一致`, issues.length === 0, issues.slice(0, 20));
check('全部真实端口为原生可回放公式，距离独立维度，未使用跳过求解的 service 角色', !issues.some((issue) => /native|dimension|role|unexplained|document/.test(issue)));
const normalizedIssues: string[] = [];
for (const engine of ROCKET_ENGINES) {
  const config = normalizeRocketProviderConfig({ nodeData: { processId: rocketProcessId(engine.id) } });
  if (config.rocket.engineId !== engine.id) normalizedIssues.push(engine.id);
  if (JSON.stringify(normalizeRocketProviderConfig(config)) !== JSON.stringify(config)) normalizedIssues.push(`${engine.id}/idempotency`);
}
check('目录默认、节点配置与二次normalize保持正确引擎和稳定指纹', normalizedIssues.length === 0, normalizedIssues);

const config = defaultRocketConfig('KeroseneEngineClusterSmall', 'known-example');
config.pilotSkill = 0; config.loadMode = 'custom'; config.modules = [
  { instanceId: 'oxide', moduleId: 'SmallOxidizerTank', loadAmount: 225 },
  { instanceId: 'crew', moduleId: 'HabitatModuleSmall', loadAmount: 0 },
];
const identity: ProcessIdentity = { processId: rocketProcessId(config.engineId), entityId: config.engineId, entityName: '小型石油引擎', kind: 'rocket', unitLabel: '艘' };
const bundle = rocketCalculationProviderForEngine(config.engineId).evaluate({ identity, config: { rocket: config }, gameDataVersion: '744825-check', activeRecipeIds: [identity.processId] });
const expectedPlayers = [139.5, 69.75, 3.1];
check('小石油手算玩家值与内部公式换算一致', bundle.visiblePorts.every((port, index) => port.playerValue.exact.kind === 'quantity'
  && Math.abs(port.playerValue.exact.value - expectedPlayers[index]!) < 1e-9));
check('高度、取整航程、等效续航均具有公式证据', ['rocket.height', 'rocket.range', 'rocket.endurance'].every((key) => bundle.evidence.evidence(key).kind === 'formula'));
const switched = { ...config, engineId: 'KeroseneEngineCluster', modules: [
  { instanceId: 'fuel', moduleId: 'LiquidFuelTankCluster', loadAmount: 900 }, ...config.modules,
] };
const switchedIdentity = { ...identity, processId: rocketProcessId(switched.engineId), entityId: switched.engineId };
const switchedBundle = rocketCalculationProviderForEngine(switched.engineId).evaluate({ identity: switchedIdentity, config: { rocket: switched }, gameDataVersion: '744825-check', activeRecipeIds: [switchedIdentity.processId] });
const stored = switchedBundle.metrics['rocket.engine.fuel.configured']!.exact;
const effective = switchedBundle.metrics['rocket.engine.fuel.effective']!.exact;
check('无内置仓的休眠设置在证据中保留450，但有效库存按原生条件为0', stored.kind === 'quantity' && stored.value === 450
  && effective.kind === 'quantity' && effective.value === 0 && !switchedBundle.diagnostics.some((diagnostic) => diagnostic.code === 'rocket.load-exceeded')
  && switchedBundle.evidence.evidence('rocket.engine.fuel.effective').kind === 'formula');

console.log(failures ? `\n火箭 Provider：${failures} 项失败` : '\n火箭 Provider 检查通过');
process.exit(failures ? 1 : 0);
