/** Original ONI Canvas pictograms. The generator requires only SVG geometry and sharp. */
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ink = '#282742';
const paper = '#f6eddb';
const aqua = '#a8e5dc';
const coral = '#f6ad9e';
const violet = '#c5b7ef';
const gold = '#f7d291';

const glyphs = {
  ResearchArchives: `<path fill="${violet}" d="M12 19h40v34H12z"/>
    <path fill="${paper}" d="M20 13h24v22H20z"/><path fill="none" d="M25 20h14m-14 7h10M12 39h40m-26 7h12"/>`,
  WorkshopTools: `<path fill="${gold}" d="M15 28h34l5 10v13H10V38z"/>
    <path fill="${paper}" d="M24 28v-9h16v9"/><path fill="none" d="M10 38h44m-25 0v5h6v-5"/>`,
  KitchenTools: `<path fill="${coral}" d="M10 34h44l-7 13H17z"/><path fill="none" d="M22 51h20M18 20l11 14m18-18L36 34"/>
    <path fill="${paper}" d="M16 12c5 0 9 5 8 9-2 3-6 3-9 1-4-3-4-10 1-10z"/>`,
  ForgeTools: `<path fill="${violet}" d="M11 30h42l-9 9H34v7l9 6H17l9-6v-7h-7z"/>
    <path fill="none" d="m38 12 8 8m-8 0 8-8"/><path fill="${coral}" d="M13 18h10v7H13z"/>`,
  SandboxBuilding: `<path fill="${gold}" d="M9 37h46v12H9zM13 37c8-12 19-17 30 0"/>
    <path fill="none" d="m43 31 8-18"/><path fill="${coral}" d="m50 13-5-1 3-6 8 4-3 6z"/>`,
  Trampoline: `<path fill="${violet}" d="M9 35h46v8H9z"/><path fill="none" d="m16 43-3 9m35-9 3 9m-29-25 10-10 10 10m-20-10 10-10 10 10"/>`,
  SquirrelAquatic: `<path fill="${aqua}" d="M11 31c9-13 26-14 37-3l8-6v19l-8-6C37 46 20 44 11 31z"/>
    <circle fill="${ink}" stroke="none" cx="24" cy="30" r="2.5"/><path fill="none" d="M11 51q7-5 14 0t14 0t14 0"/>`,
  SquirrelAquaticBaby: `<path fill="${aqua}" d="M17 31c4-10 18-13 26-5l7-4v14l-7-4c-7 7-20 8-26-1z"/>
    <circle fill="${ink}" stroke="none" cx="27" cy="29" r="2.5"/><circle fill="${paper}" cx="49" cy="12" r="4"/>
    <path fill="none" d="M11 48q7-5 14 0t14 0t14 0"/>`,
  SquirrelAquaticEgg: `<path fill="${aqua}" d="M32 11c9 0 16 15 16 26a16 16 0 1 1-32 0c0-11 7-26 16-26z"/>
    <path fill="none" d="M17 36q7-4 15 0t15 0m-22-9a14 14 0 0 1 4-8"/>`,
};

await Promise.all(Object.entries(glyphs).map(([basename, geometry]) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="96" height="96">
    <g stroke-linecap="round" stroke-linejoin="round">
      <g stroke="${paper}" stroke-width="5.5">${geometry}</g>
      <g stroke="${ink}" stroke-width="3">${geometry}</g>
    </g>
  </svg>`;
  const destination = fileURLToPath(new URL(`../public/oni-icons/u60-canvas-v1/${basename}.png`, import.meta.url));
  return sharp(Buffer.from(svg)).png().toFile(destination);
}));
