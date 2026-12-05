// Compose two small rockets from the game's original module UI sprites.
// Run after extract-rocket-icons.py to rebuild the category artwork.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = new URL('../', import.meta.url);
const sprite = (id, x, y, width, height) => {
  const image = readFileSync(new URL(`public/oni-icons/${id}.png`, root)).toString('base64');
  return `<image href="data:image/png;base64,${image}" x="${x}" y="${y}" width="${width}" height="${height}"/>`;
};

// A smaller CO2 rocket sits behind a larger small-petroleum rocket. Their
// silhouettes, red nosecones and offset poses follow the other category collages.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <g transform="translate(146 250) rotate(-14)">
    ${sprite('CO2Engine', -83, -26, 166, 123)}
    ${sprite('HabitatModuleSmall', -78, -145, 156, 129)}
  </g>
  <g transform="translate(332 238) rotate(11)">
    ${sprite('KeroseneEngineClusterSmall', -80, 77, 160, 152)}
    ${sprite('SmallOxidizerTank', -90, -50, 180, 146)}
    ${sprite('HabitatModuleSmall', -83, -178, 166, 137)}
  </g>
</svg>`;

const output = fileURLToPath(new URL('public/oni-icons/ui/cat/rocket.png', root));
await sharp(Buffer.from(svg)).trim().png().toFile(output);
console.log('Built public/oni-icons/ui/cat/rocket.png from four original game sprites.');
