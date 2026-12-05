import { readFileSync } from 'node:fs';
import { consumerCards, critterFoodTable, critters, flowDisplayValue, iconUrl, producerCards } from './database';
import { isAquatic } from './critterModel';
import { eggMassKg } from './itemUnitModel';
import { liveByEntity } from './liveCritter';
import { processById } from './processes';
import { officialGameName } from '../i18n/game';
import { HIGH_ENERGY_PARTICLE_ID, DIAMOND_PRESS_PROCESS_ID } from './radboltModel';

// Keep these assertions compatible with the project’s browser TypeScript config.
const assert: {
  ok(value: unknown): asserts value;
  equal(actual: unknown, expected: unknown): void;
  deepEqual(actual: unknown, expected: unknown): void;
} = {
  ok(value) {
    if (!value) throw new Error('Expected a truthy result');
  },
  equal(actual, expected) {
    if (actual !== expected) throw new Error(`Expected ${expected}; received ${actual}`);
  },
  deepEqual(actual, expected) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) throw new Error(`Expected ${b}; received ${a}`);
  },
};

const merpip = critters.find((critter) => critter.id === 'SquirrelAquatic');
assert.ok(merpip);
const merpipRanch = processById.get('c:SquirrelAquatic:Caviar');
assert.ok(merpipRanch);
assert.equal(merpipRanch.entityId, merpip.id);
const merpipIconPath = iconUrl(merpipRanch.entityId);
assert.equal(merpipIconPath, '/oni-icons/u60-native-local-v1/SquirrelAquatic.png');
assert.equal(iconUrl('LiveSquirrelAquatic'), merpipIconPath);
assert.equal(iconUrl('LiveSquirrelAquaticBaby'), '/oni-icons/u60-native-local-v1/SquirrelAquaticBaby.png');
assert.equal(iconUrl('SquirrelAquaticEgg'), '/oni-icons/u60-native-local-v1/SquirrelAquaticEgg.png');
const merpipIcons = [merpipIconPath, iconUrl('LiveSquirrelAquaticBaby'), iconUrl('SquirrelAquaticEgg')]
  .map((url) => readFileSync(new URL(`../../public${url}`, import.meta.url)));
const originalDimensions = [[118, 119], [128, 113], [100, 118]];
for (const [index, icon] of merpipIcons.entries()) {
  assert.deepEqual(Array.from(icon.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([icon.readUInt32BE(16), icon.readUInt32BE(20)], originalDimensions[index]);
}
assert.ok(!merpipIcons[0].equals(merpipIcons[1]) && !merpipIcons[0].equals(merpipIcons[2])
  && !merpipIcons[1].equals(merpipIcons[2]));
assert.deepEqual(merpip.requiredDlcIds, ['DLC5_ID']);
assert.ok(isAquatic(merpip.id));
assert.deepEqual(merpip.eggChances, [{ egg: 'SquirrelAquaticEgg', weight: 1 }]);
assert.equal(eggMassKg(merpip.eggId), 2);
assert.equal(merpip.eggShellRatio, 0.5);
assert.equal(liveByEntity('SquirrelAquaticBaby')?.dropId, 'FishMeat');
assert.deepEqual(critterFoodTable(merpip).map(({ food, eatKg, product, produceKg }) => [food, eatKg, product, produceKg]), [
  ['SnailShell', 20, 'Coquina', 20],
  ['SnailIronShell', 20, 'Coquina', 20],
  ['CrabShell', 12, 'Coquina', 20],
  ['CrabWoodShell', 20, 'Coquina', 20],
  ['Caviar', 1, 'Coquina', 20],
]);
assert.equal(officialGameName('SquirrelAquatic', { locale: 'zh-CN' }), '树鼠鱼');
assert.equal(officialGameName('SquirrelAquaticBaby', { locale: 'en' }), 'Mipsqueak');
assert.equal(officialGameName('SquirrelAquaticEgg', { locale: 'en' }), 'Merpip Egg');
const cracker = processById.get('cr:EggCracker_I_SquirrelAquaticEgg_O_EggShell_RawEgg');
assert.ok(cracker);
assert.equal(cracker.inputs[0].rate, 400);
assert.deepEqual(cracker.outputs.map((port) => port.rate), [200, 200]);

const press = processById.get('cr:DiamondPress_I_Coquina_O_Pearl');
assert.ok(press);
assert.equal(press.batchSeconds, 80);
assert.equal(press.calculation?.providerId, 'manual-work');
assert.equal(press.powerConsumed, 240);
assert.deepEqual(press.inputs.map((port) => port.materialId), ['Coquina', HIGH_ENERGY_PARTICLE_ID]);
assert.equal(press.inputs[0].rate, 500);
assert.equal(flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, press.inputs[1].rate), 1500);
assert.deepEqual(press.outputs, [{ materialId: 'Pearl', rate: 250 }]);
assert.ok(producerCards('Pearl').some((card) => card.id === 'DiamondPress'
  && card.inputs.some((input) => input.id === HIGH_ENERGY_PARTICLE_ID && input.text === '200个')));
assert.ok(consumerCards(HIGH_ENERGY_PARTICLE_ID).some((card) => card.outputs.some((output) => output.id === 'Pearl')));
const diamond = processById.get(DIAMOND_PRESS_PROCESS_ID);
assert.ok(diamond);
assert.equal(flowDisplayValue(HIGH_ENERGY_PARTICLE_ID, diamond.inputs[1].rate), 7500);
console.log('U60 Merpip and Pearl static data pass.');
