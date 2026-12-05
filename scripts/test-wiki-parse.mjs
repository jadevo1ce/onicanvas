// 测试：从 wiki 模板 wikitext 解析小动物食谱绝对速率（验证可结构化提取）
const PAGES = ['Hatch', 'Drecko', 'Puft', 'Pacu'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wikitext(page) {
  const url = `https://oxygennotincluded.wiki.gg/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json`;
  const res = await fetch(url, { headers: { 'User-Agent': 'ONI-Canvas/0.1' } });
  const j = await res.json();
  return j?.parse?.wikitext?.['*'] || '';
}

// 提取 {{Unit|140000|masspercycle}} 的数值
const unitVal = (s) => {
  const m = s.match(/\{\{Unit\|([\d.]+)\|/);
  return m ? Number(m[1]) : null;
};
// 提取 {{ElementTooltip|Coal}} / {{Pic|30|Meat|Food}} 里的元素名
const elemOf = (s) => {
  const m = s.match(/\{\{ElementTooltip\|([^}|]+)/) || s.match(/\[\[([^\]|]+)/);
  return m ? m[1].trim() : (s.replace(/\{\{[^}]*\}\}/g, '').replace(/\[\[|\]\]/g, '').trim() || '?');
};
// 拆出某个具名参数的值（处理嵌套 {{}}）
function param(tpl, name) {
  const i = tpl.indexOf(name + '=');
  if (i < 0) return '';
  let s = tpl.slice(i + name.length + 1), depth = 0, out = '';
  for (const ch of s) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (ch === '|' && depth === 0) break;
    out += ch;
  }
  return out;
}

for (const page of PAGES) {
  const w = await wikitext(page);
  // 抓所有 CreatureDietRow 模板
  const rows = [...w.matchAll(/\{\{CreatureDietRow\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}/g)].map((m) => m[1]);
  console.log(`\n=== ${page} (${rows.length} 条食谱行) ===`);
  for (const r of rows.slice(0, 4)) {
    const food = param(r, 'foodUnits'), foodL = param(r, 'foodLabel');
    const poop = param(r, 'poopUnits'), poopL = param(r, 'poopLabel');
    console.log(`  吃 ${elemOf(foodL)} ${unitVal(food)}  → 产 ${elemOf(poopL)} ${unitVal(poop)}`);
  }
  await sleep(800);
}
