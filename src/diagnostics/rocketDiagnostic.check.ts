import { i18n, initializeI18n } from '../i18n';
import { presentDiagnostic } from './presentDiagnostic';
import type { AppDiagnostic } from './types';

let failures = 0;
const check = (label: string, condition: boolean) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`);
  if (!condition) failures++;
};
const diagnostic: AppDiagnostic = {
  id: 'rocket-not-ready', code: 'provider.rocket-configuration', source: 'provider',
  severity: 'error', blocking: true, subjects: [{ nodeId: 'rocket-node', role: 'cause' }],
  evidence: [{ kind: 'rocket-configuration', processNodeId: 'rocket-node', codes: ['missing-nosecone', 'height-exceeded'], missingPorts: false }],
  // Regression input: a stale solver suggestion must never become a rocket configuration fix.
  remedies: [{ id: 'wrong-cap-fix', action: { kind: 'release-process-count', processNodeId: 'rocket-node' }, verification: 'resolves', rank: 0 }],
};

const standalone = presentDiagnostic(diagnostic, []);
check('standalone checks show specific Chinese rocket problems without solver capacity language',
  standalone.title === '火箭构型尚未就绪' && standalone.detail.includes('缺少顶部前锥')
    && standalone.detail.includes('实际高度超过') && !standalone.detail.includes('运行上限'));
check('rocket configuration diagnostics never offer a process-count remedy', standalone.remedies.length === 0);

await initializeI18n();
await i18n.changeLanguage('en');
const english = presentDiagnostic(diagnostic, []);
check('English presentation translates title and actual rocket diagnostic codes',
  english.title === 'Rocket Configuration Is Not Ready' && /nosecone/i.test(english.detail)
    && /height/i.test(english.detail) && !/[\u3400-\u9fff]/u.test(english.detail));
const missingPorts = presentDiagnostic({ ...diagnostic, evidence: [
  { kind: 'rocket-configuration', processNodeId: 'rocket-node', codes: [], missingPorts: true },
] }, []);
check('valid structure with missing connections asks for required inputs and travel output',
  missingPorts.detail.includes('Connect the inputs and travel-distance output')
    && !missingPorts.detail.includes('nosecone') && missingPorts.remedies.length === 0);
const repeated = presentDiagnostic({ ...diagnostic, evidence: [
  ...diagnostic.evidence,
  { kind: 'rocket-configuration', processNodeId: 'another-rocket', codes: ['missing-nosecone'], missingPorts: true },
] }, []);
check('multiple rockets deduplicate shared configuration problems while keeping connection guidance',
  repeated.detail.split(/nosecone/i).length === 2 && repeated.detail.includes('Connect the inputs'));
const unknown = presentDiagnostic({ ...diagnostic, evidence: [
  { kind: 'rocket-configuration', processNodeId: 'rocket-node', codes: ['future-unrecognized-code'], missingPorts: false },
] }, []);
check('future diagnostic codes use a readable localized fallback',
  unknown.detail.length > 20 && !unknown.detail.includes('future-unrecognized-code')
    && !unknown.detail.includes('diagnostics.') && !/[\u3400-\u9fff]/u.test(unknown.detail));
await i18n.changeLanguage('zh-CN');
const chinese = presentDiagnostic({ ...diagnostic, evidence: [] }, []);
check('missing optional diagnostic detail falls back to a useful configuration instruction',
  chinese.detail === '请检查火箭引擎、模块和驾驶设置，使构型满足计算条件。' && chinese.remedies.length === 0);

if (failures > 0) process.exitCode = 1;
else console.log('\nRocket configuration diagnostic presentation checks passed.');
