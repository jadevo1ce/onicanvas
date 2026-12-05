import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const localeRoots = {
  'zh-CN': path.join(projectRoot, 'src/i18n/locales/zh-CN'),
  en: path.join(projectRoot, 'src/i18n/locales/en'),
};

const issues = [];
const hanPattern = /\p{Script=Han}/u;
const pluralSuffixPattern = /_(one|other)$/;

function addIssue(category, location, message) {
  issues.push({ category, location, message });
}

function listJsonFiles(root, relativeDirectory = '') {
  const directory = path.join(root, relativeDirectory);
  if (!existsSync(directory)) {
    addIssue('目录', path.relative(projectRoot, directory), '目录不存在');
    return [];
  }

  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const relativePath = path.posix.join(relativeDirectory.split(path.sep).join(path.posix.sep), entry.name);
    if (entry.isDirectory()) {
      files.push(...listJsonFiles(root, relativePath));
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      files.push(relativePath);
    }
  }
  return files;
}

function valueType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function flattenLeaves(value, keyPath, leaves) {
  if (value !== null && !Array.isArray(value) && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length > 0) {
      for (const [key, child] of entries) {
        flattenLeaves(child, keyPath ? `${keyPath}.${key}` : key, leaves);
      }
      return;
    }
  }

  leaves.set(keyPath || '<root>', {
    type: valueType(value),
    value,
  });
}

function semanticKey(key) {
  const segments = key.split('.');
  const leaf = segments.pop();
  const match = leaf.match(pluralSuffixPattern);
  if (!match) return { key, variant: 'base' };
  segments.push(leaf.slice(0, -match[0].length));
  return { key: segments.join('.'), variant: match[1] };
}

function placeholderSet(value) {
  const placeholders = new Set();
  if (typeof value !== 'string') return placeholders;

  for (const match of value.matchAll(/{{\s*([^{}]+?)\s*}}/g)) {
    placeholders.add(match[1].trim());
  }
  return placeholders;
}

function auditEnglishHan(value, file, keyPath = '') {
  if (typeof value === 'string') {
    if (hanPattern.test(value)) {
      addIssue('英文汉字', `en/${file}:${keyPath || '<root>'}`, `英文资源包含汉字：${JSON.stringify(value)}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((child, index) => auditEnglishHan(child, file, `${keyPath}[${index}]`));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      auditEnglishHan(child, file, keyPath ? `${keyPath}.${key}` : key);
    }
  }
}

function formatSet(values) {
  return [...values].sort().join(', ') || '（无）';
}

function sameSet(left, right) {
  return left.size === right.size && [...left].every((value) => right.has(value));
}

function buildSemanticGroups(locale, file, leaves) {
  const groups = new Map();
  for (const [leafKey, leaf] of leaves) {
    const semantic = semanticKey(leafKey);
    let group = groups.get(semantic.key);
    if (!group) {
      group = new Map();
      groups.set(semantic.key, group);
    }
    if (group.has(semantic.variant)) {
      addIssue('键', `${locale}/${file}:${semantic.key}`, `重复的 ${semantic.variant} 变体`);
    }
    group.set(semantic.variant, { ...leaf, leafKey });
  }

  for (const [key, variants] of groups) {
    if (variants.has('base') && (variants.has('one') || variants.has('other'))) {
      addIssue('键', `${locale}/${file}:${key}`, '基础键不能和 _one/_other 复数键并存');
    }
    if (variants.has('one') !== variants.has('other')) {
      addIssue('复数', `${locale}/${file}:${key}`, '复数键必须同时提供 _one 与 _other');
    }

    const types = new Set([...variants.values()].map((entry) => entry.type));
    if (types.size > 1) {
      addIssue('类型', `${locale}/${file}:${key}`, `同一语义键的值类型不一致：${formatSet(types)}`);
    }

    const signatures = [...variants.values()].map((entry) => placeholderSet(entry.value));
    if (signatures.some((signature) => !sameSet(signature, signatures[0]))) {
      addIssue('占位符', `${locale}/${file}:${key}`, '同一语义键的复数变体占位符集合不一致');
    }
  }

  return groups;
}

function readLocaleFile(locale, file) {
  const absolutePath = path.join(localeRoots[locale], file);
  let resource;
  try {
    resource = JSON.parse(readFileSync(absolutePath, 'utf8'));
  } catch (error) {
    addIssue('JSON', `${locale}/${file}`, `无法解析：${error.message}`);
    return null;
  }

  if (resource === null || Array.isArray(resource) || typeof resource !== 'object') {
    addIssue('类型', `${locale}/${file}`, '资源文件根节点必须是对象');
  }

  const leaves = new Map();
  flattenLeaves(resource, '', leaves);

  if (locale === 'en') auditEnglishHan(resource, file);

  return buildSemanticGroups(locale, file, leaves);
}

function compareGroups(file, zhGroups, enGroups) {
  const zhKeys = new Set(zhGroups.keys());
  const enKeys = new Set(enGroups.keys());

  for (const key of [...zhKeys].sort()) {
    if (!enKeys.has(key)) addIssue('键', `en/${file}:${key}`, '缺少与 zh-CN 对应的叶子键');
  }
  for (const key of [...enKeys].sort()) {
    if (!zhKeys.has(key)) addIssue('键', `zh-CN/${file}:${key}`, '缺少与 en 对应的叶子键');
  }

  for (const key of [...zhKeys].filter((candidate) => enKeys.has(candidate)).sort()) {
    const zhVariants = zhGroups.get(key);
    const enVariants = enGroups.get(key);
    const zhTypes = new Set([...zhVariants.values()].map((entry) => entry.type));
    const enTypes = new Set([...enVariants.values()].map((entry) => entry.type));
    if (!sameSet(zhTypes, enTypes)) {
      addIssue(
        '类型',
        `${file}:${key}`,
        `zh-CN 为 ${formatSet(zhTypes)}，en 为 ${formatSet(enTypes)}`,
      );
      continue;
    }

    const zhEntries = [...zhVariants.values()];
    const enEntries = [...enVariants.values()];
    if (zhEntries[0]?.type !== 'string') continue;

    const zhPlaceholderSets = zhEntries.map((entry) => placeholderSet(entry.value));
    const enPlaceholderSets = enEntries.map((entry) => placeholderSet(entry.value));
    const reference = zhPlaceholderSets[0] ?? new Set();
    const mismatch = [...zhPlaceholderSets, ...enPlaceholderSets].some((set) => !sameSet(set, reference));
    if (mismatch) {
      const zhPlaceholders = new Set(zhPlaceholderSets.flatMap((set) => [...set]));
      const enPlaceholders = new Set(enPlaceholderSets.flatMap((set) => [...set]));
      addIssue(
        '占位符',
        `${file}:${key}`,
        `zh-CN 为 ${formatSet(zhPlaceholders)}，en 为 ${formatSet(enPlaceholders)}`,
      );
    }
  }
}

function audit() {
  const filesByLocale = Object.fromEntries(
    Object.entries(localeRoots).map(([locale, root]) => [locale, listJsonFiles(root)]),
  );
  const zhFiles = new Set(filesByLocale['zh-CN']);
  const enFiles = new Set(filesByLocale.en);

  const groupsByLocale = {
    'zh-CN': new Map(filesByLocale['zh-CN'].map((file) => [file, readLocaleFile('zh-CN', file)])),
    en: new Map(filesByLocale.en.map((file) => [file, readLocaleFile('en', file)])),
  };

  for (const file of [...zhFiles].sort()) {
    if (!enFiles.has(file)) addIssue('文件', `en/${file}`, '缺少与 zh-CN 对应的资源文件');
  }
  for (const file of [...enFiles].sort()) {
    if (!zhFiles.has(file)) addIssue('文件', `zh-CN/${file}`, '缺少与 en 对应的资源文件');
  }

  let comparedFiles = 0;
  let semanticKeys = 0;
  for (const file of [...zhFiles].filter((candidate) => enFiles.has(candidate)).sort()) {
    const zhGroups = groupsByLocale['zh-CN'].get(file);
    const enGroups = groupsByLocale.en.get(file);
    if (!zhGroups || !enGroups) continue;
    compareGroups(file, zhGroups, enGroups);
    comparedFiles += 1;
    semanticKeys += zhGroups.size;
  }

  if (issues.length > 0) {
    console.error(`i18n 资源审计失败：${issues.length} 个问题`);
    const categories = [...new Set(issues.map((issue) => issue.category))].sort();
    for (const category of categories) {
      console.error(`\n[${category}]`);
      for (const issue of issues.filter((candidate) => candidate.category === category)) {
        console.error(`- ${issue.location}：${issue.message}`);
      }
    }
    process.exitCode = 1;
    return;
  }

  console.log(`i18n 资源审计通过（${comparedFiles} 个文件，${semanticKeys} 个语义叶子键）。`);
}

try {
  audit();
} catch (error) {
  console.error(`i18n 资源审计异常：${error.stack ?? error.message}`);
  process.exitCode = 2;
}
