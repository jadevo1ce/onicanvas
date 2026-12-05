import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { materials, nameOf } from '../data/database';
import {
  DRIVER_TRANSFORMS,
  processes,
  processesConsuming,
} from '../data/processes';
import { i18n, initializeI18n } from '../i18n';
import {
  driverTransformActionLabel,
  driverTransformCandidateTitle,
  driverTransformWarningLabel,
  materialCandidateCatalogName,
  materialCandidateEntityTitle,
  materialCandidateRecipeTitle,
  materialCapabilityActionLabel,
  transitionCandidateTileName,
} from './materialCandidateGrouping';

const HAN_TEXT = /[\u3400-\u9fff\uf900-\ufaff]/;
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`, condition ? '' : detail ?? '');
  if (!condition) failures += 1;
};
const hanValues = (values: readonly string[]) => values.filter((value) => HAN_TEXT.test(value));

await initializeI18n();
await i18n.changeLanguage('en');

const catalogEntityTitles = processes.map((process) => materialCandidateEntityTitle(process, 'en'));
const catalogRecipeTitles = processes.map((process) => materialCandidateRecipeTitle(process, 'en'));
check('目录候选卡可见名与配方 title/aria 不透传中文',
  hanValues([...catalogEntityTitles, ...catalogRecipeTitles]).length === 0,
  hanValues([...catalogEntityTitles, ...catalogRecipeTitles]).slice(0, 20));
const genericOrInternalTitles = processes.flatMap((process, index) => {
  const values = [catalogEntityTitles[index], catalogRecipeTitles[index]];
  return values.filter((value) => (
    ['Process', 'Building', 'Critter', 'Plant', 'Geyser', 'Phase Transition', 'Material'].includes(value)
    || /(?:^|\s)(?:custom:|[a-z]{1,3}:\S+|\S+#\S+)/.test(value)
  )).map((value) => ({ processId: process.id, value }));
});
check('候选标题不暴露内部 ID 或泛化占位词',
  genericOrInternalTitles.length === 0,
  genericOrInternalTitles.slice(0, 20));
check('TemperatureChange 稳定 ID 显示为 Temperature Change',
  materialCandidateEntityTitle(
    processes.find((process) => process.entityId === 'TemperatureChange')!,
    'en',
  ) === 'Temperature Change');
check('Heating/Cooling 稳定 ID 显示为明确方向英文名',
  materialCandidateEntityTitle(
    processes.find((process) => process.entityId === 'TemperatureHeating')!,
    'en',
  ) === 'Heating'
  && materialCandidateEntityTitle(
    processes.find((process) => process.entityId === 'TemperatureCooling')!,
    'en',
  ) === 'Cooling');

const driverVisibleText = DRIVER_TRANSFORMS.flatMap((transform) => [
  driverTransformCandidateTitle(transform, 'en'),
  driverTransformActionLabel(transform, 'en'),
  driverTransformWarningLabel(transform, 'en') ?? '',
]);
check('全部驱动变换卡可见名、动作副标与 title/aria 不含中文',
  hanValues(driverVisibleText).length === 0,
  hanValues(driverVisibleText).slice(0, 20));
check('驱动变换卡不使用 Material 占位或内部 ID',
  driverVisibleText.every((value) => !value.startsWith('Material ·') && !/(?:custom:|\S+#\S+)/.test(value)),
  driverVisibleText.filter((value) => value.startsWith('Material ·') || /(?:custom:|\S+#\S+)/.test(value)));

const intents = new Map<string, ReturnType<typeof materialPlacementIntents>[number]>();
for (const material of materials) {
  for (const direction of ['input', 'output'] as const) {
    for (const intent of materialPlacementIntents(material.id, direction)) {
      intents.set(intent.intentId, intent);
    }
  }
}
const capabilityVisibleText = [...intents.values()].flatMap((intent) => {
  const entity = materialCandidateEntityTitle(intent.process, 'en');
  const action = materialCapabilityActionLabel(intent, 'en');
  return [entity, action, `${entity} · ${action}`];
});
check('全部 Provider capability 组合卡可见名与 title/aria 不含中文',
  intents.size > 0 && hanValues(capabilityVisibleText).length === 0,
  hanValues(capabilityVisibleText).slice(0, 20));
check('Provider capability 组合卡不使用泛化占位或内部 ID',
  capabilityVisibleText.every((value) => (
    !['Process', 'Building', 'Critter', 'Plant', 'Geyser', 'Material'].includes(value)
    && !/(?:custom:|\S+#\S+)/.test(value)
  )),
  capabilityVisibleText.filter((value) => (
    ['Process', 'Building', 'Critter', 'Plant', 'Geyser', 'Material'].includes(value)
    || /(?:custom:|\S+#\S+)/.test(value)
  )).slice(0, 20));

const transitions = processes.filter((process) => process.kind === 'transition');
const transitionVisibleText = transitions.flatMap((process) => {
  const inputId = process.inputs[0]?.materialId;
  const outputId = process.outputs[0]?.materialId;
  return [
    transitionCandidateTileName(
      process,
      'source',
      inputId ? materialCandidateCatalogName(inputId, nameOf(inputId), 'en') : 'Material',
      'en',
    ),
    transitionCandidateTileName(
      process,
      'dest',
      outputId ? materialCandidateCatalogName(outputId, nameOf(outputId), 'en') : 'Material',
      'en',
    ),
  ];
});
check('全部相变来源/去处卡视觉标题和 aria title 使用同一英文名',
  transitions.length > 0 && hanValues(transitionVisibleText).length === 0,
  hanValues(transitionVisibleText).slice(0, 20));
check('相变卡不使用 Material 占位或内部 ID',
  transitionVisibleText.every((value) => !/\bMaterial\b|(?:custom:|\S+#\S+)/.test(value)),
  transitionVisibleText.filter((value) => /\bMaterial\b|(?:custom:|\S+#\S+)/.test(value)).slice(0, 20));

const burgerProcesses = processesConsuming('Burger');
const burgerIntent = materialPlacementIntents('Burger', 'input')
  .find((intent) => intent.capabilityId === 'food:Burger');
const burgerSpoilage = DRIVER_TRANSFORMS.find((transform) => transform.id === 'spoil:Burger');
const burgerVisibleText = [
  ...burgerProcesses.map((process) => materialCandidateEntityTitle(process, 'en')),
  ...(burgerIntent ? [
    materialCandidateEntityTitle(burgerIntent.process, 'en'),
    materialCapabilityActionLabel(burgerIntent, 'en'),
  ] : []),
  ...(burgerSpoilage ? [driverTransformCandidateTitle(burgerSpoilage, 'en')] : []),
];
check('Frost Burger 截图路径的复制人食物、哈奇养殖与腐烂候选均英文化',
  burgerVisibleText.includes('Duplicant')
  && burgerVisibleText.includes('Duplicant Food')
  && burgerVisibleText.includes('Hatch Ranching')
  && burgerVisibleText.includes('Sage Hatch Ranching')
  && burgerVisibleText.includes('Frost Burger · Food Spoilage')
  && hanValues(burgerVisibleText).length === 0,
  burgerVisibleText);

const browserSampleMaterials = ['Oxygen', 'CrudeOil', 'Electrobank', 'EmptyElectrobank', 'Gunk'];
const browserSampleText = browserSampleMaterials.flatMap((materialId) => [
  ...processesConsuming(materialId).map((process) => materialCandidateEntityTitle(process, 'en')),
  ...DRIVER_TRANSFORMS.filter((transform) => transform.source === materialId)
    .map((transform) => driverTransformCandidateTitle(transform, 'en')),
  ...materialPlacementIntents(materialId, 'input').flatMap((intent) => [
    materialCandidateEntityTitle(intent.process, 'en'),
    materialCapabilityActionLabel(intent, 'en'),
  ]),
]);
check('Oxygen / Crude Oil / power bank / Gunk 浏览器样本的视觉与 aria 文本不含中文',
  hanValues(browserSampleText).length === 0,
  hanValues(browserSampleText));

await i18n.changeLanguage('zh-CN');
if (failures > 0) process.exitCode = 1;
else console.log('\nMaterialDetail 候选卡英文展示覆盖检查全部通过 ✅');
