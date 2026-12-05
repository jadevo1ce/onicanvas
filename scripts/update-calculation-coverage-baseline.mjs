import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const checkFile = path.join(root, 'src/calculation/providers/catalogCoverage.check.ts');
const baselineFile = path.join(root, 'src/calculation/providers/catalogCoverageBaseline.json');
const marker = '__CALCULATION_COVERAGE_BASELINE__';

function formatSnapshot(snapshot) {
  const providerRows = snapshot.providers.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
  const manifestRows = snapshot.providerManifests.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
  return [
    '{',
    `  "schemaVersion": ${snapshot.schemaVersion},`,
    `  "fingerprint": ${JSON.stringify(snapshot.fingerprint)},`,
    '  "providers": [',
    providerRows,
    '  ],',
    '  "providerManifests": [',
    manifestRows,
    '  ]',
    '}',
    '',
  ].join('\n');
}

const result = spawnSync(process.execPath, ['--import', 'tsx', checkFile], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, CALCULATION_COVERAGE_PRINT_BASELINE: '1' },
  maxBuffer: 128 * 1024 * 1024,
});

if (result.error) throw result.error;
if (result.stderr) process.stderr.write(result.stderr);
const markerLine = result.stdout
  .split(/\r?\n/u)
  .find((line) => line.startsWith(marker));
const ordinaryOutput = result.stdout
  .split(/\r?\n/u)
  .filter((line) => !line.startsWith(marker))
  .join('\n');
if (ordinaryOutput.trim()) process.stdout.write(`${ordinaryOutput.trimEnd()}\n`);
if (result.status !== 0) {
  throw new Error(`Coverage catalog validation failed with exit code ${result.status ?? 'unknown'}`);
}
if (!markerLine) throw new Error('Coverage catalog check did not emit a baseline snapshot');

const snapshot = JSON.parse(markerLine.slice(marker.length));
writeFileSync(baselineFile, formatSnapshot(snapshot), 'utf8');
console.log(`Updated ${path.relative(root, baselineFile)} (${snapshot.fingerprint})`);
