import type { DuplicantPajamaDreamingConfig } from '../types';

export const DREAM_JOURNAL_ID = 'DreamJournal';
export const DREAM_SECONDS_PER_SCHEDULE_BLOCK = 25;
export const DREAM_SECONDS_PER_JOURNAL = 300;
export const DREAM_BLOCKS_PER_JOURNAL = DREAM_SECONDS_PER_JOURNAL / DREAM_SECONDS_PER_SCHEDULE_BLOCK;
export const MAX_SLEEP_BLOCKS_PER_CYCLE = 24;

export const DEFAULT_PAJAMA_DREAMING_CONFIG: Readonly<Required<DuplicantPajamaDreamingConfig>> = Object.freeze({
  enabled: false,
  sleepBlocksPerCycle: 21,
});

export function normalizePajamaDreamingConfig(
  config?: DuplicantPajamaDreamingConfig,
): Required<DuplicantPajamaDreamingConfig> {
  const rawBlocks = Number(config?.sleepBlocksPerCycle);
  const sleepBlocksPerCycle = Number.isFinite(rawBlocks)
    ? Math.min(MAX_SLEEP_BLOCKS_PER_CYCLE, Math.max(0, Math.round(rawBlocks)))
    : DEFAULT_PAJAMA_DREAMING_CONFIG.sleepBlocksPerCycle;
  return {
    enabled: config?.enabled === true,
    sleepBlocksPerCycle,
  };
}

export function pajamaDreamJournalStats(config?: DuplicantPajamaDreamingConfig): Readonly<{
  config: Required<DuplicantPajamaDreamingConfig>;
  scheduledDreamSecondsPerCycle: number;
  scheduledJournalsPerCycle: number;
  journalsPerCycle: number;
  rateGs: number;
}> {
  const normalized = normalizePajamaDreamingConfig(config);
  const scheduledDreamSecondsPerCycle = normalized.sleepBlocksPerCycle * DREAM_SECONDS_PER_SCHEDULE_BLOCK;
  const scheduledJournalsPerCycle = scheduledDreamSecondsPerCycle / DREAM_SECONDS_PER_JOURNAL;
  const journalsPerCycle = normalized.enabled ? scheduledJournalsPerCycle : 0;
  return Object.freeze({
    config: normalized,
    scheduledDreamSecondsPerCycle,
    scheduledJournalsPerCycle,
    journalsPerCycle,
    // 梦境日志为 1 kg/份 UnitMass；求解器内部仍以物理质量流 g/s 保存。
    rateGs: journalsPerCycle * (1000 / 600),
  });
}
