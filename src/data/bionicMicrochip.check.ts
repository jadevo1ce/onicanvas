// 仿生人自产微芯片纯函数回归：node --import tsx src/data/bionicMicrochip.check.ts
import {
  BIONIC_MICROCHIP_MAX_BEDTIME_SECONDS_PER_CYCLE,
  BIONIC_MICROCHIP_PRODUCTION_SECONDS,
  DEFAULT_BIONIC_CONFIG,
  bionicMicrochipRateGs,
  bionicMicrochipsPerCycle,
  bionicPorts,
  normalizeBionicMicrochipBedtimeSeconds,
} from './processes';

let fails = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) fails++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-9) => (
  typeof actual === 'number' && Math.abs(actual - expected) <= tolerance
);
const chipRate = (seconds: number, patch = {}) => bionicPorts({
  ...DEFAULT_BIONIC_CONFIG,
  ...patch,
  microchipBedtimeSeconds: seconds,
}).outputs.find((port) => port.materialId === 'PowerStationTools')?.rate;

check('反编译常量为每 150 秒一枚', BIONIC_MICROCHIP_PRODUCTION_SECONDS === 150);
check('输入值严格夹在 0..600 秒',
  normalizeBionicMicrochipBedtimeSeconds(-20) === 0
  && normalizeBionicMicrochipBedtimeSeconds(999) === BIONIC_MICROCHIP_MAX_BEDTIME_SECONDS_PER_CYCLE
  && normalizeBionicMicrochipBedtimeSeconds(Number.NaN) === 0);
check('0 秒不生成微芯片端口', chipRate(0) == null);
check('150 秒 = 1 枚/周期 = 5kg/周期',
  bionicMicrochipsPerCycle(150) === 1 && near(chipRate(150), 5000 / 600));
check('600 秒 = 4 枚/周期 = 20kg/周期',
  bionicMicrochipsPerCycle(600) === 4 && near(chipRate(600), 20_000 / 600));
check('质量流公式等于 S/18 g/s', [25, 150, 375, 600].every((seconds) =>
  near(bionicMicrochipRateGs(seconds), seconds / 18)));

const withoutChip = bionicPorts({ ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 0 });
const withChip = bionicPorts({ ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 150 });
check('自产芯片不增加任何输入', JSON.stringify(withChip.inputs) === JSON.stringify(withoutChip.inputs));
check('自产芯片不改变润滑与空电源输出',
  JSON.stringify(withChip.outputs.filter((port) => port.materialId !== 'PowerStationTools'))
  === JSON.stringify(withoutChip.outputs));
check('芯片产率与电池、耗电档和润滑配置无关', [
  { battery: 'metal' as const, power: 'vampire', lubricated: false },
  { battery: 'uranium' as const, power: 'analog', lubricated: true, lubricant: 'LubricationStick' as const },
].every((patch) => near(chipRate(150, patch), 5000 / 600)));

console.log(fails === 0 ? '\n仿生人自产微芯片纯函数全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
