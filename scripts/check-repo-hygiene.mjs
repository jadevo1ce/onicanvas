import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const trackedFiles = execFileSync('git', ['ls-files', '-z'])
  .toString('utf8')
  .split('\0')
  .filter((file) => file && existsSync(file));

const forbiddenPathPrefixes = [
  '.playwright-cli/',
  '.tools/',
  'data/feedback/',
  'data/shares/',
  'dist/',
  'mod/bin/',
  'mod/obj/',
  'node_modules/',
  'output/audit/',
  'output/playwright/',
  'output/ui-review/',
];

const forbiddenFileNames = new Set(['ONI-数据库.xlsx']);
const forbiddenExtensions = /\.(?:key|p12|pem|pfx)$/i;
const allowedEnvironmentExamples = /\.env\.example$/i;

const requiredPublicFiles = [
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'DATA_SOURCES.md',
  'DCO.txt',
  'LICENSE',
  'NOTICE.md',
  'PRIVACY.md',
  'README.md',
  'SECURITY.md',
  'THIRD_PARTY_ASSETS.md',
  'TRADEMARKS.md',
];

const contentRules = [
  { name: 'macOS 用户绝对路径', pattern: /\/Users\/[^/\r\n]+\// },
  { name: 'Windows 用户绝对路径', pattern: /[A-Z]:\\Users\\[^\\\r\n]+\\/i },
  { name: '私钥文件内容', pattern: /-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----/ },
  { name: '云服务访问密钥', pattern: /(?:AKIA[0-9A-Z]{16}|LTAI[A-Za-z0-9]{12,30})/ },
  { name: 'GitHub 访问令牌', pattern: /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/ },
];

const violations = [];
for (const file of requiredPublicFiles) {
  if (!existsSync(file)) violations.push(`${file}: 缺少公开仓库必需文档`);
}

let packageMetadata;
try {
  packageMetadata = JSON.parse(readFileSync('package.json', 'utf8'));
} catch {
  violations.push('package.json: 无法读取项目元数据');
}
if (packageMetadata?.license !== 'AGPL-3.0-only') {
  violations.push('package.json: license 必须为 AGPL-3.0-only');
}

const inspectedFiles = [...new Set([
  ...trackedFiles,
  ...requiredPublicFiles.filter((file) => existsSync(file)),
])];

for (const file of inspectedFiles) {
  if (forbiddenPathPrefixes.some((prefix) => file.startsWith(prefix))) {
    violations.push(`${file}: 不应跟踪的本地或生成目录`);
    continue;
  }
  if (forbiddenFileNames.has(file) || forbiddenExtensions.test(file)) {
    violations.push(`${file}: 不应跟踪的生成或凭据文件`);
    continue;
  }
  if ((/(?:^|\/)\.env(?:\.|$)/i.test(file)) && !allowedEnvironmentExamples.test(file)) {
    violations.push(`${file}: 环境文件不应进入仓库`);
    continue;
  }

  let content;
  try {
    const buffer = readFileSync(file);
    if (buffer.includes(0)) continue;
    content = buffer.toString('utf8');
  } catch {
    continue;
  }
  for (const rule of contentRules) {
    if (rule.pattern.test(content)) violations.push(`${file}: ${rule.name}`);
  }
}

if (violations.length > 0) {
  console.error('仓库公开卫生检查失败：');
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log(`仓库公开卫生检查通过（${trackedFiles.length} 个跟踪文件，${requiredPublicFiles.length} 个必需公开文档）。`);
