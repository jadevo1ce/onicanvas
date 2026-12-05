import { i18n, initializeI18n } from '../i18n';
import { diagnosticRemedyNotice } from './remedyNotice';

let failures = 0;
const check = (label: string, actual: string, expected: string) => {
  const passed = actual === expected;
  console.log(`${passed ? '✅' : '❌'} ${label}${passed ? '' : `\n   期望：${expected}\n   实际：${actual}`}`);
  if (!passed) failures += 1;
};

await initializeI18n();
await i18n.changeLanguage('en');
check('已解决诊断的动态通知', diagnosticRemedyNotice(true), 'Suggested fix applied');
check('仍有剩余诊断的动态通知', diagnosticRemedyNotice(false),
  'Suggested fix applied. Continue with the remaining issues.');

await i18n.changeLanguage('zh-CN');
check('中文诊断通知保持原文', diagnosticRemedyNotice(true), '已应用解决方案');

if (failures > 0) process.exitCode = 1;
else console.log('\n诊断修复通知本地化检查全部通过 ✅');
