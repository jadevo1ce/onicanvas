const assert = {
  ok(value: unknown, message = 'Assertion failed') { if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message = 'Unexpected value') {
    if (actual !== expected) throw new Error(`${message}: ${String(actual)} != ${String(expected)}`);
  },
  deepEqual(actual: unknown, expected: unknown, message = 'Unexpected structure') {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message);
  },
};
import { initializeI18n, setLocalePreference } from '../i18n';
import * as canonical from '../data/database';
import { flowSourceRational } from '../data/flowSource';
import { processPortCoefficientLabel } from '../calculation/integration/edgeDisplayPolicy';
import { materialQuantityInput } from '../utils/materialQuantityInput';
import { normalizeUnitPreferences, setUnitPreferences } from './preferences';
import { detailRate, flowDisplayValue, flowLabel, flowToGs, flowUnitLabel, flowSourceDisplayValue, flowSourceInputValue } from './flowPresentation';
import { presentQuantityText, unitPresentation } from './presentation';
import { temperatureFromC, temperatureToC, temperatureDeltaFromC, presentTemperatureText, temperatureInputCommit, temperatureInputValue } from './temperature';

await initializeI18n();
await setLocalePreference('zh-CN');
assert.deepEqual(normalizeUnitPreferences({ time: 'garbage', heat: 'W' }), { time: 'cycle', heat: 'MDTU', temperature: 'C' });
assert.deepEqual(normalizeUnitPreferences({ time: 's', heat: 'kDTU', extra: true }), { time: 's', heat: 'kDTU', temperature: 'C' });

const coefficients = ['Water', 'Heat', 'Power', 'Food', 'HatchEgg', 'BasicPlantFood', 'ResearchDatabank'];
const canonicalLabels = coefficients.map(id => processPortCoefficientLabel(id, 1234.56789, { unitLabel: '台' }));
for (const time of ['cycle', 's'] as const) {
  for (const heat of ['MDTU', 'kDTU'] as const) {
    setUnitPreferences({ time, heat });
    assert.deepEqual(coefficients.map(id => processPortCoefficientLabel(id, 1234.56789, { unitLabel: '台' })), canonicalLabels,
      'Display preferences must never change calculation coefficients or evidence units');
    assert.equal(flowUnitLabel('Heat'), `${heat}/${time === 's' ? 's' : '周期'}`);
    for (const id of coefficients) {
      const pin = materialQuantityInput('1.25', id, 'in');
      if (!pin) throw new Error('Missing fixed input');
      assert.ok(Math.abs(flowToGs(id, 1.25) - -pin.value) < 1e-8);
      assert.ok(Math.abs(flowSourceDisplayValue(id, pin.value, pin.source)! - 1.25) < 1e-10);
      assert.ok(flowSourceRational(id, pin.value, pin.source), 'Persisted source must still replay in the canonical unit');
      const serialized = JSON.parse(JSON.stringify(pin));
      setUnitPreferences({ time: time === 's' ? 'cycle' : 's', heat });
      assert.ok(flowSourceRational(id, serialized.value, serialized.source), 'Switching preferences must not invalidate saved pins');
      setUnitPreferences({ time, heat });
    }
    const label = presentQuantityText('600 MDTU/周期·台', { time, heat, temperature: 'C' }, 'zh-CN');
    assert.equal(presentQuantityText(label, { time, heat, temperature: 'C' }, 'zh-CN'), label, 'Projection must be idempotent');
  }
}

setUnitPreferences({ time: 's', heat: 'kDTU', temperature: 'C' });
assert.equal(flowDisplayValue('Water', 1000), 1);
assert.equal(flowDisplayValue('Heat', 1000), 1000);
assert.equal(flowDisplayValue('Power', 1000), 1000);
assert.ok(flowDisplayValue('HatchEgg', 0.000001) > 0, 'Low-frequency outputs must not be rounded to zero');
assert.equal(presentQuantityText('600 MDTU/周期·台'), '1000 kDTU/s·台');
assert.equal(presentQuantityText('60 kg/周期'), '0.1 kg/s');
assert.equal(presentQuantityText('1,200 kJ/cycle'), '2000 W');
assert.equal(presentQuantityText('1.2 MJ/周期'), '2000 W');
assert.equal(presentQuantityText('0.5 MDTU'), '500 kDTU');
assert.equal(presentQuantityText('3.47 kDTU/(kg·°C)'), '3.47 kDTU/(kg·°C)');
assert.equal(presentQuantityText('12 kcal/kg'), '12 kcal/kg');
assert.equal(presentQuantityText('25 °C，10 周期，600 秒，1000 kg，40 kJ'), '25 °C，10 周期，600 秒，1000 kg，40 kJ');
assert.equal(unitPresentation('kg/人次').factor, 1, 'Per-visit coefficients are amounts, not time rates');
assert.equal(canonical.flowDisplayValue('Heat', 1000), 600);
setUnitPreferences({ time: 'cycle', heat: 'MDTU', temperature: 'C' });
assert.equal(flowDisplayValue('Water', 1000), canonical.flowDisplayValue('Water', 1000));
assert.equal(flowLabel('Oxygen',0.00148),'0.000888 kg/周期');
assert.equal(flowLabel('Oxygen',-0.00148,'·台'),'-0.000888 kg/周期·台');
assert.equal(flowLabel('Water',0),'0 kg/周期');
assert.equal(flowLabel('Water',0.125),canonical.flowLabel('Water',0.125));
assert.equal(flowLabel('Water',1e307),'6e+306 kg/周期');
assert.equal(detailRate('Water',Number.MIN_VALUE),Number.MIN_VALUE);
for (const dir of ['in', 'out'] as const) {
  const raw = '40.00000000000001';
  const pin = materialQuantityInput(raw, 'Sulfur', dir);
  if (!pin?.source) throw new Error('Missing sulfur source');
  assert.equal(String(flowSourceInputValue('Sulfur', pin.value, pin.source)), raw);
  const { rawDisplayValue, rawTime, rawHeat, ...legacy } = pin.source;
  assert.equal(flowSourceDisplayValue('Sulfur', pin.value, legacy), 40);
  assert.equal(flowSourceInputValue('Sulfur', pin.value, legacy), Number(raw));
  assert.equal(flowSourceInputValue('Sulfur', pin.value, { ...legacy, displayValue: 30 }), undefined);
}
assert.ok(!flowLabel('Water',1e307,'台').includes('Infinity'));
console.log('Unit preferences: four combinations, canonical evidence, edit/save round trips, precision, amounts and constants passed.');

for (const temperature of ['C', 'F', 'K'] as const) {
  setUnitPreferences({ temperature });
  for (const degreesC of [-273.15, -40, 0, 20, 100, 10000]) {
    const displayed = temperatureFromC(degreesC);
    assert.ok(Math.abs(temperatureToC(displayed) - degreesC) < 1e-9, 'Temperature input must round trip in Celsius');
  }
  assert.deepEqual(coefficients.map(id => processPortCoefficientLabel(id, 1234.56789, { unitLabel: '台' })), canonicalLabels,
    'Temperature preference must not change heat calculations');
  assert.equal(presentQuantityText('3.47 kDTU/(kg·°C)'), '3.47 kDTU/(kg·°C)', 'Reference constants keep their native units');
  assert.equal(presentTemperatureText('10°C/s'), '10°C/s', 'A temperature-change rate must never receive an absolute offset');
}
assert.equal(temperatureFromC(0, 'F'), 32);
assert.equal(temperatureFromC(0, 'K'), 273.15);
assert.equal(temperatureDeltaFromC(14, 'K'), 14);
assert.equal(temperatureDeltaFromC(14, 'F'), 25.2);
assert.equal(presentTemperatureText('20°C → 80°C', 'F'), '68°F → 176°F');
assert.equal(presentTemperatureText('20 ~ 80°C', 'F'), '68°F ~ 176°F');
assert.equal(presentTemperatureText('0 ~ 100°C', 'K'), '273.15K ~ 373.15K');
assert.equal(presentTemperatureText('降温 14°C', 'F', true), '降温 25.2°F');
assert.equal(presentTemperatureText('温差 14°C', 'K', true), '温差 14K');
setUnitPreferences({ temperature: 'C' });
console.log('Temperature units: absolute zero, Fahrenheit/Kelvin, ranges, temperature differences and canonical invariance passed.');

for (const temperature of ['F', 'K'] as const) {
  const original = 20.1234567891234;
  assert.equal(Number(temperatureInputCommit(String(temperatureInputValue(original, temperature)), original, temperature)), original,
    'Focus/blur must preserve the exact model value across temperature unit switches');
}
assert.equal(Number(temperatureInputCommit('77', 20, 'F')), 25);
assert.equal(Number(temperatureInputCommit('298.15', 20, 'K')), 25);
