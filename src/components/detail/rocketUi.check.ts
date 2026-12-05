import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { i18n, initializeI18n } from '../../i18n';
import { officialGameName } from '../../i18n/game';
import rocketZh from '../../i18n/locales/zh-CN/rocket.json';
import rocketEn from '../../i18n/locales/en/rocket.json';
import { ROCKET_ENGINES, ROCKET_MODULES } from '../../data/rocketCatalog';
import { createRocketModuleInstance, defaultRocketConfig, rocketPorts, type RocketConfig } from '../../data/rocketModel';
import { rocketAnnotations } from '../../annotations/rocketAnnotations';
import { canMoveRocketModule, orderRocketModules } from '../../data/rocketAssembly';
import iconSizes from '../../data/rocketIconSizes.json';
import { RocketStackIcon } from '../rocket/RocketStackIcon';
import { processById } from '../../data/processes';
import { RocketPanel } from './RocketPanel';
import { appendRocketModule, moveRocketModule, patchRocketModuleLoad } from './rocketPanelModel';
import type { DriverCtx } from './driverRegistry';

let modules = appendRocketModule([], 'HabitatModuleSmall');
modules = appendRocketModule(modules, 'SmallOxidizerTank');
modules = appendRocketModule(modules, 'SmallOxidizerTank');
assert.equal(new Set(modules.map((module) => module.instanceId)).size, 3, 'Repeated tanks keep distinct identities');
assert.equal(modules.at(-1)?.moduleId, 'HabitatModuleSmall', 'Adding a normal module preserves the existing nosecone on top');
const tank = modules[0]!;
const otherTank = modules[1]!;
const edited = patchRocketModuleLoad(modules, tank.instanceId, 225);
assert.equal(edited[0]!.loadAmount, 225);
assert.equal(edited[1]!.loadAmount, otherTank.loadAmount, 'Editing one tank does not modify another of the same type');
const moved = moveRocketModule(edited, tank.instanceId, 'up');
assert.equal(moved[1]!.instanceId, tank.instanceId, 'Visual up moves toward the end of the bottom-to-top source stack');
assert.equal(moved[1]!.loadAmount, 225, 'Reordering preserves inventory');
assert.deepEqual(moveRocketModule(moved, moved.at(-1)!.instanceId, 'up'), moved, 'The top edge is stable');
assert.deepEqual(moveRocketModule(moved, moved.at(-1)!.instanceId, 'down'), moved, 'A nosecone cannot be moved below the body');
assert.deepEqual(moveRocketModule(moved, tank.instanceId, 'up'), moved, 'A body module cannot be moved above the nosecone');
assert.equal(canMoveRocketModule(moved, tank.instanceId, 'up'), false);
assert.equal(canMoveRocketModule(moved, tank.instanceId, 'down'), true);
const misplaced = [edited[2]!, edited[0]!, edited[1]!];
assert.deepEqual(orderRocketModules(misplaced), edited, 'Automatic ordering preserves body order, identities and individual loads');
assert.equal(misplaced[0]!.moduleId, 'HabitatModuleSmall', 'Ordering does not mutate its input');
for (const top of ROCKET_MODULES.filter((module) => module.topOnly)) {
  const stack = appendRocketModule(appendRocketModule([], top.id), 'BatteryModule');
  assert.equal(stack.at(-1)?.moduleId, top.id, 'Every top-only module stays above subsequently added body modules');
}
const unknown = { instanceId: 'unknown', moduleId: 'unrecognized-module', loadAmount: 123 };
const duplicateTops = [...misplaced, { ...misplaced[0]!, instanceId: 'another-nose' }, unknown];
assert.deepEqual(new Set(orderRocketModules(duplicateTops)), new Set(duplicateTops), 'Invalid and repeated modules are retained for diagnosis');

const base = defaultRocketConfig('KeroseneEngineClusterSmall', 'ui-example');
base.pilotSkill = 0;
const config: RocketConfig = {
  ...base, loadMode: 'custom', engineFuelAmount: 450,
  modules: appendRocketModule(appendRocketModule([], 'SmallOxidizerTank'), 'HabitatModuleSmall'),
};
config.modules[0]!.loadAmount = 225;
const preview = (cfg: RocketConfig) => renderToStaticMarkup(createElement(RocketStackIcon, { config: cfg }));
const partsOf = (markup: string) => [...markup.matchAll(/data-rocket-part="([^"]+)"/g)].map((match) => match[1]);
assert.deepEqual(partsOf(preview(base)), [base.engineId], 'A bare rocket shows only its actual engine');
assert.deepEqual(partsOf(preview(config)), [base.engineId, 'SmallOxidizerTank', 'HabitatModuleSmall']);
assert.deepEqual(partsOf(preview({ ...config, modules: moved })), [base.engineId, 'SmallOxidizerTank', 'SmallOxidizerTank', 'HabitatModuleSmall'], 'Repeated instances each get a visual layer');
assert(preview({ ...config, modules: [unknown] }).includes('>?</text>'), 'Unknown modules remain visible rather than silently disappearing');
for (const engine of ROCKET_ENGINES) {
  const process = processById.get(`rocket:${engine.id}`);
  assert.equal(process?.kind, 'rocket');
  assert.equal(process?.entityId, engine.id, 'Every engine remains a separate palette process');
  const tallPreview = preview({ ...config, engineId: engine.id, modules: Array.from({ length: 40 }, (_, index) => ({
    instanceId: `cargo-${index}`, moduleId: 'CargoBayCluster', loadAmount: 0,
  })) });
  assert.equal(partsOf(tallPreview).length, 41, 'Tall and invalid assemblies do not drop modules from the preview');
  const svg = tallPreview.match(/<svg[^>]+>/)![0];
  assert(Number(svg.match(/width="([^"]+)"/)![1]) <= 64);
  assert(Number(svg.match(/height="([^"]+)"/)![1]) <= 180 + 1e-8, 'The complete preview stays bounded in the node');
}

assert.equal(ROCKET_ENGINES.length, 8);
assert.equal(ROCKET_MODULES.length, 24);
for (const entry of [...ROCKET_ENGINES, ...ROCKET_MODULES]) {
  const png = readFileSync(new URL(`../../../public/oni-icons/${entry.id}.png`, import.meta.url));
  assert.deepEqual(iconSizes[entry.id as keyof typeof iconSizes], { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }, 'Sprite proportions match the shipped asset');
  assert.equal(officialGameName(entry.id, { domain: 'recipes', locale: 'zh-CN' }), entry.name);
  assert.equal(officialGameName(entry.id, { domain: 'recipes', locale: 'en' }), entry.nameEn);
}
const modelSource = readFileSync(new URL('../../data/rocketModel.ts', import.meta.url), 'utf8');
const codes = [...modelSource.matchAll(/addIssue\('([^']+)'/g)].map((match) => match[1]!);
for (const code of codes) {
  assert(Object.hasOwn(rocketZh.diagnostics, code), `Chinese diagnostic coverage: ${code}`);
  assert(Object.hasOwn(rocketEn.diagnostics, code), `English diagnostic coverage: ${code}`);
}
const registry = readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8');
const rocketSpec = registry.slice(registry.indexOf('  rocket: {'), registry.indexOf('  algaeHabitat: {'));
assert(!rocketSpec.includes('hideCount: true'), 'Rocket counts participate in ordinary demand calculation');
assert(rocketSpec.includes('maxCount: 1'), 'Each configured rocket exposes utilization from zero through one');
const palette = readFileSync(new URL('../Palette.tsx', import.meta.url), 'utf8');
assert(palette.includes("'geyser', 'rocket'"), 'The rocket category uses the existing process placement path');

await initializeI18n();
const proc = processById.get('rocket:KeroseneEngineClusterSmall');
assert(proc, 'The palette engine has a registered rocket process');
const ctx: DriverCtx<RocketConfig> = {
  nodeId: 'ui-rocket', proc, entityId: proc.entityId, cfg: config, count: 1,
  ports: rocketPorts(config), update: () => {}, getState: () => { throw new Error('Rendering must not mutate store'); },
};
const annotationLabels = (cfg: RocketConfig) => rocketAnnotations({ config: cfg, entityId: cfg.engineId })
  .filter((item) => item.kind === 'status').map((item) => item.label);
await i18n.changeLanguage('zh-CN');
assert.equal(i18n.t('nodes.rocketUtilization', {
  ns: 'interaction', count: 1, unit: '艘', utilization: 53,
}), '1艘 · 利用率 53%', 'A fractional rocket scale is presented as one physical craft plus utilization');
const chinese = renderToStaticMarkup(createElement(RocketPanel, { ctx }));
assert(chinese.includes('9 / 20 格') && chinese.includes('10 星图格') && chinese.includes('3.23 周期'));
assert(chinese.includes('139.5') && chinese.includes('69.75'), 'Accepted example shows the expected per-cycle inputs');
assert(chinese.includes('aria-label="上移小型固体氧化剂舱"'), 'Touch and keyboard sorting remains available');
assert(chinese.includes('每周期额定输入与输出'));
assert(chinese.includes('任务控制生效条件与计算'));
assert(rocketZh.pilot.missionControlActivation.includes('90 秒基准科研工作')
  && rocketZh.pilot.missionControlFormula.includes('基础引擎速度 × 20%')
  && rocketZh.pilot.missionControlActivation.includes('600 秒（1 周期）'));
const recoveryConfig: RocketConfig = { ...config, exhaustRecovery: true, exhaustEventMode: 'both',
  exhaustTravelDistance: 20, exhaustMissionInterval: 2, exhaustRecoveryRate: 0.5 };
const recoveryChinese = renderToStaticMarkup(createElement(RocketPanel, { ctx: {
  ...ctx, cfg: recoveryConfig, ports: rocketPorts(recoveryConfig),
} }));
assert(recoveryChinese.includes('尾气与尾焰回收') && recoveryChinese.includes('生成温度 990°C'));
assert(recoveryChinese.includes('尾焰期间名义热功率') && recoveryChinese.includes('折算平均回收热功率'));
assert(recoveryChinese.includes('>二氧化碳<'), 'The exhaust product uses the localized game name');
const recoveryChineseTags = annotationLabels(recoveryConfig);
assert(recoveryChineseTags.some((label) => label.includes('尾气回收：二氧化碳') && label.includes('990°C')));
assert(recoveryChineseTags.some((label) => label.includes('尾焰热量：平均')));
assert(chinese.includes('固定底部引擎') && !chinese.includes('更换引擎'));
assert(chinese.includes('燃料由当前引擎自动确定') && !chinese.includes('<select'), 'Global fuel and oxidizer selectors are replaced by automatic resource readouts');
const annotatedConfig: RocketConfig = {
  ...config, loadMode: 'full', oxidizerId: 'LiquidOxygen', modules: [
    createRocketModuleInstance('OxidizerTankLiquidCluster', 'tag-oxidizer'),
    createRocketModuleInstance('OrbitalCargoModule', 'tag-orbital'),
    createRocketModuleInstance('SolidCargoBaySmall', 'tag-solid'),
    createRocketModuleInstance('LiquidCargoBaySmall', 'tag-liquid'),
    createRocketModuleInstance('GasCargoBaySmall', 'tag-gas'),
    createRocketModuleInstance('ArtifactCargoBay', 'tag-artifact'),
    createRocketModuleInstance('SpecialCargoBayCluster', 'tag-critter'),
    createRocketModuleInstance('SolarPanelModule', 'tag-solar-a'),
    createRocketModuleInstance('SolarPanelModule', 'tag-solar-b'),
    createRocketModuleInstance('HabitatModuleSmall', 'tag-nose'),
  ],
};
const chineseTags = annotationLabels(annotatedConfig);
assert(chineseTags.includes('装载：燃料 450 kg · 氧化剂 450 kg'));
assert(chineseTags.includes('货舱：固体 18000 kg · 液体 9000 kg · 气体 3600 kg · 工艺品 1 件 · 小动物 1 只'));
assert(chineseTags.includes('最远航程后：氧化剂 337.5 kg'));
assert(chineseTags.includes('航行发电：引擎 240 W · 太阳能 120 W · 合计 360 W'));
assert(annotationLabels(config).includes('最远航程后：无剩余推进剂'));
await i18n.changeLanguage('en');
assert.equal(i18n.t('nodes.rocketUtilization', {
  ns: 'interaction', count: 1, unit: 'rocket', utilization: 53,
}), '1 rocket · 53% utilization');
const english = renderToStaticMarkup(createElement(RocketPanel, { ctx }));
assert(!/[\u3400-\u9fff]/u.test(english), 'All rendered labels, names, hints and accessibility text are English');
assert(english.includes('9 / 20 tiles') && english.includes('10 hexes') && english.includes('3.23 cycles'));
assert(!english.includes('diagnostics.'), 'Diagnostic translation keys do not leak into UI');
assert(english.includes('Fixed bottom engine') && !english.includes('Change engine'));
assert(english.includes('The engine determines the fuel automatically') && !english.includes('<select'));
assert(english.includes('Mission Control conditions and calculation'));
assert(rocketEn.pilot.missionControlActivation.includes('90 seconds of base research work')
  && rocketEn.pilot.missionControlFormula.includes('20% of the base engine speed')
  && rocketEn.pilot.missionControlActivation.includes('600 seconds (1 cycle)'));
const recoveryEnglish = renderToStaticMarkup(createElement(RocketPanel, { ctx: {
  ...ctx, cfg: recoveryConfig, ports: rocketPorts(recoveryConfig),
} }));
assert(recoveryEnglish.includes('Exhaust and plume recovery') && recoveryEnglish.includes('Spawn temperature 990°C'));
assert(!/[\u3400-\u9fff]/u.test(recoveryEnglish), 'Exhaust recovery settings are fully bilingual');
const englishTags = annotationLabels(annotatedConfig);
assert(englishTags.includes('Loaded: fuel 450 kg · oxidizer 450 kg'));
assert(englishTags.includes('Cargo: solid 18000 kg · liquid 9000 kg · gas 3600 kg · artifacts 1 · critters 1'));
assert(englishTags.includes('After maximum range: oxidizer 337.5 kg'));
assert(englishTags.includes('In-flight generation: engine 240 W · solar 120 W · total 360 W'));
for (const engine of ROCKET_ENGINES) {
  const engineConfig = defaultRocketConfig(engine.id);
  const engineProc = processById.get(`rocket:${engine.id}`)!;
  const markup = renderToStaticMarkup(createElement(RocketPanel, { ctx: {
    ...ctx, proc: engineProc, entityId: engine.id, cfg: engineConfig, ports: rocketPorts(engineConfig),
  } }));
  const shownEngines = ROCKET_ENGINES.filter((candidate) => markup.includes(`/oni-icons/${candidate.id}.png`));
  assert.deepEqual(shownEngines.map((candidate) => candidate.id), [engine.id], 'The panel only displays its own fixed engine');
}
await i18n.changeLanguage('zh-CN');

console.log('✅ Rocket UI: fixed engines, automatic top modules, stable manual ordering and inventory, assembled previews, catalog names, diagnostics, bilingual rendering and accepted cruise example');
