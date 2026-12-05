import type { CritterConfig } from '../types';
import {
  averageHappiness,
  averageHappinessEffect,
  happinessCycleUseAllowedFraction,
  happinessTimeFraction,
  normalizedHappinessSegments,
} from './critterHappinessCycle';

let fails = 0;
function check(name: string, got: number, want: number, eps = 0.001) {
  const ok = Math.abs(got - want) <= eps;
  if (!ok) fails++;
  console.log(`${ok ? '✅' : '❌'} ${name}: got ${got} want ${want}`);
}

const base = {
  happinessMode: 'cycle',
  happiness: 4,
  happinessCycle: {
    schemaVersion: 1,
    segments: [
      { id: 'happy', durationSeconds: 300, happiness: 4, label: '打扮后' },
      { id: 'glum', durationSeconds: 300, happiness: -1, label: '郁闷' },
    ],
  },
} satisfies Pick<CritterConfig, 'happinessMode' | 'happinessCycle' | 'happiness'>;

check('两段等长时平均幸福度', averageHappiness(base), 1.5);
check('逐段积分代谢而非对平均幸福度套阈值',
  averageHappinessEffect(base, (happiness) => happiness <= -1 ? 0.2 : 1),
  0.6);
check('快乐时间占比', happinessTimeFraction(base, (happiness) => happiness >= 1), 0.5);
check('无效零时长区间会被忽略', normalizedHappinessSegments({
  ...base,
  happinessCycle: {
    schemaVersion: 1,
    segments: [{ id: 'zero', durationSeconds: 0, happiness: -20 }, ...base.happinessCycle.segments],
  },
}).length, 2);
check('变化区间幸福度上限为 +10', normalizedHappinessSegments({
  ...base,
  happinessCycle: { schemaVersion: 1, segments: [{ id: 'high', durationSeconds: 1, happiness: 99 }] },
})[0]?.happiness ?? 0, 10);
check('变化区间幸福度下限为 -10', normalizedHappinessSegments({
  ...base,
  happinessCycle: { schemaVersion: 1, segments: [{ id: 'low', durationSeconds: 1, happiness: -99 }] },
})[0]?.happiness ?? 0, -10);
check('旧配置缺省为固定幸福度', averageHappiness({ happiness: -3 }), -3);
check('全局梳理已开启但未细分区间时默认全时段可用', happinessCycleUseAllowedFraction({
  ...base,
  tame: true,
  happyMods: { groomed: true },
}, 'groomed'), 1);
check('配置区间后按允许梳理的时长占比计算', happinessCycleUseAllowedFraction({
  ...base,
  tame: true,
  happyMods: { groomed: true },
  happinessCycle: {
    schemaVersion: 1,
    segments: [
      { id: 'allowed', durationSeconds: 150, happiness: 4, allowedUses: { groomed: true } },
      { id: 'blocked', durationSeconds: 450, happiness: -1, allowedUses: { groomed: false } },
    ],
  },
}, 'groomed'), 0.25);
check('全局未开启时即使区间残留允许记录也不可使用', happinessCycleUseAllowedFraction({
  ...base,
  tame: true,
  happyMods: { groomed: false },
  happinessCycle: {
    schemaVersion: 1,
    segments: [{ id: 'stale', durationSeconds: 600, happiness: 4, allowedUses: { groomed: true } }],
  },
}, 'groomed'), 0);

if (fails) {
  console.error(`\n${fails} happiness cycle check(s) failed.`);
  process.exit(1);
}
console.log('\n✅ Happiness cycle checks passed.');
