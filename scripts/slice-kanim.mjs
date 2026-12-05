// 第一方 kanim 切图器：解析 ONI 的 _build.bytes（Klei BILD 格式），
// 按 symbol/frame 的 UV 矩形从图集 png 切出 sprite。算法照搬 kanimal-SE 源码。
//
// 用法: node scripts/slice-kanim.mjs <buildName> [assetsDir] [outDir]
//   默认 assetsDir=/tmp/oni-ripped/Assets, outDir=/tmp/icons/<buildName>

import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

// ---- 解析 BILD ----
export function parseBuild(buf) {
  let o = 0;
  const i32 = () => { const v = buf.readInt32LE(o); o += 4; return v; };
  const f32 = () => { const v = buf.readFloatLE(o); o += 4; return v; };
  const pstr = () => {
    const n = i32();
    if (n <= 0) return '';
    const s = buf.toString('ascii', o, o + n);
    o += n;
    return s;
  };

  const magic = buf.toString('ascii', o, o + 4); o += 4;
  if (magic !== 'BILD') throw new Error(`bad magic: ${magic}`);
  const version = i32();
  const symbolCount = i32();
  const frameCount = i32();
  const name = pstr();

  const symbols = [];
  for (let s = 0; s < symbolCount; s++) {
    const hash = i32();
    const path = version > 9 ? i32() : 0;
    const color = i32();
    const flags = i32();
    const fc = i32();
    const frames = [];
    for (let j = 0; j < fc; j++) {
      const sourceFrameNum = i32();
      const duration = i32();
      const buildImageIndex = i32();
      f32(); f32(); f32(); f32(); // pivotX,Y,W,H (不需要)
      const x1 = f32(), y1 = f32(), x2 = f32(), y2 = f32();
      frames.push({ sourceFrameNum, buildImageIndex, x1, y1, x2, y2 });
    }
    symbols.push({ hash, path, color, flags, frames });
  }

  const numHashes = i32();
  const hashes = {};
  for (let h = 0; h < numHashes; h++) {
    const hh = i32();
    hashes[hh] = pstr();
  }
  for (const sym of symbols) sym.name = hashes[sym.hash] ?? String(sym.hash);

  return { version, name, symbolCount, frameCount, symbols };
}

// (symbol, frame) → 图集像素矩形（与 kanimal Reader.BuildBuildTable/ExportTextures 一致）
function frameRect(frame, W, H) {
  let left = Math.round(frame.x1 * W);
  let top = Math.round(frame.y1 * H);
  let width = Math.round((frame.x2 - frame.x1) * W);
  let height = Math.round((frame.y2 - frame.y1) * H);
  // 裁剪到图集边界，防止四舍五入越界
  left = Math.max(0, Math.min(left, W - 1));
  top = Math.max(0, Math.min(top, H - 1));
  width = Math.max(1, Math.min(width, W - left));
  height = Math.max(1, Math.min(height, H - top));
  return { left, top, width, height };
}

async function main() {
  const buildName = process.argv[2] || 'electrolyzer';
  const assetsDir = process.argv[3] || '/tmp/oni-ripped/Assets';
  const outDir = process.argv[4] || `/tmp/icons/${buildName}`;
  mkdirSync(outDir, { recursive: true });

  const buildPath = join(assetsDir, 'TextAsset', `${buildName}_build.bytes`);
  const build = parseBuild(readFileSync(buildPath));
  console.log(`build "${build.name}" v${build.version}: ${build.symbolCount} symbols, ${build.frameCount} frames`);

  // 载入图集（按 buildImageIndex → <buildName>_<idx>.png）
  const atlasCache = new Map();
  async function atlas(idx) {
    if (!atlasCache.has(idx)) {
      const p = join(assetsDir, 'Texture2D', `${buildName}_${idx}.png`);
      const img = sharp(p);
      const meta = await img.metadata();
      atlasCache.set(idx, { path: p, W: meta.width, H: meta.height });
    }
    return atlasCache.get(idx);
  }

  let largest = null;
  const slices = [];
  for (const sym of build.symbols) {
    for (const fr of sym.frames) {
      const a = await atlas(fr.buildImageIndex);
      const r = frameRect(fr, a.W, a.H);
      if (r.width <= 0 || r.height <= 0) continue;
      const slice = {
        outName: `${sym.name}_${fr.sourceFrameNum}.png`,
        r, area: r.width * r.height, atlasPath: a.path,
        sym: sym.name, frame: fr.sourceFrameNum,
      };
      slices.push(slice);
      if (!largest || slice.area > largest.area) largest = slice;
    }
  }

  // 导出所有 symbol sprite
  for (const s of slices) {
    await sharp(s.atlasPath).extract(s.r).png().toFile(join(outDir, s.outName));
  }

  // 图标优先级：ui 符号（建造菜单图标）> place（放置预览，但常半透明）> 最大 sprite
  const pick = (name) => slices.find((s) => s.sym === name && s.frame === 0)
    || slices.find((s) => s.sym === name);
  const icon = pick('ui') || pick('place') || largest;
  if (icon) {
    await sharp(icon.atlasPath).extract(icon.r).trim().png().toFile(join(outDir, '_icon.png'));
  }

  console.log(`切出 ${slices.length} 个 sprite → ${outDir}`);
  console.log('symbols:', build.symbols.map((s) => `${s.name}(${s.frames.length}f)`).join(', '));
  console.log(`图标采用: ${icon?.sym} (${icon?.r.width}x${icon?.r.height}) → _icon.png`);
}

main().catch((e) => { console.error(e); process.exit(1); });
