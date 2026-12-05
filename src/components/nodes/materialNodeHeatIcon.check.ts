// Heat 物质图标透明背景回归：
// pnpm exec tsx src/components/nodes/materialNodeHeatIcon.check.ts
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const materialNode = readFileSync(new URL('./MaterialNode.tsx', import.meta.url), 'utf8');
const iconPath = fileURLToPath(new URL('../../../public/oni-icons/ui/temperature/heat_source_red.png', import.meta.url));
const { data, info } = await sharp(iconPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

let transparentPixels = 0;
let visibleRedPixels = 0;
let opaqueWhitePixels = 0;
for (let index = 0; index < data.length; index += 4) {
  const [red, green, blue, alpha] = data.subarray(index, index + 4);
  if (alpha === 0) transparentPixels += 1;
  if (alpha > 240 && red > 240 && green < 100 && blue < 100) visibleRedPixels += 1;
  if (alpha > 240 && red > 245 && green > 245 && blue > 245) opaqueWhitePixels += 1;
}

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('Heat 物质节点使用透明背景图标',
  materialNode.includes("const HEAT_ICON = '/oni-icons/ui/temperature/heat_source_red.png'"));
check('透明图标保持原始 256×256 RGBA 规格',
  info.width === 256 && info.height === 256 && info.channels === 4);
check('白色底面与火焰镂空均已转为透明通道',
  transparentPixels > 36_000 && opaqueWhitePixels === 0);
check('红色边框与火焰主体仍完整保留', visibleRedPixels > 25_000);

if (failures > 0) process.exit(1);
console.log('\nHeat 图标透明背景检查全部通过 ✅');
