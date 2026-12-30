import { materialQuantityPresentation } from './materialQuantityPresentation';
import { materialQuantityInput, materialStreamInput } from './materialQuantityInput';

const assert = { equal(actual: unknown, expected: unknown) {
  if (!Object.is(actual, expected)) throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
} };

const defaults = { explicitPolicy: false, pending: false, blocked: false };
const demand = { mode: 'pin' as const, value: 10 };
const supply = { mode: 'pin' as const, value: -100 };
for (const raw of ['0', '-0', '', '   ', '-1', 'NaN', 'Infinity', '1x']) {
  assert.equal(materialQuantityInput(raw, 'Water', 'in'), undefined);
  assert.equal(materialQuantityInput(raw, 'Water', 'out'), undefined);
}
assert.equal(materialQuantityInput('100', 'Water', 'in')!.value < 0, true);
assert.equal(materialQuantityInput('100', 'Water', 'out')!.value > 0, true);
for (const raw of ['0', '-0', ' +0.0 ', '0e-900', '0'.repeat(1240)]) {
  assert.equal(materialStreamInput(raw, 'Water')?.value, 0);
}
for (const raw of ['', ' ', '1e-900', '-1e-900', '0x0', '0'.repeat(1241), '0e-1201', '-1']) {
  assert.equal(materialStreamInput(raw, 'Water'), undefined);
}
assert.equal(materialStreamInput('100', 'Water')!.value, materialQuantityInput('100', 'Water', 'in')!.value);

// The sign added by a fixed input occupies one stored character. Extra
// zeroes are significant for the input limit even when Number() loses them.
const signedLimit = '1.' + '0'.repeat(1237);
assert.equal(materialQuantityInput(signedLimit, 'Water', 'in')!.value < 0, true);
assert.equal(materialQuantityInput(signedLimit + '0', 'Water', 'in'), undefined);
assert.equal(materialQuantityInput(signedLimit + '0', 'Water', 'out')!.value > 0, true);
assert.equal(materialQuantityInput(signedLimit + '00', 'Water', 'out'), undefined);
assert.equal(materialQuantityInput('30.' + '1'.repeat(1238), 'Sulfur', 'in'), undefined);
assert.equal(materialQuantityInput('0x10', 'Water', 'out'), undefined);

const extra = materialQuantityPresentation({ ...defaults, port: demand, entry: { net: 5 } });
assert.equal(extra.demand, 10);
assert.equal(extra.actualOutput, 15);
assert.equal(extra.surplus, 5);

const partiallyUsed = materialQuantityPresentation({ ...defaults, port: supply, entry: { net: 40 } });
assert.equal(partiallyUsed.inputLimit, 100);
assert.equal(partiallyUsed.actualInput, 60);
assert.equal(partiallyUsed.unusedSupply, 40);
assert.equal(partiallyUsed.surplus, 0);

const mixedPool = materialQuantityPresentation({ ...defaults, port: supply, entry: { net: 120 } });
assert.equal(mixedPool.actualInput, 0);
assert.equal(mixedPool.actualOutput, 20);
assert.equal(mixedPool.surplus, 20);

for (const status of [{ pending: true }, { blocked: true }, { explicitPolicy: true }]) {
  const pending = materialQuantityPresentation({ ...defaults, ...status, port: demand, entry: { net: 900 } });
  assert.equal(pending.demand, 10);
  assert.equal(pending.ready, false);
  assert.equal(pending.actualOutput, undefined);
  assert.equal(pending.surplus, undefined);
}

const policy = materialQuantityPresentation({
  ...defaults, explicitPolicy: true, port: demand,
  entry: { net: 900, externalInput: 0, externalOutput: 12, surplus: 2 },
});
assert.equal(policy.actualOutput, 12);
assert.equal(policy.surplus, 2);
assert.equal(policy.demand, 10);
console.log('Material quantities keep requested values, available limits and current results separate.');
