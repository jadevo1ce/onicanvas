// Critter ecology Provider regression: node --import tsx src/calculation/providers/critterEcology.check.ts
import { flowToGs, nameOf } from '../../data/database';
import {
  DEFAULT_CRITTER_CONFIG,
  critterPorts,
} from '../../data/critterModel';
import { processById } from '../../data/processes';
import type { CritterConfig } from '../../types';
import type { ExplainedPort } from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import { critterCalculationProvider } from './critter';
import { playerFlowUnitId } from './playerFlow';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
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
      entityName: critterId,
      unitLabel: critterId === 'BeeHive' ? '个' : '只',
    },
    config: normalized,
    gameDataVersion: 'critter-ecology-check',
    activeRecipeIds: [],
  });
}

function numberOf(port: ExplainedPort): number {
  if (port.solverCoefficient.exact.kind !== 'quantity') throw new Error('Expected a quantity');
  return port.solverCoefficient.exact.value;
}

function playerNumber(port: ExplainedPort): number {
  if (port.playerValue.exact.kind !== 'quantity') throw new Error('Expected a player quantity');
  return port.playerValue.exact.value;
}

function sameLegacyPorts(
  critterId: string,
  config: CritterConfig,
  explained: readonly ExplainedPort[],
): readonly string[] {
  const legacy = critterPorts(critterId, config);
  const unused = new Set(explained.map((_, index) => index));
  const missing: string[] = [];
  for (const [direction, ports] of [['input', legacy.inputs], ['output', legacy.outputs]] as const) {
    for (const port of ports) {
      const match = [...unused].find((index) => {
        const candidate = explained[index];
        return candidate.direction === direction
          && candidate.materialId === port.materialId
          && near(numberOf(candidate), port.rate);
      });
      if (match == null) missing.push(`${direction}/${port.materialId}/${port.rate}`);
      else unused.delete(match);
    }
  }
  return Object.freeze([
    ...missing,
    ...[...unused].map((index) => `extra/${explained[index].direction}/${explained[index].materialId}/${numberOf(explained[index])}`),
  ]);
}

// Diet input/output and death drops are derived, replayable formulas.
{
  const config = cfg({ foodIds: ['Dirt'], happiness: 4 });
  const result = bundle('Hatch', config);
  const dirt = result.visiblePorts.find((port) => port.direction === 'input' && port.materialId === 'Dirt');
  const coal = result.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'Carbon');
  const meat = result.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'Meat');
  const eggShell = result.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'EggShell');
  check('哈奇食物、排泄物、死亡掉落与自补充蛋壳端口齐全', !!dirt && !!coal && !!meat && !!eggShell);
  for (const [label, port] of [['泥土消耗', dirt], ['煤炭排出', coal], ['肉掉落', meat], ['蛋壳产出', eggShell]] as const) {
    check(`${label}的 solver 证据为原生公式`, !!port && result.evidence.evidence(port.solverCoefficient.evidenceKey).kind === 'formula');
    check(`${label}的玩家值为公式投影`, !!port && result.evidence.evidence(port.playerValue.evidenceKey).kind === 'formula');
  }
  if (dirt) {
    const document = result.evidence.projectFormula(dirt.solverCoefficient.evidenceKey);
    const factLabels = document?.facts.map((item) => item.label) ?? [];
    check('进食公式公开基础进食量、成年代谢及成年/幼崽占比', [
      '泥土成年体基础进食量',
      '当前成年体代谢倍率',
      '完整生命周期中的成年体占比',
      '完整生命周期中的幼崽占比',
    ].every((label) => factLabels.includes(label)), factLabels);
  }
  if (meat) {
    const expectedPlayer = numberOf(meat) / flowToGs('Meat', 1);
    check('肉边玩家值按 kcal/周期·只投影', near(playerNumber(meat), expectedPlayer));
  }
  if (eggShell) {
    const document = result.evidence.projectFormula(eggShell.solverCoefficient.evidenceKey);
    const factLabels = document?.facts.map((item) => item.label) ?? [];
    check('蛋壳公式公开换代蛋、单枚蛋质量、蛋壳占比和占栏周期', [
      '每次种群换代所需本体蛋',
      `${nameOf('HatchEgg')}单枚质量`,
      '孵化后蛋壳质量占比',
      '实际完整换代周期',
    ].every((label) => factLabels.includes(label)), factLabels);
    const evidence = result.evidence.evidence(eggShell.solverCoefficient.evidenceKey);
    check('蛋壳公式覆盖为 full/native', evidence.coverage.level === 'full' && evidence.coverage.mode === 'native');
  }
  check('哈奇 Provider 与 critterPorts 完整逐端口对拍', sameLegacyPorts('Hatch', config, result.visiblePorts).length === 0);
}

// Shearing, lifecycle scaling and required-food routing.
{
  const config = cfg({ foodIds: ['BasicSingleHarvestPlant'], happiness: 8, shear: true });
  const result = bundle('DreckoPlastic', config);
  const plastic = result.visiblePorts.find((port) => port.materialId === 'Polypropylene');
  check('滑鳞壁虎修剪端口使用原生公式', !!plastic && result.evidence.evidence(plastic.solverCoefficient.evidenceKey).kind === 'formula');
  const document = plastic ? result.evidence.projectFormula(plastic.solverCoefficient.evidenceKey) : undefined;
  check('修剪公式公开单次掉落、可修剪次数和占栏周期', !!document && [
    '每次修剪掉落量',
    '本次占栏内可修剪次数',
    '实际完整换代周期',
  ].every((label) => document.facts.some((item) => item.label === label)));
}

// Snail secretion and shell molt are distinct objective formulas.
{
  const config = cfg({ habitat: 'dryland', happiness: 4, fed: true });
  const result = bundle('Snail', config);
  const mucus = result.visiblePorts.find((port) => port.materialId === 'Mucus');
  const shell = result.visiblePorts.find((port) => port.materialId === 'SnailShell');
  check('干地缓螺粘液与蜕壳均为原生公式', !!mucus && !!shell
    && result.evidence.evidence(mucus.solverCoefficient.evidenceKey).kind === 'formula'
    && result.evidence.evidence(shell.solverCoefficient.evidenceKey).kind === 'formula');
}

// Compare a single adult at neutral happiness, without averaging in juveniles.
for (const species of ['Snail', 'SnailIron']) {
  for (const [tame, habitat, kgPerCycle] of [
    [true, 'liquid', 15], [true, 'dryland', 30],
    [false, 'liquid', 3.75], [false, 'dryland', 7.5],
  ] as const) {
    const result = bundle(species, cfg({ tame, habitat, fed: true, happiness: 0, replenish: 'adult' }));
    const mucus = result.visiblePorts.filter((port) => port.direction === 'output' && port.materialId === 'Mucus');
    check(`${species} ${tame ? '驯化' : '野生'} ${habitat} 黏蛋白 ${kgPerCycle} kg/周期`,
      mucus.length === 1 && near(playerNumber(mucus[0]), kgPerCycle)
      && near(numberOf(mucus[0]), flowToGs('Mucus', kgPerCycle)), mucus);
  }
}

// Oakshell combines death, maturation and conditional periodic molts into one explained material port.
{
  const config = cfg({
    happiness: 4,
    fed: true,
    replenish: 'adult',
    crabWoodMoltCell: 'nonEthanol',
  });
  const result = bundle('CrabWood', config);
  const shell = result.visiblePorts.find((port) => port.materialId === 'CrabWoodShell');
  check('木壳蟹聚合木蟹壳端口使用原生公式', !!shell
    && result.evidence.evidence(shell.solverCoefficient.evidenceKey).kind === 'formula');
  const document = shell ? result.evidence.projectFormula(shell.solverCoefficient.evidenceKey) : undefined;
  check('木壳蟹公式公开死亡、成熟、周期脱壳与环境门控', !!document && [
    '每次死亡的木蟹壳掉落量',
    '每只幼体成熟时的木蟹壳掉落量',
    '满足条件时成年体每周期脱壳量',
    '快乐、喂食且位于非乙醇格',
    '完整生命周期中的成年体占比',
  ].every((label) => document.facts.some((item) => item.label === label)));
  check('木壳蟹 Provider 与聚合后的 critterPorts 精确对拍',
    sameLegacyPorts('CrabWood', config, result.visiblePorts).length === 0);

  const ethanolConfig = cfg({ ...config, crabWoodMoltCell: 'ethanol' });
  const ethanolResult = bundle('CrabWood', ethanolConfig);
  check('木壳蟹乙醇格关闭周期脱壳后仍完整对拍',
    sameLegacyPorts('CrabWood', ethanolConfig, ethanolResult.visiblePorts).length === 0);
}

// Pokeshell combines its death shell and one-time 30 kg maturation molt, without Oakshell's periodic gate.
{
  const config = cfg({
    happiness: 4,
    fed: true,
    replenish: 'adult',
  });
  const result = bundle('Crab', config);
  const shell = result.visiblePorts.find((port) => port.materialId === 'CrabShell');
  check('抛壳蟹聚合蟹壳端口使用原生公式', !!shell
    && result.evidence.evidence(shell.solverCoefficient.evidenceKey).kind === 'formula');
  const document = shell ? result.evidence.projectFormula(shell.solverCoefficient.evidenceKey) : undefined;
  check('抛壳蟹公式公开死亡壳与30kg成熟脱壳', !!document && [
    '每次死亡的蟹壳掉落量',
    '每只幼体成熟时的蟹壳掉落量',
    '实际完整换代周期',
  ].every((label) => document.facts.some((item) => item.label === label)));
  check('抛壳蟹公式不误带木壳蟹成年周期脱壳门控', !!document
    && !document.facts.some((item) => item.label === '快乐、喂食且位于非乙醇格'));
  check('抛壳蟹 Provider 与聚合后的 critterPorts 精确对拍',
    sameLegacyPorts('Crab', config, result.visiblePorts).length === 0);
}

// Special fixed converters use authoritative facts; player values still show conversion.
{
  const purifier = bundle('PacuCleaner', cfg({ foodIds: ['Algae'], pacuCleanerPurificationEnabled: true }));
  const dirtyWater = purifier.visiblePorts.find((port) => port.direction === 'input' && port.materialId === 'DirtyWater');
  const water = purifier.visiblePorts.find((port) => port.direction === 'output' && port.materialId === 'Water');
  check('大嘴鱼净化端口按活体阶段占比缩放', !!dirtyWater && !!water
    && purifier.evidence.evidence(dirtyWater.solverCoefficient.evidenceKey).kind === 'formula'
    && purifier.evidence.evidence(water.solverCoefficient.evidenceKey).kind === 'formula');
  check('大嘴鱼固定净化玩家边仍有单位投影公式', !!dirtyWater && !!water
    && purifier.evidence.evidence(dirtyWater.playerValue.evidenceKey).kind === 'formula'
    && purifier.evidence.evidence(water.playerValue.evidenceKey).kind === 'formula');

  const hive = bundle('BeeHive', cfg({ beeHiveMode: 'uranium' }));
  check('辐射蜂巢固定转换由 direct 游戏事实承担', hive.visiblePorts.length === 2 && hive.visiblePorts.every((port) => (
    hive.evidence.evidence(port.solverCoefficient.evidenceKey).kind === 'direct'
  )));
}

// Every declared catalog scenario must match the authoritative port record,
// use real player units, and remain fully native even for coupled ecology.
{
  const failures: string[] = [];
  let runs = 0;
  let nativeSolverPorts = 0;
  let fullEvidenceRoles = 0;
  let partialEvidenceRoles = 0;
  let missingEvidenceRoles = 0;
  for (const process of [...processById.values()].filter((item) => item.calculation.providerId === 'critter')) {
    const identity = processIdentity(process);
    const scenarios = critterCalculationProvider.scenarios(identity, catalogProviderConfig(process));
    for (const scenario of scenarios) {
      const normalized = critterCalculationProvider.normalize(scenario.config);
      const result = critterCalculationProvider.evaluate({
        identity,
        config: normalized,
        gameDataVersion: 'critter-ecology-catalog-audit',
        activeRecipeIds: [process.id],
      });
      runs += 1;
      const parity = sameLegacyPorts(identity.entityId, normalized.critter, result.visiblePorts);
      if (parity.length > 0) failures.push(`${process.id}/${scenario.scenarioId}: ${parity[0]}`);
      for (const port of result.visiblePorts) {
        const solverEvidence = result.evidence.evidence(port.solverCoefficient.evidenceKey);
        if (solverEvidence.kind === 'unexplained') {
          failures.push(`${process.id}/${scenario.scenarioId}: unexplained ${solverEvidence.reasonCode}`);
        } else {
          nativeSolverPorts += 1;
        }
        for (const calculated of [port.playerValue, port.solverCoefficient]) {
          const evidence = result.evidence.evidence(calculated.evidenceKey);
          if (evidence.coverage.level === 'full') fullEvidenceRoles += 1;
          else if (evidence.coverage.level === 'partial') partialEvidenceRoles += 1;
          else missingEvidenceRoles += 1;
          if (evidence.coverage.mode !== 'native') {
            failures.push(`${process.id}/${scenario.scenarioId}: adapter ${port.portKey}`);
          }
        }
        if (port.portKey.startsWith('ecology/') && port.playerValue.exact.kind === 'quantity') {
          const expectedUnit = playerFlowUnitId(port.materialId, identity.unitLabel);
          if (port.playerValue.exact.unit.id !== expectedUnit) {
            failures.push(`${process.id}/${scenario.scenarioId}: player unit ${port.playerValue.exact.unit.id} != ${expectedUnit}`);
          }
        }
      }
    }
  }
  check('全部目录小动物场景与 critterPorts 逐端口精确对拍', failures.length === 0, failures.slice(0, 10));
  check('目录场景覆盖驯化/野生、幸福边界、多食物、处死与专用分支', runs > 7_000, { runs });
  check('全部 solver 端口均已进入 native 证据', nativeSolverPorts > 30_000, { nativeSolverPorts });
  check('目录所有数值角色均为 full/native',
    fullEvidenceRoles > 60_000 && partialEvidenceRoles === 0 && missingEvidenceRoles === 0,
    { fullEvidenceRoles, partialEvidenceRoles, missingEvidenceRoles });
}

if (failures > 0) {
  console.error(`\n${failures} 项失败`);
  process.exit(1);
}
console.log('\n全部通过 ✅');
