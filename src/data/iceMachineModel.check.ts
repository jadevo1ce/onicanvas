// Current-game Ice Machine regression: node --import tsx src/data/iceMachineModel.check.ts
import {
  DEFAULT_ICE_MACHINE_NODE_CONFIG,
  ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S,
  ICE_MACHINE_FREEZE_TEMPERATURE_C,
  ICE_MACHINE_HEAT_REMOVAL_KDTU_S,
  ICE_MACHINE_NET_HEAT_DELETION_KDTU_S,
  ICE_MACHINE_TARGET_TEMPERATURE_C,
  ICE_MACHINE_WATER_STORAGE_KG,
  ICE_SPECIFIC_HEAT_KDTU_KG_K,
  WATER_SPECIFIC_HEAT_KDTU_KG_K,
  iceMachineNodePorts,
  normalizeIceMachineNodeConfig,
} from './iceMachineModel';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const near = (left: number, right: number, epsilon = 1e-9) =>
  Math.abs(left - right) <= epsilon * Math.max(1, Math.abs(left), Math.abs(right));

const model = iceMachineNodePorts(DEFAULT_ICE_MACHINE_NODE_CONFIG);
const expectedCoolingPerKg = WATER_SPECIFIC_HEAT_KDTU_KG_K
  * (20 - ICE_MACHINE_FREEZE_TEMPERATURE_C)
  + ICE_SPECIFIC_HEAT_KDTU_KG_K
  * (ICE_MACHINE_FREEZE_TEMPERATURE_C - ICE_MACHINE_TARGET_TEMPERATURE_C);
const expectedRate = ICE_MACHINE_HEAT_REMOVAL_KDTU_S / expectedCoolingPerKg * 1000;

check('20°C Water throughput follows the decompiled 80 kDTU/s budget',
  near(model.meta.throughputGs, expectedRate), model.meta);
check('mass is conserved from Water to the selected solid',
  near(model.inputs[0].rate, model.outputs[0].rate));
check('default output is Ice at -20°C',
  model.outputs[0].materialId === 'Ice'
  && model.outputs[0].temperatureC === ICE_MACHINE_TARGET_TEMPERATURE_C);
check('Snow selection keeps the same throughput and output temperature', (() => {
  const snow = iceMachineNodePorts({ inputTemperatureC: 20, outputMaterialId: 'Snow' });
  return snow.outputs[0].materialId === 'Snow'
    && snow.outputs[0].temperatureC === ICE_MACHINE_TARGET_TEMPERATURE_C
    && near(snow.meta.throughputGs, model.meta.throughputGs);
})());
check('one full 60 kg load duration matches the steady throughput',
  near(model.meta.batchSeconds, ICE_MACHINE_WATER_STORAGE_KG / (model.meta.throughputGs / 1000)));
check('gross cooling and building heat give 64 kDTU/s net deletion',
  ICE_MACHINE_HEAT_REMOVAL_KDTU_S - ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S
    === ICE_MACHINE_NET_HEAT_DELETION_KDTU_S
  && model.meta.netHeatDeletionKDTUPerS === 64);
check('only room heat is exported, with no heat input or solid temperature on the heat port',
  model.inputs.length === 1 && model.inputs[0].materialId === 'Water'
  && model.outputs.length === 2 && model.outputs[1].materialId === 'Heat'
  && model.outputs[1].rate === 16 && model.outputs[1].temperatureC == null);
check('invalid settings normalize to safe current-game options', (() => {
  const normalized = normalizeIceMachineNodeConfig({ inputTemperatureC: Number.NaN, outputMaterialId: 'Ice' });
  return normalized.inputTemperatureC === 20 && normalized.outputMaterialId === 'Ice';
})());

if (failures) process.exit(1);
console.log('\nIce Machine model checks passed ✅');
