import { readFileSync } from 'node:fs';

type LocaleTree = Record<string, unknown>;

function flattenLocaleTree(tree: LocaleTree, prefix = ''): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') entries.push([path, value]);
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      entries.push(...flattenLocaleTree(value as LocaleTree, path));
    }
  }
  return entries;
}

function quote(value: string, delimiter: "'" | '"'): string {
  return `${delimiter}${value
    .replaceAll('\\', '\\\\')
    .replaceAll(delimiter, `\\${delimiter}`)
    .replaceAll('\n', '\\n')}${delimiter}`;
}

/**
 * Static UI coverage checks historically asserted Chinese JSX literals. Runtime
 * localization changes only the spelling of those literals, not the UI contract.
 * Expand zero-argument translation calls back to the zh-CN source text so those
 * checks can keep validating the same labels and component structure.
 */
export function expandStaticTranslations(
  source: string,
  namespace: string,
  functionNames: readonly string[],
): string {
  const resource = JSON.parse(readFileSync(
    new URL(`./locales/zh-CN/${namespace}.json`, import.meta.url),
    'utf8',
  )) as LocaleTree;

  let expanded = source;
  for (const [key, value] of flattenLocaleTree(resource)) {
    for (const functionName of functionNames) {
      const singleCall = `${functionName}('${key}')`;
      const doubleCall = `${functionName}("${key}")`;
      expanded = expanded
        .replaceAll(`{${singleCall}}`, quote(value, '"'))
        .replaceAll(`{${doubleCall}}`, quote(value, '"'))
        .replaceAll(singleCall, quote(value, "'"))
        .replaceAll(doubleCall, quote(value, "'"));
    }
  }
  return expanded;
}
