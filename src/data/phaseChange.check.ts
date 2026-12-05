// Shared natural phase-change boundary regression: node --import tsx src/data/phaseChange.check.ts
import {
  isBeyondPhaseChangeTrigger,
  phaseChangeTriggerTemperature,
  unstablePhaseChangeDirection,
} from './phaseChange';

let failures = 0;
const check = (label: string, condition: boolean) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`);
  if (!condition) failures += 1;
};

const material = {
  lowTemp: 200,
  lowTempTransitionTarget: 'Frozen',
  highTemp: 300,
  highTempTransitionTarget: 'Boiled',
};

check('升温触发线为原始相变点+3K', phaseChangeTriggerTemperature(300, true) === 303);
check('降温触发线为原始相变点-3K', phaseChangeTriggerTemperature(200, false) === 197);
check('恰好处在升温触发线仍保持原物态', !isBeyondPhaseChangeTrigger(303, 300, true));
check('严格越过升温触发线才相变', isBeyondPhaseChangeTrigger(303.01, 300, true));
check('恰好处在降温触发线仍保持原物态', !isBeyondPhaseChangeTrigger(197, 200, false));
check('严格越过降温触发线才相变', isBeyondPhaseChangeTrigger(196.99, 200, false));
check('统一物质判定覆盖高低温两向',
  unstablePhaseChangeDirection(material, 303) == null
  && unstablePhaseChangeDirection(material, 303.01) === 'high'
  && unstablePhaseChangeDirection(material, 197) == null
  && unstablePhaseChangeDirection(material, 196.99) === 'low');

if (failures) process.exit(1);
console.log('\n统一相变边界专项检查全部通过 ✅');
