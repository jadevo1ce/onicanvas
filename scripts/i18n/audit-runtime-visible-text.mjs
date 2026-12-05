import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scanRoots = [
  'src/components/detail',
  'src/components/edges',
  'src/components/nodes',
  'src/diagnostics',
  'src/annotations',
];
const scanFiles = [
  'src/components/MaterialDetail.tsx',
  'src/components/SelectionPanel.tsx',
  'src/store.ts',
];

const hanPattern = /\p{Script=Han}/u;
const localizedCallNames = new Set([
  't',
  'dt',
  'runtimeT',
  'translate',
  'localized',
  'localize',
  'localizeLegacyEdgeText',
  'materialCandidateCatalogName',
  'materialCandidateEntityTitle',
  'materialCandidateRecipeTitle',
  'materialCapabilityActionLabel',
  'driverTransformCandidateTitle',
  'driverTransformWarningLabel',
  'localizedProcessTitle',
  'localizedProcessUnit',
  'localizedBuiltinSystemName',
  'flowLabel',
  'growthPctLabel',
]);
const visibleCallSinks = new Set(['setNotice', 'alert', 'confirm']);
const componentVisibleProperties = new Set([
  'name',
  'title',
  'label',
  'detail',
  'summary',
  'description',
  'placeholder',
  'actionHint',
  'tileName',
  'tileSubLabel',
  'entitySubLabel',
  'warningLabel',
]);
const modelVisibleProperties = new Set(['title', 'label', 'detail', 'summary', 'description', 'message']);

function sourceFilesUnder(relativeRoot) {
  const absoluteRoot = path.join(projectRoot, relativeRoot);
  return ts.sys.readDirectory(absoluteRoot, ['.ts', '.tsx'], undefined, ['**/*'])
    .map((absolute) => path.relative(projectRoot, absolute));
}

const sourceFiles = [...new Set([
  ...scanRoots.flatMap(sourceFilesUnder),
  ...scanFiles,
])].filter((file) => (
  !file.endsWith('.d.ts')
  && !file.includes('.check.')
  && !file.startsWith('src/explain/')
));

function calleeName(call) {
  const expression = call.expression;
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return '';
}

function propertyName(property) {
  const name = property.name;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return '';
}

function enclosingProperty(node) {
  let current = node.parent;
  while (current) {
    if (ts.isPropertyAssignment(current)) return current;
    if (ts.isFunctionLike(current) || ts.isSourceFile(current)) return undefined;
    current = current.parent;
  }
  return undefined;
}

function enclosingCall(node) {
  let current = node.parent;
  while (current) {
    if (ts.isCallExpression(current)) return current;
    if (ts.isFunctionLike(current) || ts.isSourceFile(current)) return undefined;
    current = current.parent;
  }
  return undefined;
}

function isLocalizedFallback(node) {
  let current = node.parent;
  while (current) {
    if (ts.isCallExpression(current) && localizedCallNames.has(calleeName(current))) return true;
    if (ts.isFunctionLike(current) || ts.isSourceFile(current)) return false;
    current = current.parent;
  }
  return false;
}

function literalText(node, sourceFile) {
  if (ts.isJsxText(node)) return node.getText(sourceFile);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return node.text;
  return '';
}

const issues = [];
for (const relativeFile of sourceFiles) {
  const absoluteFile = path.join(projectRoot, relativeFile);
  const sourceText = readFileSync(absoluteFile, 'utf8');
  const sourceFile = ts.createSourceFile(
    relativeFile,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    relativeFile.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const componentFile = relativeFile.startsWith('src/components/');

  const report = (node, category, text) => {
    const point = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    issues.push({
      file: relativeFile,
      line: point.line + 1,
      column: point.character + 1,
      category,
      text: text.replace(/\s+/g, ' ').trim().slice(0, 120),
    });
  };

  const visit = (node) => {
    const text = literalText(node, sourceFile);
    if (text && hanPattern.test(text) && !isLocalizedFallback(node)) {
      // Central tables deliberately keep Chinese lookup/fallback values. Their
      // public accessors localize at the display boundary and have dedicated checks.
      const centralizedFallback = (
        relativeFile === 'src/annotations/gameTags.ts'
        || relativeFile === 'src/components/edges/localizeLegacyEdgeText.ts'
        || relativeFile === 'src/diagnostics/remedyNotice.ts'
      );
      if (!centralizedFallback) {
        if (ts.isJsxText(node) && text.trim()) {
          report(node, 'jsx-text', text);
        } else if (
          ts.isStringLiteralLike(node)
          && ts.isJsxAttribute(node.parent)
          && node.parent.name.text !== 'data-testid'
        ) {
          report(node, 'jsx-attribute', text);
        } else {
          const property = enclosingProperty(node);
          const propertyKey = property ? propertyName(property) : '';
          const visibleProperties = componentFile ? componentVisibleProperties : modelVisibleProperties;
          if (property && visibleProperties.has(propertyKey)) {
            report(node, `visible-property:${propertyKey}`, text);
          }
          if (relativeFile === 'src/store.ts' && propertyKey === 'notice') {
            report(node, 'store-notice', text);
          }
          const call = enclosingCall(node);
          const sink = call ? calleeName(call) : '';
          if (call && visibleCallSinks.has(sink)) {
            report(node, `visible-call:${sink}`, text);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
}

if (issues.length > 0) {
  console.error(`Runtime-visible Han audit found ${issues.length} issue(s):`);
  for (const issue of issues) {
    console.error(`- ${issue.file}:${issue.line}:${issue.column} [${issue.category}] ${issue.text}`);
  }
  process.exitCode = 1;
} else {
  console.log(`Runtime-visible Han audit passed (${sourceFiles.length} runtime source files).`);
}
