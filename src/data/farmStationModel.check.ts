// 农业站/微肥数据回归：node --import tsx src/data/farmStationModel.check.ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  flowDisplayValue,
  flowToGs,
  flowUnitOf,
  iconUrl,
  transitionsTo,
} from './database';
import {
  FARM_STATION_BASE_CRAFT_SECONDS,
  FARM_STATION_ENTITY_ID,
  FARM_STATION_FERTILIZER_MATERIAL_ID,
  FARM_STATION_LIGHT_BONUS,
  FARM_STATION_MACHINERY_BONUS_PER_POINT,
  FARM_STATION_PROCESS_ID,
  farmStationPorts,
  farmStationStats,
} from './farmStationModel';
import { catalogCountedItemMassKg } from './itemUnitModel';
import {
  fixedItemPrimaryElementId,
  isItemPhaseMaterial,
  itemPrimaryElementSpecs,
} from './itemPhaseModel';
import { processById, processesConsuming, processesProducing } from './processes';
import {
  FARM_STATION_TOOLS_MASS_KG,
  FARM_STATION_TOOLS_MATERIAL_ID,
} from './specialMaterials';

let failures = 0;
const check = (label: string, condition: boolean, detail: unknown = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail === '' ? '' : ` ${String(detail)}`}`);
};
const near = (actual: number | null | undefined, expected: number, tolerance = 1e-9): boolean => (
  typeof actual === 'number'
  && Number.isFinite(actual)
  && Math.abs(actual - expected) <= tolerance
);
const rateOf = (
  ports: readonly { materialId: string; rate: number }[],
  materialId: string,
): number | undefined => ports.find((port) => port.materialId === materialId)?.rate;

const baseRateGs = FARM_STATION_TOOLS_MASS_KG * 1000 / FARM_STATION_BASE_CRAFT_SECONDS;
const base = farmStationStats({ makerMachinery: 0, makerLit: false });
check('M0 无光：15s 制作 1 份微肥',
  near(base.workSpeed, 1)
  && near(base.craftSeconds, 15)
  && near(base.itemsPerCycle, 40));
check('M0 无光：肥料输入与微肥输出同为 333.333g/s',
  near(base.inputRateGs, baseRateGs)
  && near(base.outputRateGs, baseRateGs));

const fastMultiplier = 1
  + 10 * FARM_STATION_MACHINERY_BONUS_PER_POINT
  + FARM_STATION_LIGHT_BONUS;
const fast = farmStationStats({ makerMachinery: 10, makerLit: true });
check('M10 有光：机械 +100% 与光照 +15% 加法叠加为 2.15 倍',
  near(fastMultiplier, 2.15)
  && near(fast.workSpeed, 2.15)
  && near(fast.craftSeconds, 15 / 2.15));
check('M10 有光：86 份/周期，输入输出速率同步放大 2.15 倍',
  near(fast.itemsPerCycle, 86)
  && near(fast.inputRateGs, baseRateGs * 2.15)
  && near(fast.outputRateGs, baseRateGs * 2.15));

check('微肥为 5kg/份的 UnitMass 计件物品',
  FARM_STATION_TOOLS_MASS_KG === 5
  && catalogCountedItemMassKg(FARM_STATION_TOOLS_MATERIAL_ID) === 5
  && flowUnitOf(FARM_STATION_TOOLS_MATERIAL_ID) === 'count');
check('微肥质量流按 5kg/份换算为件数',
  flowDisplayValue(FARM_STATION_TOOLS_MATERIAL_ID, base.outputRateGs) === 40
  && near(flowToGs(FARM_STATION_TOOLS_MATERIAL_ID, 1), 5000 / 600));
check('微肥使用独立游戏图标而不是肥料图标',
  iconUrl(FARM_STATION_TOOLS_MATERIAL_ID) === '/oni-icons/FarmStationTools.png'
  && iconUrl(FARM_STATION_TOOLS_MATERIAL_ID) !== '/oni-icons/Fertilizer.png'
  && existsSync(join(process.cwd(), 'public', iconUrl(FARM_STATION_TOOLS_MATERIAL_ID))));

const basePorts = farmStationPorts({ makerMachinery: 0, makerLit: false });
const fastPorts = farmStationPorts({ makerMachinery: 10, makerLit: true });
check('农业站端口严格为肥料 -> 微肥，且默认与加速速率正确',
  basePorts.inputs.length === 1
  && basePorts.outputs.length === 1
  && near(rateOf(basePorts.inputs, FARM_STATION_FERTILIZER_MATERIAL_ID), baseRateGs)
  && near(rateOf(basePorts.outputs, FARM_STATION_TOOLS_MATERIAL_ID), baseRateGs)
  && near(rateOf(fastPorts.inputs, FARM_STATION_FERTILIZER_MATERIAL_ID), baseRateGs * 2.15)
  && near(rateOf(fastPorts.outputs, FARM_STATION_TOOLS_MATERIAL_ID), baseRateGs * 2.15));

const stationProcess = processById.get(FARM_STATION_PROCESS_ID);
check('农业站微肥制作过程已注册',
  stationProcess?.entityId === FARM_STATION_ENTITY_ID
  && stationProcess.kind === 'building'
  && stationProcess.continuous === true
  && stationProcess.unitLabel === '台');
check('注册过程的单一输入/输出保持 M0 无光基础端口',
  stationProcess?.inputs.length === 1
  && stationProcess.outputs.length === 1
  && near(rateOf(stationProcess.inputs, FARM_STATION_FERTILIZER_MATERIAL_ID), baseRateGs)
  && near(rateOf(stationProcess.outputs, FARM_STATION_TOOLS_MATERIAL_ID), baseRateGs));
check('物质来源/去向索引可发现农业站过程',
  processesConsuming(FARM_STATION_FERTILIZER_MATERIAL_ID)
    .some((candidate) => candidate.id === FARM_STATION_PROCESS_ID)
  && processesProducing(FARM_STATION_TOOLS_MATERIAL_ID)
    .some((candidate) => candidate.id === FARM_STATION_PROCESS_ID));

const toolSpecs = itemPrimaryElementSpecs(FARM_STATION_TOOLS_MATERIAL_ID);
check('微肥的 Prefab 主要元素是遗传生物软泥，不是制作原料肥料',
  toolSpecs.length === 1
  && toolSpecs[0]?.primaryElementId === 'Creature'
  && toolSpecs[0]?.source === 'prefab'
  && fixedItemPrimaryElementId(FARM_STATION_TOOLS_MATERIAL_ID) === 'Creature'
  && isItemPhaseMaterial(FARM_STATION_TOOLS_MATERIAL_ID));

const transitions = transitionsTo(FARM_STATION_TOOLS_MATERIAL_ID);
check('Creature 的 10000K 自身目标是 no-op，微肥不生成假 125°C→泥土相变',
  transitions.length === 0
  && !processById.has(`t:${FARM_STATION_TOOLS_MATERIAL_ID}>Dirt`));

console.log(failures === 0 ? '\n农业站/微肥 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
