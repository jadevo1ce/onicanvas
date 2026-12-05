// Fetch the compostable seed icons that are not present in the extracted game assets.

import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'oni-icons');
mkdirSync(OUT, { recursive: true });

const seeds = {
  ToePlantSeed: 'Tranquil Toe Seed',
  EvilFlowerSeed: 'Sporechid Seed',
  ColdBreatherSeed: 'Wort Seed',
  BulbloomSeed: 'Bulbloom Seed',
  KelpPlantSeed: 'Seakomb Seed',
  LeafyPlantSeed: 'Mirth Leaf Seed',
  GardenDecorPlantSeed: 'Rosebush Seed',
  CylindricaSeed: 'Bliss Burst Seed',
  WineCupsSeed: 'Mallow Seed',
  WaterCupsSeed: 'Husha Cups Seed',
  DinofernSeed: 'Megafrond Spore',
  VineMotherSeed: 'Ovagro Node Seed',
  FilamentPlantSeed: 'Petta Pouf Seed',
  ForestTreeSeed: 'Arbor Acorn',
  CactusPlantSeed: 'Joya Seed',
  IceFlowerSeed: 'Idylla Seed',
  BulbPlantSeed: 'Buddy Bud Seed',
  CritterTrapPlantSeed: 'Saturn Critter Trap Seed',
  FilterPlantSeed: 'Hydrocactus Seed',
  PrickleGrassSeed: 'Briar Seed',
};

const sourceOverrides = {
  FilterPlantSeed: 'https://oxygennotincluded.wiki.gg/zh/images/%E4%BB%99%E6%B0%B4%E6%8E%8C%E7%A7%8D%E5%AD%90.png',
};

const failures = [];
for (const [id, name] of Object.entries(seeds)) {
  const url = sourceOverrides[id]
    ?? `https://oxygennotincluded.wiki.gg/wiki/Special:FilePath/${encodeURIComponent(name)}.png`;
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'ONI-Canvas/0.1 (game data icon sync)' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const source = Buffer.from(await response.arrayBuffer());
    if (source.length < 500 || source.toString('ascii', 1, 4) !== 'PNG') {
      throw new Error(`invalid PNG (${source.length} bytes)`);
    }

    await sharp(source)
      .resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: true })
      .png()
      .toFile(join(OUT, `${id}.png`));
    console.log(`OK  ${id} <- ${name}`);
  } catch (error) {
    failures.push(`${id} (${name}): ${error.message}`);
    console.error(`ERR ${failures.at(-1)}`);
  }
}

if (failures.length) {
  console.error(`\n${failures.length} icon(s) failed.`);
  process.exit(1);
}

console.log(`\nFetched ${Object.keys(seeds).length} compost seed icons.`);
