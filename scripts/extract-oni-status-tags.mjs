import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const defaultGameRoot = join(
  homedir(),
  'Library/Application Support/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded.app',
);
const gameRoot = process.env.ONI_GAME_ROOT || defaultGameRoot;
const poPath = process.env.ONI_ZH_PO || join(
  gameRoot,
  'Contents/Resources/Data/StreamingAssets/strings/strings_preinstalled_zh_klei.po',
);
const outputPath = process.argv[2] || 'docs/oni-status-tag-inventory.md';

function parseQuoted(lines, key) {
  const start = lines.findIndex((line) => line.startsWith(`${key} `));
  if (start < 0) return '';
  const parts = [];
  const first = lines[start].slice(key.length).trim();
  if (first.startsWith('"')) parts.push(JSON.parse(first));
  for (let i = start + 1; i < lines.length && lines[i].startsWith('"'); i += 1) {
    parts.push(JSON.parse(lines[i]));
  }
  return parts.join('');
}

function escapeCell(value) {
  return (value || '—')
    .replaceAll('|', '\\|')
    .replaceAll('\n', '<br>')
    .trim() || '—';
}

function parseEntries(source) {
  const seen = new Set();
  const entries = [];
  for (const block of source.split(/\n\n+/)) {
    const lines = block.split('\n');
    const context = parseQuoted(lines, 'msgctxt');
    const match = context.match(/^STRINGS\.(BUILDING|CREATURES|DUPLICANTS|MISC|ROBOTS)\.(STATUSITEMS|MODIFIERS)\.(.+)\.NAME$/);
    if (!match || seen.has(context)) continue;
    seen.add(context);
    entries.push({
      domain: match[1],
      family: match[2] === 'STATUSITEMS' ? 'StatusItem' : 'Modifier',
      key: match[3],
      zh: parseQuoted(lines, 'msgstr'),
      en: parseQuoted(lines, 'msgid'),
      context,
    });
  }
  return entries.sort((a, b) => (
    a.domain.localeCompare(b.domain)
    || a.family.localeCompare(b.family)
    || a.key.localeCompare(b.key)
  ));
}

const source = readFileSync(poPath, 'utf8');
const entries = parseEntries(source);
const statusCount = entries.filter((entry) => entry.family === 'StatusItem').length;
const modifierCount = entries.filter((entry) => entry.family === 'Modifier').length;
const domainCounts = [...new Set(entries.map((entry) => entry.domain))]
  .map((domain) => `${domain} ${entries.filter((entry) => entry.domain === domain).length}`)
  .join('，');
const generatedAt = new Date().toISOString().slice(0, 10);

const lines = [
  '# ONI 状态词条完整清单',
  '',
  `生成日期：${generatedAt}。来源：当前本机游戏中文语言包。`,
  '',
  `共 ${entries.length} 个名称键：${statusCount} 个 \`StatusItem\`，${modifierCount} 个 \`Modifier\`。`,
  `按注册域统计：${domainCounts}。`,
  '',
  '> 这是一份原始字符串清单，不代表每一项都会出现在信息面板，也不代表都适合作为 ONI Canvas 配置 Tag。具体筛选与反编译结论见 `docs/oni-status-tag-research.md`。',
  '',
  '| 注册域 | 类型 | 原始键 | 中文原词 | 英文原词 |',
  '|---|---|---|---|---|',
  ...entries.map((entry) => `| ${entry.domain} | ${entry.family} | \`${entry.key}\` | ${escapeCell(entry.zh)} | ${escapeCell(entry.en)} |`),
  '',
];

writeFileSync(outputPath, `${lines.join('\n')}\n`);
console.log(`Wrote ${entries.length} entries to ${outputPath}`);
