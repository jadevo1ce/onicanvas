import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { U60_RECREATION } from '../../data/u60Recreation';
import { REGISTRY, driverKindOf } from './driverRegistry';
import { processById } from '../../data/processes';
import { initializeI18n, i18n } from '../../i18n';

await initializeI18n();
const registrySource = readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8');
assert.match(registrySource, /editor: <MinionFacilityUseControl services=\{services\} model="standard" kind=\{kind\}/);
const controls = REGISTRY.duplicantFacility;
for (const locale of ['en', 'zh-CN'] as const) {
  await i18n.changeLanguage(locale);
  for (const spec of Object.values(U60_RECREATION)) {
    const proc = processById.get(spec.processId)!;
    assert.equal(driverKindOf(proc), 'duplicantFacility');
    const cfg = controls.normalize!({ spaceRacerTurbo: true, lit: true }, proc);
    assert.deepEqual(cfg, {
      serviceScaleVersion: 2,
      ...(spec.acceptsLight ? { lit: true } : {}),
      ...(spec === U60_RECREATION.spaceRacer ? { spaceRacerTurbo: true } : {}),
    });
    assert.equal(proc.iconSrc, `/oni-icons/u60-native-local-v1/${spec.entityId}.png`);
    assert.equal(existsSync(new URL(`../../../public${proc.iconSrc}`, import.meta.url)), true);
  }
}
console.log('U60 recreation joins the existing facility detail and standard-Duplicant editor with valid versioned icon paths.');
