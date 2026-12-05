import type { AppNode } from '../store';
import type { ItemMaterialBinding, MaterialNodeData } from '../types';
import {
  defaultLogisticsChannelForRole,
  logisticsChannelUsageOf,
} from './logisticsChannelSelection';

const RED = '#e85f5c';
const ORANGE = '#f08a35';
const BLUE = '#3f8fd8';
const channels = [RED, ORANGE, BLUE];

let failures = 0;
const check = (label: string, condition: boolean) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`);
  if (!condition) failures++;
};

const material = (
  id: string,
  materialId: string,
  channel?: string,
  role?: 'deposit' | 'withdraw',
  itemMaterial?: ItemMaterialBinding,
): AppNode => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: {
    kind: 'material', materialId, itemMaterial,
    ...(channel ? { transport: { channel, role } } : {}),
  } satisfies MaterialNodeData,
});

const fallbackUsage = logisticsChannelUsageOf([
  material('red-deposit', 'Dirt', RED, 'deposit'),
]);
check('没有同物质反向端点时沿用原逻辑，选择同方向使用更少的颜色',
  defaultLogisticsChannelForRole('Water', undefined, 'deposit', channels, fallbackUsage) === ORANGE);

const depositUsage = logisticsChannelUsageOf([
  material('water-withdraw', 'Water', RED, 'withdraw'),
  material('red-deposit-a', 'Dirt', RED, 'deposit'),
  material('red-deposit-b', 'Oxygen', RED, 'deposit'),
]);
check('新增送入端优先跟随同物质取出端颜色，不受全局同方向数量影响',
  defaultLogisticsChannelForRole('Water', undefined, 'deposit', channels, depositUsage) === RED);

const withdrawUsage = logisticsChannelUsageOf([
  material('water-deposit', 'Water', BLUE, 'deposit'),
  material('other-deposit', 'Oxygen', RED, 'deposit'),
  material('blue-withdraw', 'Dirt', BLUE, 'withdraw'),
]);
check('新增取出端同样优先跟随同物质送入端颜色',
  defaultLogisticsChannelForRole('Water', undefined, 'withdraw', channels, withdrawUsage) === BLUE);

const aluminum: ItemMaterialBinding = { primaryElementId: 'Aluminum', source: 'manual' };
const copper: ItemMaterialBinding = { primaryElementId: 'Copper', source: 'manual' };
const itemUsage = logisticsChannelUsageOf([
  material('copper-withdraw', 'PowerStationTools', RED, 'withdraw', copper),
  material('red-deposit', 'Dirt', RED, 'deposit'),
]);
check('同物品但主要元素不同不视为对应物质',
  defaultLogisticsChannelForRole('PowerStationTools', aluminum, 'deposit', channels, itemUsage) === ORANGE);

const sameItemUsage = logisticsChannelUsageOf([
  material('aluminum-withdraw', 'PowerStationTools', BLUE, 'withdraw', { ...aluminum, source: 'recipe' }),
]);
check('主要元素相同的物品不因绑定来源不同而错过配对颜色',
  defaultLogisticsChannelForRole('PowerStationTools', aluminum, 'deposit', channels, sameItemUsage) === BLUE);

if (failures) process.exit(1);
console.log('\n运输连接默认颜色回归全部通过 ✅');
