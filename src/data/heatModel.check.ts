// Heat conversion model regression: pnpm exec tsx src/data/heatModel.check.ts
import { flowDisplayValue, flowLabel, flowToGs, flowUnitLabel } from './database';
import {
  aquatunerCoolantStats,
  commonCoolantComboStats,
  defaultTransitionTemperatureC,
  heatReleasedByTemperatureChangeKDTUPerS,
  heatTransferNodePorts,
  liquidTepidizerNodePorts,
  liquidTepidizerStats,
  materialTemperatureRangeC,
  metalRefineryCoolantHeatKDTU,
  metalRefineryCoolantHeatKDTUPerS,
  steamTurbineAquatunerComboStats,
  steamTurbineNodePorts,
  steamTurbineStats,
  thermalConditionerFluidStats,
  THERMO_REGULATOR,
  THERMO_REGULATOR_GASES,
  solveTemperatureChangeFromHeat,
  temperatureAfterAbsorbingHeatKDTUPerS,
  temperatureAfterReleasingHeatKDTUPerS,
  temperatureChangeKnownTemperatureSide,
  temperatureChangeKnownTemperatureSidePatch,
  temperatureChangeNodePorts,
  temperatureChangePlan,
  temperatureChangeTemperatureMode,
  temperatureChangeTemperatureModePatch,
  transitionKnownTemperatureSide,
  transitionKnownTemperatureSidePatch,
  transitionNodePorts,
  transitionTemperatureMode,
  transitionTemperatureModePatch,
} from './heatModel';
import { processById } from './processes';

let fails = 0;
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;
const check = (label: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'OK' : 'FAIL'} ${label}${extra ? ` ${extra}` : ''}`);
};

const turbine200 = steamTurbineStats({ steamTempC: 200, openInlets: 5 });
check('steam turbine at 200C absorbs 877.59 kDTU/s', near(turbine200.heatAbsorbedKDTUPerS, 877.59), `got ${turbine200.heatAbsorbedKDTUPerS}`);
check('steam turbine at 200C produces 850 W', near(turbine200.powerW, 850), `got ${turbine200.powerW}`);
check('steam turbine at 200C emits 91.76 kDTU/s to the turbine room', near(turbine200.turbineHeatKDTUPerS, 91.759), `got ${turbine200.turbineHeatKDTUPerS}`);
check('steam turbine at 200C deletes 785.83 kDTU/s net', near(turbine200.netHeatDeletedKDTUPerS, 785.831), `got ${turbine200.netHeatDeletedKDTUPerS}`);

const oneInletHotTurbine = steamTurbineStats({ steamTempC: 620, openInlets: 1 });
check('steam turbine with one inlet is capped at 425 W', near(oneInletHotTurbine.powerW, 425), `got ${oneInletHotTurbine.powerW}`);
check('single-inlet power cap does not halve 0.4kg/s steam heat deletion',
  near(oneInletHotTurbine.steamFlowKgS, 0.4)
  && near(oneInletHotTurbine.heatAbsorbedKDTUPerS, 877.59),
  JSON.stringify(oneInletHotTurbine));

const superCoolant = aquatunerCoolantStats('SuperCoolant');
check('super coolant aquatuner full pipe moves 1181.60 kDTU/s', near(superCoolant.heatMovedKDTUPerS, 1181.6), `got ${superCoolant.heatMovedKDTUPerS}`);
check('super coolant aquatuner efficiency is about 984.67 DTU/J', near(superCoolant.dtuPerJ, 984.67), `got ${superCoolant.dtuPerJ}`);

const water = aquatunerCoolantStats('Water');
check('water aquatuner full pipe moves 585.06 kDTU/s', near(water.heatMovedKDTUPerS, 585.06), `got ${water.heatMovedKDTUPerS}`);
check('water aquatuner power cost is about 2.05 W per kDTU/s moved', near(water.powerPerKDTUPerS, 2.051), `got ${water.powerPerKDTUPerS}`);

const waterHeatTransfer = heatTransferNodePorts({ coolantId: 'Water', flowKgS: 10 });
check('heat transfer node consumes cold-side Heat', near(waterHeatTransfer.inputs.find((p) => p.materialId === 'Heat')?.rate ?? 0, water.heatMovedKDTUPerS), JSON.stringify(waterHeatTransfer.inputs));
check('heat transfer node releases hot-side Heat', near(waterHeatTransfer.outputs.find((p) => p.materialId === 'Heat')?.rate ?? 0, water.heatMovedKDTUPerS), JSON.stringify(waterHeatTransfer.outputs));
const ignoredWaterHeatTransfer = heatTransferNodePorts({ coolantId: 'Water', flowKgS: 10, heatMode: 'ignore' });
check('heat transfer node can opt out of Heat accounting', ignoredWaterHeatTransfer.inputs.length === 0 && ignoredWaterHeatTransfer.outputs.length === 0, JSON.stringify(ignoredWaterHeatTransfer));
check('liquid aquatuner ignores gas-only continuous packet mode',
  heatTransferNodePorts({ coolantId: 'Water', flowKgS: 5, packetMode: 'continuous' }).meta.config.packetMode === 'full');
check('heat transfer node keeps aquatuner power as meta', near(waterHeatTransfer.meta.powerW, 1200), JSON.stringify(waterHeatTransfer.meta));
check('heat transfer node does not expose Power as a material port', !waterHeatTransfer.inputs.some((p) => p.materialId === 'Power'), JSON.stringify(waterHeatTransfer.inputs));

const oxygenRegulator = thermalConditionerFluidStats(THERMO_REGULATOR.id, {
  coolantId: 'Oxygen', flowKgS: 1, inputTemperatureC: 20, packetMode: 'full',
});
check('thermo regulator cools 1kg/s oxygen by 14C',
  near(oxygenRegulator.inputTemperatureC, 20)
  && near(oxygenRegulator.outputTemperatureC, 6)
  && near(oxygenRegulator.heatMovedKDTUPerS, 14.07)
  && near(oxygenRegulator.powerW, 240), JSON.stringify(oxygenRegulator));
const hydrogenHalfFullPackets = thermalConditionerFluidStats(THERMO_REGULATOR.id, {
  coolantId: 'Hydrogen', flowKgS: 0.5, inputTemperatureC: 20, packetMode: 'full',
});
check('thermo regulator full-packet duty cycle halves both hydrogen heat and average power',
  near(hydrogenHalfFullPackets.heatMovedKDTUPerS, 16.8)
  && near(hydrogenHalfFullPackets.activeFraction, 0.5)
  && near(hydrogenHalfFullPackets.powerW, 120), JSON.stringify(hydrogenHalfFullPackets));
const hydrogenHalfContinuous = thermalConditionerFluidStats(THERMO_REGULATOR.id, {
  coolantId: 'Hydrogen', flowKgS: 0.5, inputTemperatureC: 20, packetMode: 'continuous',
});
check('thermo regulator continuous small packets move half-flow heat but still draw 240W',
  near(hydrogenHalfContinuous.heatMovedKDTUPerS, 16.8)
  && near(hydrogenHalfContinuous.activeFraction, 1)
  && near(hydrogenHalfContinuous.powerW, 240), JSON.stringify(hydrogenHalfContinuous));
const nearAbsoluteZeroHydrogen = thermalConditionerFluidStats(THERMO_REGULATOR.id, {
  coolantId: 'Hydrogen', flowKgS: 1, inputTemperatureC: -270,
});
check('thermo regulator clamps output at 1K and uses only the available 2.15C delta',
  near(nearAbsoluteZeroHydrogen.outputTemperatureC, -272.15)
  && near(nearAbsoluteZeroHydrogen.effectiveTemperatureDeltaC, 2.15)
  && near(nearAbsoluteZeroHydrogen.heatMovedKDTUPerS, 5.16), JSON.stringify(nearAbsoluteZeroHydrogen));
const condensingOxygen = thermalConditionerFluidStats(THERMO_REGULATOR.id, {
  coolantId: 'Oxygen', flowKgS: 1, inputTemperatureC: -175,
});
check('thermo regulator flags pipe-damaging oxygen condensation risk',
  condensingOxygen.phaseChangeRisk
  && condensingOxygen.phaseChangeTriggerC != null
  && condensingOxygen.outputTemperatureC < condensingOxygen.phaseChangeTriggerC,
  JSON.stringify(condensingOxygen));
const invalidLiquidInRegulator = heatTransferNodePorts({ coolantId: 'Water' }, THERMO_REGULATOR.id);
check('thermo regulator accepts public gases and rejects liquid coolant selections',
  THERMO_REGULATOR_GASES.includes('Hydrogen')
  && !THERMO_REGULATOR_GASES.includes('Water')
  && invalidLiquidInRegulator.meta.config.coolantId === THERMO_REGULATOR.defaultGasId,
  JSON.stringify(invalidLiquidInRegulator.meta.config));

const superCombo = steamTurbineAquatunerComboStats({ steamTempC: 200, openInlets: 5, coolantId: 'SuperCoolant' });
check('200C turbine + super coolant cooling spends about 93.19 W', near(superCombo.aquatunerPowerW, 93.19), `got ${superCombo.aquatunerPowerW}`);
check('200C turbine + super coolant net power is about 756.81 W', near(superCombo.netPowerW, 756.81), `got ${superCombo.netPowerW}`);
check('200C turbine + super coolant net ratio is about 0.963 W/kDTU/s external heat', near(superCombo.netPowerPerExternalHeat, 0.963, 0.001), `got ${superCombo.netPowerPerExternalHeat}`);
check('200C turbine + super coolant needs less than 0.08 aquatuner uptime', near(superCombo.requiredAquatunerUtilization, 0.0777, 0.0005), `got ${superCombo.requiredAquatunerUtilization}`);

const steamBuildingPorts = steamTurbineNodePorts({ steamTempC: 200, openInlets: 5 });
check('steam turbine building node consumes 2kg/s Steam', near(steamBuildingPorts.inputs.find((p) => p.materialId === 'Steam')?.rate ?? 0, 2000), JSON.stringify(steamBuildingPorts.inputs));
check('steam turbine building node outputs 2kg/s Water', near(steamBuildingPorts.outputs.find((p) => p.materialId === 'Water')?.rate ?? 0, 2000), JSON.stringify(steamBuildingPorts.outputs));
check('steam turbine building node keeps 850 W Power as meta', near(steamBuildingPorts.meta.powerOutputW, 850), JSON.stringify(steamBuildingPorts.meta));
check('steam turbine building node does not expose Power as a material port', !steamBuildingPorts.outputs.some((p) => p.materialId === 'Power'), JSON.stringify(steamBuildingPorts.outputs));
check('steam turbine building node outputs 10% + 4 kDTU/s self heat', near(steamBuildingPorts.outputs.find((p) => p.materialId === 'Heat')?.rate ?? 0, turbine200.turbineHeatKDTUPerS), JSON.stringify(steamBuildingPorts.outputs));

const coldSteamBuildingPorts = steamTurbineNodePorts({ steamTempC: 124, openInlets: 5 });
check('steam turbine config keeps temperatures below 125C', coldSteamBuildingPorts.meta.config.steamTempC === 124, JSON.stringify(coldSteamBuildingPorts.meta.config));
check('steam turbine below 125C has no material or heat ports', coldSteamBuildingPorts.inputs.length === 0 && coldSteamBuildingPorts.outputs.length === 0, JSON.stringify(coldSteamBuildingPorts));
check('steam turbine below 125C has zero flow, heat and power',
  coldSteamBuildingPorts.meta.turbine.steamFlowGs === 0
  && coldSteamBuildingPorts.meta.turbine.waterOutGs === 0
  && coldSteamBuildingPorts.meta.heatInputKDTUPerS === 0
  && coldSteamBuildingPorts.meta.turbine.turbineHeatKDTUPerS === 0
  && coldSteamBuildingPorts.meta.powerOutputW === 0,
  JSON.stringify(coldSteamBuildingPorts.meta));
const thresholdSteamBuildingPorts = steamTurbineNodePorts({ steamTempC: 125, openInlets: 5 });
check('steam turbine starts exactly at 125C', thresholdSteamBuildingPorts.meta.turbine.active
  && thresholdSteamBuildingPorts.inputs.some((p) => p.materialId === 'Steam')
  && thresholdSteamBuildingPorts.outputs.some((p) => p.materialId === 'Water'));

const tepidizer = liquidTepidizerStats();
check('liquid tepidizer defaults to normal 960 W mode', tepidizer.mode === 'normal' && near(tepidizer.powerW, 960), JSON.stringify(tepidizer));
check('liquid tepidizer normal mode outputs 975.36 kDTU/s total heat', near(tepidizer.heatKDTUPerS, 975.36), `got ${tepidizer.heatKDTUPerS}`);
check('liquid tepidizer normal mode splits 960 + 15.36 kDTU/s', near(tepidizer.environmentHeatKDTUPerS, 960) && near(tepidizer.buildingHeatKDTUPerS, 15.36), JSON.stringify(tepidizer));
const turboTepidizer = liquidTepidizerStats({ mode: 'turbo' });
check('liquid tepidizer turbo mode consumes 4000 W', near(turboTepidizer.powerW, 4000), JSON.stringify(turboTepidizer));
check('liquid tepidizer turbo mode outputs 4064 kDTU/s total heat', near(turboTepidizer.heatKDTUPerS, 4064), JSON.stringify(turboTepidizer));
check('liquid tepidizer turbo mode splits 4000 + 64 kDTU/s', near(turboTepidizer.environmentHeatKDTUPerS, 4000) && near(turboTepidizer.buildingHeatKDTUPerS, 64), JSON.stringify(turboTepidizer));
check('liquid tepidizer both modes preserve 1016 DTU/J total efficiency', near(tepidizer.dtuPerJ, 1016) && near(turboTepidizer.dtuPerJ, 1016), `${tepidizer.dtuPerJ}, ${turboTepidizer.dtuPerJ}`);
check('liquid tepidizer node ports follow selected mode', near(liquidTepidizerNodePorts({ mode: 'turbo' }).outputs[0]?.rate ?? 0, 4064));

const waterCombo = steamTurbineAquatunerComboStats({ steamTempC: 200, openInlets: 5, coolantId: 'Water' });
check('200C turbine + water cooling spends about 188.20 W', near(waterCombo.aquatunerPowerW, 188.2), `got ${waterCombo.aquatunerPowerW}`);
check('200C turbine + water net ratio is about 0.842 W/kDTU/s external heat', near(waterCombo.netPowerPerExternalHeat, 0.842, 0.001), `got ${waterCombo.netPowerPerExternalHeat}`);

const hotSuperCombo = steamTurbineAquatunerComboStats({ steamTempC: 300, openInlets: 5, coolantId: 'SuperCoolant' });
check('300C turbine power is capped', hotSuperCombo.turbine.powerCapped && near(hotSuperCombo.grossPowerW, 850), `got ${hotSuperCombo.grossPowerW}`);
check('300C turbine + super coolant ratio drops after power cap', hotSuperCombo.netPowerPerExternalHeat < superCombo.netPowerPerExternalHeat, `got ${hotSuperCombo.netPowerPerExternalHeat}`);

const waterStableRange = materialTemperatureRangeC('Water');
check('water stable range uses +3C phase hysteresis', near(waterStableRange.maxC ?? 0, 102.35), `got ${waterStableRange.maxC}`);
check('water -> steam default output temp is phase point +3C', near(defaultTransitionTemperatureC('t:Water>Steam'), 102.35), `got ${defaultTransitionTemperatureC('t:Water>Steam')}`);
check('steam -> water default output temp is phase point -3C', near(defaultTransitionTemperatureC('t:Steam>Water'), 96.35), `got ${defaultTransitionTemperatureC('t:Steam>Water')}`);
check('forced phase transition uses same +3C trigger default', near(defaultTransitionTemperatureC('tf:SaltWater>Steam'), defaultTransitionTemperatureC('t:SaltWater>Steam')), `got ${defaultTransitionTemperatureC('tf:SaltWater>Steam')} vs ${defaultTransitionTemperatureC('t:SaltWater>Steam')}`);
const waterSteamDefaultPorts = transitionNodePorts({ id: 't:Water>Steam', inputs: [{ materialId: 'Water', rate: 1 }], outputs: [{ materialId: 'Steam', rate: 1 }] }, { fromC: 95 });
check('transition node uses default output trigger temp once input temp is known', near(waterSteamDefaultPorts.meta.config.phaseC, 102.35), `got ${waterSteamDefaultPorts.meta.config.phaseC}`);
const oxyliteProcess = processById.get('t:OxyRock>Oxygen');
if (!oxyliteProcess) throw new Error('Missing Oxylite sublimation process');
const oxyliteDefaultPorts = transitionNodePorts(oxyliteProcess, {});
const oxyliteHeatPorts = transitionNodePorts(oxyliteProcess, { heatMode: 'normal' });
check('Oxylite sublimation defaults to ignoring Heat', oxyliteDefaultPorts.meta.config.heatMode === 'ignore'
  && ![...oxyliteDefaultPorts.inputs, ...oxyliteDefaultPorts.outputs].some((port) => port.materialId === 'Heat'), JSON.stringify(oxyliteDefaultPorts));
check('Sublimation cannot explicitly enable Heat accounting', oxyliteHeatPorts.meta.config.heatMode === 'ignore'
  && ![...oxyliteHeatPorts.inputs, ...oxyliteHeatPorts.outputs].some((port) => port.materialId === 'Heat'), JSON.stringify(oxyliteHeatPorts));
check('other phase transitions still default to Heat accounting', waterSteamDefaultPorts.meta.config.heatMode === 'normal');
const waterSteamIgnoredPorts = transitionNodePorts(
  { id: 't:Water>Steam', inputs: [{ materialId: 'Water', rate: 1 }], outputs: [{ materialId: 'Steam', rate: 1 }] },
  { fromC: 95, phaseCMode: 'fromHeat', heatMode: 'ignore' },
);
check('other phase transitions can disable Heat accounting', waterSteamIgnoredPorts.meta.config.heatMode === 'ignore'
  && ![...waterSteamIgnoredPorts.inputs, ...waterSteamIgnoredPorts.outputs].some((port) => port.materialId === 'Heat'), JSON.stringify(waterSteamIgnoredPorts));
check('ignoring transition Heat overrides legacy inverse-temperature flags', waterSteamIgnoredPorts.meta.config.fromCMode === 'manual'
  && waterSteamIgnoredPorts.meta.config.phaseCMode === 'manual', JSON.stringify(waterSteamIgnoredPorts.meta.config));
const transitionInversePatch = transitionTemperatureModePatch({ fromC: 95, phaseC: 102.35 }, 'inverse');
check('transition inverse mode keeps one known input and clears the unknown output',
  transitionTemperatureMode('t:Water>Steam', transitionInversePatch) === 'inverse'
  && transitionKnownTemperatureSide('t:Water>Steam', transitionInversePatch) === 'input'
  && transitionInversePatch.fromC === 95
  && transitionInversePatch.phaseC === undefined
  && transitionInversePatch.phaseCMode === 'fromHeat', JSON.stringify(transitionInversePatch));
const transitionKnownOutputPatch = transitionKnownTemperatureSidePatch(transitionInversePatch, 'output');
check('transition inverse mode can switch to one known output',
  transitionKnownTemperatureSide('t:Water>Steam', transitionKnownOutputPatch) === 'output'
  && transitionKnownOutputPatch.fromC === undefined
  && transitionKnownOutputPatch.fromCMode === 'fromHeat'
  && transitionKnownOutputPatch.phaseCMode === 'manual', JSON.stringify(transitionKnownOutputPatch));
const legacyDoubleTransitionInverse = transitionNodePorts(
  { id: 't:Water>Steam', inputs: [{ materialId: 'Water', rate: 1 }], outputs: [{ materialId: 'Steam', rate: 1 }] },
  { fromCMode: 'fromHeat', phaseCMode: 'fromHeat' },
).meta.config;
check('legacy transition with two unknown temperatures migrates to one unknown output',
  legacyDoubleTransitionInverse.fromCMode === 'manual'
  && legacyDoubleTransitionInverse.phaseCMode === 'fromHeat', JSON.stringify(legacyDoubleTransitionInverse));
const waterSteamOverridePorts = transitionNodePorts({ id: 't:Water>Steam', inputs: [{ materialId: 'Water', rate: 1 }], outputs: [{ materialId: 'Steam', rate: 1 }] }, { fromC: 95, phaseC: 99.35 });
check('transition node defaults can be overridden per node', near(waterSteamOverridePorts.meta.config.phaseC, 99.35), `got ${waterSteamOverridePorts.meta.config.phaseC}`);
const tempChange = heatReleasedByTemperatureChangeKDTUPerS({ materialId: 'Water', flowGs: 1000, fromC: 95, toC: 25 });
check('1kg/s water cooling from 95C to 25C releases 292.53 kDTU/s', near(tempChange, 292.53), `got ${tempChange}`);
check('Heat UI unit is per cycle', flowUnitLabel('Heat') === 'MDTU/周期', `got ${flowUnitLabel('Heat')}`);
check('Heat UI display converts kDTU/s to MDTU/cycle', near(flowDisplayValue('Heat', tempChange), 175.52, 0.01), `got ${flowDisplayValue('Heat', tempChange)}`);
check('Heat UI input converts MDTU/cycle back to kDTU/s', near(flowToGs('Heat', 175.52), 292.53, 0.01), `got ${flowToGs('Heat', 175.52)}`);
check('Heat label is per cycle', flowLabel('Heat', tempChange) === '175.52 MDTU/周期', `got ${flowLabel('Heat', tempChange)}`);

const tempNodeCooling = temperatureChangeNodePorts({ materialId: 'Water', flowGs: 1000, fromC: 95, toC: 25 });
const tempChangeCoeff = tempChange / 1000;
check('temperature node cooling consumes Water as 1g/s coefficient', near(tempNodeCooling.inputs.find((p) => p.materialId === 'Water')?.rate ?? 0, 1), JSON.stringify(tempNodeCooling.inputs));
check('temperature node cooling outputs Water as 1g/s coefficient', near(tempNodeCooling.outputs.find((p) => p.materialId === 'Water')?.rate ?? 0, 1), JSON.stringify(tempNodeCooling.outputs));
check('temperature node cooling outputs Heat as a real coefficient port', near(tempNodeCooling.outputs.find((p) => p.materialId === 'Heat')?.rate ?? 0, tempChangeCoeff, 0.00001), JSON.stringify(tempNodeCooling.outputs));
check('temperature node cooling exposes released heat coefficient in meta', near(tempNodeCooling.meta.heatOutputKDTUPerS, tempChangeCoeff, 0.00001), `got ${tempNodeCooling.meta.heatOutputKDTUPerS}`);
const tempNodeHeating = temperatureChangeNodePorts({ materialId: 'Water', flowGs: 1000, fromC: 25, toC: 95 });
check('temperature node heating consumes Heat as a real coefficient port', near(tempNodeHeating.inputs.find((p) => p.materialId === 'Heat')?.rate ?? 0, tempChangeCoeff, 0.00001), JSON.stringify(tempNodeHeating.inputs));
check('temperature node heating exposes absorbed heat coefficient in meta', near(tempNodeHeating.meta.heatInputKDTUPerS, tempChangeCoeff, 0.00001), `got ${tempNodeHeating.meta.heatInputKDTUPerS}`);
const legacyIgnoredTemperature = temperatureChangeNodePorts({ materialId: 'Water', fromC: 95, toC: 25, heatMode: 'ignore' });
check('ignored temperature change keeps 1:1 material flow without Heat accounting', legacyIgnoredTemperature.meta.config.heatMode === 'ignore'
  && legacyIgnoredTemperature.inputs.some((port) => port.materialId === 'Water' && near(port.rate, 1))
  && legacyIgnoredTemperature.outputs.some((port) => port.materialId === 'Water' && near(port.rate, 1))
  && !legacyIgnoredTemperature.inputs.some((port) => port.materialId === 'Heat')
  && !legacyIgnoredTemperature.outputs.some((port) => port.materialId === 'Heat')
  && near(legacyIgnoredTemperature.meta.heatInputKDTUPerS, 0)
  && near(legacyIgnoredTemperature.meta.heatOutputKDTUPerS, 0), JSON.stringify(legacyIgnoredTemperature));

const inverseTemperaturePatch = temperatureChangeTemperatureModePatch({ fromC: 20, toC: 80 }, 'inverse');
check('temperature UI inverse mode keeps input known and solves only output',
  temperatureChangeTemperatureMode(inverseTemperaturePatch) === 'inverse'
  && temperatureChangeKnownTemperatureSide(inverseTemperaturePatch) === 'input'
  && inverseTemperaturePatch.fromCMode === 'manual'
  && inverseTemperaturePatch.fromC === 20
  && inverseTemperaturePatch.toCMode === 'fromHeat'
  && inverseTemperaturePatch.toC === undefined
  && inverseTemperaturePatch.heatMode === 'normal', JSON.stringify(inverseTemperaturePatch));
const knownOutputPatch = temperatureChangeKnownTemperatureSidePatch(inverseTemperaturePatch, 'output');
check('temperature UI inverse mode can switch to one known output temperature',
  temperatureChangeKnownTemperatureSide(knownOutputPatch) === 'output'
  && knownOutputPatch.fromCMode === 'fromHeat'
  && knownOutputPatch.fromC === undefined
  && knownOutputPatch.toCMode === 'manual', JSON.stringify(knownOutputPatch));
const fixedTemperaturePatch = temperatureChangeTemperatureModePatch(knownOutputPatch, 'fixed');
check('temperature UI fixed mode requires two manual temperatures without inventing the unknown value',
  temperatureChangeTemperatureMode(fixedTemperaturePatch) === 'fixed'
  && fixedTemperaturePatch.fromCMode === 'manual'
  && fixedTemperaturePatch.fromC === undefined
  && fixedTemperaturePatch.toCMode === 'manual'
  && fixedTemperaturePatch.toC === undefined, JSON.stringify(fixedTemperaturePatch));
const invalidDoubleInverse = temperatureChangeNodePorts({
  fromC: 20,
  fromCMode: 'fromHeat',
  toC: 80,
  toCMode: 'fromHeat',
  heatMode: 'ignore',
}).meta.config;
check('ignore mode overrides legacy inverse flags and keeps Heat disabled',
  invalidDoubleInverse.fromCMode === 'manual'
  && invalidDoubleInverse.toCMode === 'manual'
  && invalidDoubleInverse.heatMode === 'ignore', JSON.stringify(invalidDoubleInverse));

const steamCooling = temperatureChangePlan({ materialId: 'Steam', flowGs: 1000, fromC: 200, toC: 125 });
check('temperature plan: steam cooling stays Steam', steamCooling.outputMaterialId === 'Steam' && !steamCooling.phaseChanged, `got ${steamCooling.outputMaterialId}`);
check('temperature plan: steam cooling emits only temperature steps', steamCooling.steps.every((step) => step.kind === 'temperature'));

const overHotWater = temperatureChangePlan({ materialId: 'Water', flowGs: 1000, fromC: 95, toC: 200 });
check('temperature plan: overheated water automatically becomes Steam at requested temperature', overHotWater.outputMaterialId === 'Steam' && overHotWater.phaseChanged && near(overHotWater.toC, 200), `to=${overHotWater.toC} out=${overHotWater.outputMaterialId}`);
check('temperature plan: cross-phase heat is split between Water and Steam', overHotWater.steps.some((step) => step.kind === 'temperature' && step.materialId === 'Water')
  && overHotWater.steps.some((step) => step.kind === 'phase' && step.materialId === 'Water')
  && overHotWater.steps.some((step) => step.kind === 'temperature' && step.materialId === 'Steam'), JSON.stringify(overHotWater.steps));
const steamToIce = temperatureChangePlan({ materialId: 'Steam', flowGs: 1000, fromC: 200, toC: -20 });
check('temperature plan: gas can cross two phase points to become solid in one node', steamToIce.outputMaterialId === 'Ice'
  && steamToIce.steps.filter((step) => step.kind === 'phase').length === 2
  && near(steamToIce.outputs[0]?.temperatureC ?? 0, -20), JSON.stringify(steamToIce.outputs));
const boiledSaltWater = temperatureChangePlan({ materialId: 'SaltWater', flowGs: 1000, fromC: 20, toC: 200 });
check('temperature plan: automatic phase keeps natural byproduct ratios', near(boiledSaltWater.outputs.find((output) => output.materialId === 'Steam')?.flowGs ?? 0, 930)
  && near(boiledSaltWater.outputs.find((output) => output.materialId === 'Salt')?.flowGs ?? 0, 70), JSON.stringify(boiledSaltWater.outputs));
const unstableSteamInput = temperatureChangePlan({ materialId: 'Steam', flowGs: 1000, fromC: 20, toC: -20 });
check('temperature plan: unstable input phase converts immediately instead of clamping temperature', unstableSteamInput.outputMaterialId === 'Ice'
  && unstableSteamInput.fromC === 20
  && unstableSteamInput.warnings.some((warning) => warning.includes('节点入口将立即相变')), JSON.stringify(unstableSteamInput.warnings));

const crudeOilCrackingHeat = temperatureChangePlan({ materialId: 'CrudeOil', flowGs: 1000, fromC: 100, toC: 402.85 }).heatConsumedKDTUPerS;
const methaneAfterHeatingOil = temperatureAfterReleasingHeatKDTUPerS({ materialId: 'Methane', flowGs: 1000, fromC: 540, heatReleasedKDTUPerS: crudeOilCrackingHeat, minC: -100 });
check('temperature solver: methane final temp is solved from crude oil heat demand', methaneAfterHeatingOil.toC < 540 && methaneAfterHeatingOil.toC > -100, `got ${methaneAfterHeatingOil.toC}`);
check('temperature solver: methane release matches crude oil heat demand', near(methaneAfterHeatingOil.heatProducedKDTUPerS, crudeOilCrackingHeat, 0.001), `got ${methaneAfterHeatingOil.heatProducedKDTUPerS} vs ${crudeOilCrackingHeat}`);
const waterAbsorbBack = temperatureAfterAbsorbingHeatKDTUPerS({ materialId: 'Water', flowGs: 1000, fromC: 20, heatAbsorbedKDTUPerS: tempChange });
check('temperature solver: water absorbs heat back to 90C', near(waterAbsorbBack.toC, 90, 0.001), `got ${waterAbsorbBack.toC}`);
const waterHeatCrossing = temperatureAfterAbsorbingHeatKDTUPerS({ materialId: 'Water', flowGs: 1000, fromC: 20, heatAbsorbedKDTUPerS: 600 });
check('legacy single-phase temperature helper still keeps material topology', waterHeatCrossing.outputMaterialId === 'Water'
  && waterHeatCrossing.toC > (waterStableRange.maxC ?? 0)
  && waterHeatCrossing.errors.some((error) => error.includes('Heat 反推不支持跨相变')), JSON.stringify(waterHeatCrossing));
const inverseBoiledSaltWater = solveTemperatureChangeFromHeat({
  materialId: 'SaltWater',
  // 1800 kg/cycle = 3000 g/s, matching the refinery example in the UI.
  flowGs: 3000,
  knownSide: 'input',
  knownC: 95,
  heatReleasedKDTUPerS: -176.7 / 0.6,
});
check('phase-aware inverse solver switches overheated salt water to Steam and Salt',
  inverseBoiledSaltWater.plan?.phaseChanged === true
  && near(inverseBoiledSaltWater.plan.outputs.find((output) => output.materialId === 'Steam')?.flowGs ?? 0, 2790)
  && near(inverseBoiledSaltWater.plan.outputs.find((output) => output.materialId === 'Salt')?.flowGs ?? 0, 210),
  JSON.stringify(inverseBoiledSaltWater));
check('phase-aware inverse solver consumes exactly the supplied heat across the phase path',
  near(inverseBoiledSaltWater.plan?.heatConsumedKDTUPerS ?? 0, 176.7 / 0.6, 0.0001),
  `heat=${inverseBoiledSaltWater.plan?.heatConsumedKDTUPerS} to=${inverseBoiledSaltWater.solvedC}`);

// Yuque article comparison: 蒸汽机+液冷热量计算（大叔追云彩）
// https://www.yuque.com/u25332524/ftq4u7/qgn49c
const yuqueTurbine135 = steamTurbineStats({ steamTempC: 135, openInlets: 5 });
check('Yuque: self-cooled 135C turbine deletes 296.89 kDTU/s net', near(yuqueTurbine135.netHeatDeletedKDTUPerS, 296.888), `got ${yuqueTurbine135.netHeatDeletedKDTUPerS}`);
check('Yuque: polluted water aquatuner moves 585 kDTU/s', near(aquatunerCoolantStats('DirtyWater').heatMovedKDTUPerS, 585.06), `got ${aquatunerCoolantStats('DirtyWater').heatMovedKDTUPerS}`);
check('Yuque: one polluted-water aquatuner cools about 6.3 full 200C turbines', near(aquatunerCoolantStats('DirtyWater').heatMovedKDTUPerS / turbine200.turbineHeatKDTUPerS, 6.376, 0.001));

const steelRefineryHeatKDTU = heatReleasedByTemperatureChangeKDTUPerS({ materialId: 'Steel', flowGs: 100_000, fromC: 2426.9, toC: 40 });
const steelCoolantHeatKDTU = Math.round(steelRefineryHeatKDTU / 1000) * 1000 * 0.8;
const steelHeatRateKDTUPerS = steelCoolantHeatKDTU / 40;
check('Yuque: steel refining heat rounds to 117000 kDTU', near(Math.round(steelRefineryHeatKDTU / 1000) * 1000, 117_000), `got ${steelRefineryHeatKDTU}`);
check('Yuque: 40s steel loop needs about 3 full 200C turbines', near(steelHeatRateKDTUPerS / turbine200.netHeatDeletedKDTUPerS, 2.98, 0.01), `got ${steelHeatRateKDTUPerS / turbine200.netHeatDeletedKDTUPerS}`);
check('decompiled metal refinery: steel coolant receives about 93565 kDTU per batch', near(metalRefineryCoolantHeatKDTU({ productMaterialId: 'Steel', productAmountKg: 100 }), 93_564.5, 0.2), `got ${metalRefineryCoolantHeatKDTU({ productMaterialId: 'Steel', productAmountKg: 100 })}`);
check('decompiled metal refinery: steel coolant heat rate is about 2339 kDTU/s over 40s', near(metalRefineryCoolantHeatKDTUPerS({ productMaterialId: 'Steel', productAmountKg: 100 }), 2339.1, 0.2), `got ${metalRefineryCoolantHeatKDTUPerS({ productMaterialId: 'Steel', productAmountKg: 100 })}`);
const steelRefineryProcessHeat = processById.get('cr:MetalRefinery_I_Iron_RefinedCarbon_Lime_O_Steel')?.outputs.find((p) => p.materialId === 'Heat')?.rate ?? 0;
check('process data: steel metal refinery process outputs coolant Heat only', near(steelRefineryProcessHeat, 2339.1, 0.2), `got ${steelRefineryProcessHeat}`);
const galenaRefineryProcessHeat = processById.get('cr:MetalRefinery_I_Galena_O_Lead_Sulfur')?.outputs.find((p) => p.materialId === 'Heat')?.rate ?? 0;
check('process data: galena refinery heat uses first result Lead mass only', near(galenaRefineryProcessHeat, 64.03, 0.02), `got ${galenaRefineryProcessHeat}`);

const yuqueGoldVolcanoBurstHeatKDTU = heatReleasedByTemperatureChangeKDTUPerS({ materialId: 'Gold', flowGs: 13_900, fromC: 2626.9, toC: 125 }) * 25;
const goldVolcanoBurstHeatKDTU = heatReleasedByTemperatureChangeKDTUPerS({ materialId: 'MoltenGold', flowGs: 13_900, fromC: 2626.9, toC: 125 }) * 25;
const goldVolcanoAverageHeatKDTUPerS = goldVolcanoBurstHeatKDTU / (804 - 25);
check('Yuque: sample gold volcano burst heat is 112153.92 kDTU when using Gold SHC', near(yuqueGoldVolcanoBurstHeatKDTU, 112_153.92), `got ${yuqueGoldVolcanoBurstHeatKDTU}`);
check('game data: sample gold volcano uses MoltenGold SHC and is 112240.86 kDTU', near(goldVolcanoBurstHeatKDTU, 112_240.86), `got ${goldVolcanoBurstHeatKDTU}`);
check('Yuque: sample gold volcano needs about 0.485 self-cooled turbines', near(goldVolcanoAverageHeatKDTUPerS / yuqueTurbine135.netHeatDeletedKDTUPerS, 0.485, 0.001));

const aluminumVolcanoAverageHeatKDTUPerS = heatReleasedByTemperatureChangeKDTUPerS({ materialId: 'MoltenAluminum', flowGs: 10_600, fromC: 1726.9, toC: 125 }) * 48 / (803 - 48);
check('Yuque: sample aluminum volcano average heat is 982.38 kDTU/s', near(aluminumVolcanoAverageHeatKDTUPerS, 982.38), `got ${aluminumVolcanoAverageHeatKDTUPerS}`);
check('Yuque: sample aluminum volcano needs about 3.3 self-cooled turbines', near(aluminumVolcanoAverageHeatKDTUPerS / yuqueTurbine135.netHeatDeletedKDTUPerS, 3.31, 0.01));

const common = commonCoolantComboStats({ steamTempC: 200, openInlets: 5 });
check('common coolant table includes super coolant and water', common.some((r) => r.coolant.coolantId === 'SuperCoolant') && common.some((r) => r.coolant.coolantId === 'Water'));
check('liquid CO2 is net negative for this cooling loop', (common.find((r) => r.coolant.coolantId === 'LiquidCarbonDioxide')?.netPowerW ?? 0) < 0);

console.log(fails === 0 ? '\nheat model all passed' : `\n${fails} heat model checks failed`);
process.exit(fails === 0 ? 0 : 1);
