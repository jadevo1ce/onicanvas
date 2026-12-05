import { materialPlacementIntents } from './calculation/capabilities/materialCapabilities';
import { i18n, initializeI18n } from './i18n';
import { useStore } from './store';
import type { MaterialNodeData, ProcessNodeData } from './types';

const HAN_TEXT = /[\u3400-\u9fff\uf900-\ufaff]/;
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`, condition ? '' : detail ?? '');
  if (!condition) failures += 1;
};

await initializeI18n();
await i18n.changeLanguage('en');
useStore.setState({ nodes: [], edges: [], notice: null, solveDirty: false });

const driverId = useStore.getState().addTestDriverNode({ x: 0, y: 0 });
const created = useStore.getState().nodes;
const driver = created.find((node) => node.id === driverId && node.data.kind === 'process');
const materialNames = created
  .filter((node) => node.data.kind === 'material')
  .map((node) => (node.data as MaterialNodeData).testMaterial?.name ?? '');
const driverName = driver?.data.kind === 'process'
  ? (driver.data as ProcessNodeData).testDriver?.name
  : undefined;
check('英文模式新建测试驱动与物质默认名不含中文',
  driverName === 'Test Driver 1'
  && materialNames.includes('Input Material')
  && materialNames.includes('Output Material')
  && !HAN_TEXT.test([driverName, ...materialNames].join(' ')),
  { driverName, materialNames });

const foodIntent = materialPlacementIntents('Burger', 'input')
  .find((intent) => intent.capabilityId === 'food:Burger');
if (foodIntent) {
  useStore.getState().addMaterialPlacementIntent('missing-material', foodIntent);
  const placementNotice = useStore.getState().notice ?? '';
  check('Provider capability 放置失败动态通知为英文',
    placementNotice === 'The selected capability does not match the current material. No node was created.'
    && !HAN_TEXT.test(placementNotice),
    placementNotice);

  useStore.getState().applyMaterialPlacementIntentToNode('missing-material', 'missing-driver', foodIntent);
  const applicationNotice = useStore.getState().notice ?? '';
  check('Provider capability 应用失败动态通知为英文',
    applicationNotice === 'The current material node no longer exists'
    && !HAN_TEXT.test(applicationNotice),
    applicationNotice);
} else {
  check('Frost Burger capability 样本存在', false);
}

await i18n.changeLanguage('zh-CN');
if (failures > 0) process.exitCode = 1;
else console.log('\nStore 动态可见文本英文覆盖检查全部通过 ✅');
