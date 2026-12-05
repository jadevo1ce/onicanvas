import {
  normalizedPortPercentage,
  normalizedRatioBasisForMaterial,
  portsShareNormalizedRatioBasis,
  processPortCoefficientLabel,
} from './edgeDisplayPolicy';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

check('普通物质使用统一质量流比例基准',
  normalizedRatioBasisForMaterial('Water') === 'g/second/process'
  && normalizedRatioBasisForMaterial('Fallout') === 'g/second/process');
check('Heat 与 Power 不具备无单位物质比例基准',
  normalizedRatioBasisForMaterial('Heat') == null
  && normalizedRatioBasisForMaterial('Power') == null);
check('同量纲物质端口可以计算组成比例',
  portsShareNormalizedRatioBasis(['Water', 'Oxygen', 'Fallout']));
check('Heat 与物质混合输出不能计算组成比例',
  !portsShareNormalizedRatioBasis(['Heat', 'Fallout']));
check('Power 与物质混合输出不能计算组成比例',
  !portsShareNormalizedRatioBasis(['Power', 'Water']));
check('有台数的过程统一显示每台真实流量',
  processPortCoefficientLabel('Water', 1000, { unitLabel: '台' }) === '600 kg/周期·台'
  && processPortCoefficientLabel('Oxygen', 888, { unitLabel: '台' }) === '532.8 kg/周期·台');
check('动物、植物与人物直接沿用过程规模单位',
  processPortCoefficientLabel('Dirt', 100 / 3, { unitLabel: '只' }) === '20 kg/周期·只'
  && processPortCoefficientLabel('Water', 10, { unitLabel: '株' }) === '6 kg/周期·株'
  && processPortCoefficientLabel('ContaminatedOxygen', 2, { unitLabel: '人' }) === '1.2 kg/周期·人');
check('服务过程使用每人次账本而非周期乘人次',
  processPortCoefficientLabel('Water', 25 / 3, {
    unitLabel: '人次',
    scaleBasis: 'service-visits-per-cycle',
  }) === '5 kg/人次');
check('无规模过程不伪造系数单位',
  processPortCoefficientLabel('Water', 1, { unitLabel: '' }) == null);
check('归一化转化统一显示百分比且保留 100%',
  normalizedPortPercentage(1) === '100%'
  && normalizedPortPercentage(0.888) === '88.8%'
  && normalizedPortPercentage(2, 3) === '66.67%');

if (failures > 0) process.exit(1);
console.log('\n边展示量纲策略检查全部通过 ✅');
