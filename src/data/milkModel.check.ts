// 挤奶模型回归：npx tsx src/data/milkModel.check.ts
// 校验 MILKABLE + critterPorts 产奶：卡路里型(海牛/鱿)满覆盖产物 = capacity/4，长期覆盖按 min(1,μ/0.9)；
// 海马(繁殖力型)保留 1 蛋、余下繁殖力转卵浆、老年(>90%寿命)停挤。
import { critterPorts, MILKABLE, DEFAULT_CRITTER_CONFIG, breedMul, type CritterConfig } from './critterModel';

let fails = 0;
function check(name: string, got: number, want: number, eps = 0.5) {
  const ok = Math.abs(got - want) <= eps;
  if (!ok) fails++;
  console.log(`${ok ? '✅' : '❌'} ${name}: got ${Math.round(got * 100) / 100} want ${want}`);
}
const KGC = 1000 / 600; // kg/周期 → g/s
const cfg = (o: Partial<CritterConfig>): CritterConfig => ({ ...DEFAULT_CRITTER_CONFIG, ...o });
const kgCycle = (p: { materialId: string; rate: number }[], id: string) => (p.find((x) => x.materialId === id)?.rate ?? 0) / KGC;

// ── 卡路里型(海牛×2/鱿)：喂饱 → 固定净产 = capacity/4，与蛋无关 ──────────────
check('Moo 挤奶 → 咸乳 50 kg/周期', kgCycle(critterPorts('Moo', cfg({ milked: true })).outputs, 'Milk'), 50, 0.01);
check('DieselMoo 挤奶 → 生物柴油 200', kgCycle(critterPorts('DieselMoo', cfg({ milked: true })).outputs, 'RefinedLipid'), 200, 0.01);
check('Squid 挤奶 → 鱿鱼墨汁 50', kgCycle(critterPorts('Squid', cfg({ milked: true })).outputs, 'Ink'), 50, 0.01);
check('Moo 不挤 → 无咸乳', kgCycle(critterPorts('Moo', cfg({})).outputs, 'Milk'), 0, 0.001);
check('Moo 不喂 → 无奶(卡路里靠吃)', kgCycle(critterPorts('Moo', cfg({ milked: true, fed: false })).outputs, 'Milk'), 0, 0.001);
check('郁闷 Moo 按 μ0.2/0.9 折算咸乳', kgCycle(critterPorts('Moo', cfg({ milked: true, happiness: -1 })).outputs, 'Milk'), 50 * 0.2 / 0.9, 0.01);
check('野生 Moo 按 μ0.25/0.9 折算咸乳', kgCycle(critterPorts('Moo', cfg({ milked: true, tame: false })).outputs, 'Milk'), 50 * 0.25 / 0.9, 0.01);
check('郁闷 DieselMoo 共用 μ 覆盖公式', kgCycle(critterPorts('DieselMoo', cfg({ milked: true, happiness: -1 })).outputs, 'RefinedLipid'), 200 * 0.2 / 0.9, 0.01);
check('郁闷 Squid 共用 μ 覆盖公式', kgCycle(critterPorts('Squid', cfg({ milked: true, happiness: -1 })).outputs, 'Ink'), 50 * 0.2 / 0.9, 0.01);

// ── 海马(繁殖力型)：默认 happy=4 → R=10, interval=60/10=6, breedWindow≈95, 老年窗口 10 ──
//  fElderly=10/6=1.667 (>1 → 老年自己够 1 蛋还有余)；fMilk=85/6=14.167 全转卵浆；
//  卵浆 = 14.167 × (100/0.5=200kg) / 95周期 ≈ 29.8 kg/周期；净余蛋 = (1.667−1)/95 > 0。
check('R 驯化 h=4 = 10(确认前提)', breedMul(true, 4), 10, 0.001);
{
  const p = critterPorts('SeaHorse', cfg({ milked: true }));
  check('海马挤奶 → 卵浆 ≈29.8 kg/周期', kgCycle(p.outputs, 'FishMilk'), 29.8, 1);
  check('海马挤奶 仍出余蛋(维持种群+老年余蛋)', kgCycle(p.outputs, 'SeaHorseEgg') > 1e-6 ? 1 : 0, 1, 0.001);
}
// 不快乐(幸福<1) / 野生 → requiresHappy + 非野生,不可挤
check('海马不快乐(h=0) → 无卵浆', kgCycle(critterPorts('SeaHorse', cfg({ milked: true, happiness: 0, happyMods: {} })).outputs, 'FishMilk'), 0, 0.001);
check('海马野生 → 无卵浆', kgCycle(critterPorts('SeaHorse', cfg({ milked: true, tame: false })).outputs, 'FishMilk'), 0, 0.001);
check('海马不挤 → 无卵浆(蛋照常)', kgCycle(critterPorts('SeaHorse', cfg({})).outputs, 'FishMilk'), 0, 0.001);

// 海马挤奶把繁殖力从蛋转走 → 净余蛋应远少于不挤时
{
  const milked = kgCycle(critterPorts('SeaHorse', cfg({ milked: true })).outputs, 'SeaHorseEgg');
  const normal = kgCycle(critterPorts('SeaHorse', cfg({})).outputs, 'SeaHorseEgg');
  check('海马:挤奶后余蛋 < 不挤(繁殖力被卵浆抢)', normal > milked ? 1 : 0, 1, 0.001);
}

// MILKABLE 表完整性
check('MILKABLE 含 4 物种', Object.keys(MILKABLE).length, 4, 0.001);

console.log(fails === 0 ? '\n🎉 挤奶模型全部通过' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
