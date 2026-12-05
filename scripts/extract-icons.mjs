// 批量从 kanim 切图标 → public/oni-icons/
//   建筑: <buildingId>.png   (取 ui symbol)
//   元素: <elementId>.png    (取 ui symbol；液体/气体通用形状按 uiColour 染色)
// 依赖：AssetRipper 已导出的 Assets（核心 + bundle），dump 的 buildings.json / elements.json。

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXPORT_DIRS = ['/tmp/oni-ripped', '/tmp/oni-ripped-bundles'];
const OUT = join(ROOT, 'public', 'oni-icons');
mkdirSync(OUT, { recursive: true });

// ---- 文件索引 ----
const buildIndex = new Map();
const atlasIndex = new Map();
function walk(dir) {
  let entries;
  try { entries = readdirSync(dir); } catch { return; }
  for (const e of entries) {
    const p = join(dir, e);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p);
    else if (e.endsWith('_build.bytes')) buildIndex.set(e.replace('_build.bytes', ''), p);
    else if (/_\d+\.png$/.test(e)) atlasIndex.set(e.replace('.png', ''), p);
  }
}
for (const d of EXPORT_DIRS) walk(d);
console.log(`索引: ${buildIndex.size} builds, ${atlasIndex.size} 图集`);

// ---- BILD 解析 ----
function parseBuild(buf) {
  let o = 0;
  const i32 = () => { const v = buf.readInt32LE(o); o += 4; return v; };
  const f32 = () => { const v = buf.readFloatLE(o); o += 4; return v; };
  const pstr = () => { const n = i32(); if (n <= 0) return ''; const s = buf.toString('ascii', o, o + n); o += n; return s; };
  if (buf.toString('ascii', 0, 4) !== 'BILD') throw new Error('bad magic');
  o = 4;
  const version = i32(); const symbolCount = i32(); i32(); pstr();
  const symbols = [];
  for (let s = 0; s < symbolCount; s++) {
    const hash = i32();
    if (version > 9) i32();
    i32(); i32();
    const fc = i32();
    const frames = [];
    for (let j = 0; j < fc; j++) {
      const sourceFrameNum = i32(); i32(); const buildImageIndex = i32();
      f32(); f32(); f32(); f32();
      const x1 = f32(), y1 = f32(), x2 = f32(), y2 = f32();
      frames.push({ sourceFrameNum, buildImageIndex, x1, y1, x2, y2 });
    }
    symbols.push({ hash, frames });
  }
  const numHashes = i32();
  const hashes = {};
  for (let h = 0; h < numHashes; h++) { const hh = i32(); hashes[hh] = pstr(); }
  for (const sym of symbols) sym.name = hashes[sym.hash] ?? String(sym.hash);
  return { symbols };
}

function rect(fr, W, H) {
  let left = Math.round(fr.x1 * W), top = Math.round(fr.y1 * H);
  let width = Math.round((fr.x2 - fr.x1) * W), height = Math.round((fr.y2 - fr.y1) * H);
  left = Math.max(0, Math.min(left, W - 1)); top = Math.max(0, Math.min(top, H - 1));
  width = Math.max(1, Math.min(width, W - left)); height = Math.max(1, Math.min(height, H - top));
  return { left, top, width, height };
}

const metaCache = new Map();
async function atlasMeta(p) {
  if (!metaCache.has(p)) metaCache.set(p, await sharp(p).metadata());
  return metaCache.get(p);
}

// 从 build 选图标 sprite：ui > place > 最大
async function pickIcon(base) {
  if (!buildIndex.has(base)) return null;
  const build = parseBuild(readFileSync(buildIndex.get(base)));
  let largest = null;
  const bySym = {};
  for (const sym of build.symbols) {
    for (const fr of sym.frames) {
      const atlasPath = atlasIndex.get(`${base}_${fr.buildImageIndex}`);
      if (!atlasPath) continue;
      const m = await atlasMeta(atlasPath);
      const cand = { atlasPath, r: rect(fr, m.width, m.height), sym: sym.name, frame: fr.sourceFrameNum };
      cand.area = cand.r.width * cand.r.height;
      if (!largest || cand.area > largest.area) largest = cand;
      if (fr.sourceFrameNum === 0 && !bySym[sym.name]) bySym[sym.name] = cand;
    }
  }
  return bySym['ui'] || bySym['place'] || largest;
}

const resize = { width: 128, height: 128, fit: 'inside', withoutEnlargement: true };
async function save(icon, outPath, tint) {
  const make = () => {
    let img = sharp(icon.atlasPath).extract(icon.r);
    if (tint) img = img.tint(tint);
    return img;
  };
  try { await make().trim().resize(resize).png().toFile(outPath); }
  catch { await make().resize(resize).png().toFile(outPath); }
}

const hexToRgb = (h) => ({
  r: parseInt(h.slice(0, 2), 16),
  g: parseInt(h.slice(2, 4), 16),
  b: parseInt(h.slice(4, 6), 16),
});

// ---- 建筑 ----
const buildings = JSON.parse(readFileSync(join(ROOT, 'src/data/oni/dump/buildings.json'), 'utf8'));
let bOk = 0; const bFail = [];
for (const b of buildings) {
  try {
    const base = (b.animNames || []).map((n) => n.replace(/_kanim$/, '')).find((n) => buildIndex.has(n));
    const icon = base && await pickIcon(base);
    if (!icon) { bFail.push(b.id); continue; }
    await save(icon, join(OUT, `${b.id}.png`));
    bOk++;
  } catch (e) { bFail.push(`${b.id}:${e.message}`); }
}
console.log(`建筑图标: ${bOk}/${buildings.length}` + (bFail.length ? ` 失败:${bFail.slice(0, 10).join(',')}` : ''));

// ---- 元素 ----
// 液体→水滴(liquid_icons)，气体→气漩(gas_icons)，固体→各自 kanim。
// liquid_icons/gas_icons 只含常用元素的彩色图标；其余用灰度模板按 uiColour 正片叠底染色。
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const materials = JSON.parse(readFileSync(join(ROOT, 'src/data/oni/materials.json'), 'utf8'));
const catById = {};
for (const m of materials) catById[m.id] = m.category;

// 解析某个图标集 kanim → { 规范symbol名: {atlasPath, r} }
async function symbolRectMap(base) {
  const map = {};
  if (!buildIndex.has(base)) return map;
  const build = parseBuild(readFileSync(buildIndex.get(base)));
  for (const sym of build.symbols) {
    const fr = sym.frames[0];
    if (!fr) continue;
    const atlasPath = atlasIndex.get(`${base}_${fr.buildImageIndex}`);
    if (!atlasPath) continue;
    const m = await atlasMeta(atlasPath);
    map[norm(sym.name)] = { atlasPath, r: rect(fr, m.width, m.height) };
  }
  return map;
}
const liquidIcons = await symbolRectMap('liquid_icons');
const gasIcons = await symbolRectMap('gas_icons');

// 模板：保留 RGBA 的水滴/气漩（无专属图标的液体/气体按其亮度×uiColour 染色）
async function rgbaTemplate(icon) {
  return icon
    ? sharp(icon.atlasPath).extract(icon.r).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    : null;
}
const liquidTpl = await rgbaTemplate(liquidIcons['water']);
const gasTpl = await rgbaTemplate(gasIcons['oxygen']);

// 用模板亮度 × uiColour 染色，保留 alpha
async function saveColorized(tpl, hex, outPath) {
  const { r, g, b } = hexToRgb(hex);
  const src = Buffer.from(tpl.data);
  for (let i = 0; i < src.length; i += 4) {
    const lum = (0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]) / 255;
    src[i] = lum * r;
    src[i + 1] = lum * g;
    src[i + 2] = lum * b;
    // src[i+3] (alpha) 保留
  }
  const raw = { raw: { width: tpl.info.width, height: tpl.info.height, channels: 4 } };
  try { await sharp(src, raw).trim().resize(resize).png().toFile(outPath); }
  catch { await sharp(src, raw).resize(resize).png().toFile(outPath); }
}

const elements = JSON.parse(readFileSync(join(ROOT, 'src/data/oni/dump/elements.json'), 'utf8'));
let eOk = 0; const eFail = [];
for (const el of elements) {
  try {
    const cat = catById[el.id];
    const n = norm(el.id);
    const out = join(OUT, `${el.id}.png`);
    if (cat === 'liquid') {
      if (liquidIcons[n]) await save(liquidIcons[n], out);
      else if (liquidTpl && el.uiColour) await saveColorized(liquidTpl, el.uiColour, out);
      else { eFail.push(`${el.id}:no-liquid`); continue; }
    } else if (cat === 'gas') {
      if (gasIcons[n]) await save(gasIcons[n], out);
      else if (gasTpl && el.uiColour) await saveColorized(gasTpl, el.uiColour, out);
      else { eFail.push(`${el.id}:no-gas`); continue; }
    } else {
      // 固体/其他：用各自 kanim 的 ui symbol（已上色）
      if (!el.animName) { eFail.push(`${el.id}:no-anim`); continue; }
      const icon = await pickIcon(el.animName.replace(/_kanim$/, ''));
      if (!icon) { eFail.push(`${el.id}:no-build`); continue; }
      await save(icon, out);
    }
    eOk++;
  } catch (e) { eFail.push(`${el.id}:${e.message}`); }
}
console.log(`元素图标: ${eOk}/${elements.length}` + (eFail.length ? ` 失败:${eFail.slice(0, 15).join(',')}` : ''));