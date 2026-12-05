import type { ProcessNodeData, RobotEnergyConfig } from '../types';
import { isRobotEnergyProcess, robotEnergyStats } from '../data/robotEnergyModel';
import { officialGameName } from '../i18n/game';
import { runtimeT } from '../i18n/runtime';
import { statusAnnotation } from './helpers';
import { bindGraphAnnotations, type GraphAnnotation, type GraphFieldBinding } from './types';

export const ROBOT_ENERGY_GRAPH_COVERAGE = {
  utilization: bindGraphAnnotations('robot-energy.utilization'),
  battery: bindGraphAnnotations('robot-energy.battery'),
} satisfies Record<keyof RobotEnergyConfig, GraphFieldBinding>;

export function robotEnergyAnnotations(data: ProcessNodeData): GraphAnnotation[] {
  if (!isRobotEnergyProcess(data.processId)) return [];
  const stats = robotEnergyStats(data.processId, data.robotEnergy);
  const items: GraphAnnotation[] = [statusAnnotation({
    id: 'robot-energy.utilization', section: 'setting', order: 10,
    label: runtimeT('annotations', stats.isFlydo ? 'robotEnergy.powered' : 'robotEnergy.standardDayNight',
      stats.isFlydo ? '通电：{{percent}}%' : '标准昼夜估算',
      { percent: Math.round(stats.config.utilization * 10000) / 100 }),
  })];
  if (stats.isFlydo) items.push(statusAnnotation({
    id: 'robot-energy.battery', section: 'setting', order: 11,
    label: officialGameName(stats.battery.materialId) ?? stats.battery.materialId,
  }));
  return items;
}
