import { activeExternalFlowDirection, visibleMaterialInterfaceDirections } from '../../materialInterfaces';
import { normalizeTransportData } from '../../transportGraph';

let failures = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};

check('定向自动输入在确有外部缺口时显示',
  activeExternalFlowDirection({ mode: 'balance', dir: 'in' }, -25) === 'in');
check('定向自动输入被上游完全满足后不显示输入 −0',
  activeExternalFlowDirection({ mode: 'balance', dir: 'in' }, -1e-6) === null);
check('已精确核验的微量外补按实际方向显示',
  activeExternalFlowDirection({ mode: 'balance', dir: 'out' }, -1e-18, -1e-18) === 'in');
check('已精确核验的微量盈余按实际方向显示',
  activeExternalFlowDirection({ mode: 'balance', dir: 'in' }, 1e-18, 1e-18) === 'out');
check('核验值不匹配、非断点或精确为零时不放大显示',
  activeExternalFlowDirection({ mode: 'balance', dir: 'out' }, -1e-18, -2e-18) === null
    && activeExternalFlowDirection(undefined, -1e-18, -1e-18) === null
    && activeExternalFlowDirection({ mode: 'balance', dir: 'in' }, 0, 0) === null);
check('定向自动输出在确有外部盈余时显示',
  activeExternalFlowDirection({ mode: 'balance', dir: 'out' }, 25) === 'out');
check('严格无解后获准反向兜底的平衡断点按实际账本显示',
  activeExternalFlowDirection({ mode: 'balance', dir: 'out' }, -25) === 'in');
check('内部既产又耗且自动口净流量为零时不公开接口', (() => {
  const io = visibleMaterialInterfaceDirections({ mode: 'balance', dir: 'in' }, 0, true, true);
  return !io.input && !io.output;
})());
check('内部既产又耗的自动口接到外部真实节点后即使净流量为零也保留连线', (() => {
  const io = visibleMaterialInterfaceDirections({ mode: 'balance', dir: 'in' }, 0, true, true, true);
  return io.input && !io.output;
})());
check('剪刀拆出的折叠输入端在净流量为零时仍保留', (() => {
  const io = visibleMaterialInterfaceDirections({ mode: 'balance', dir: 'in' }, 0, true, true, false, 'input');
  return io.input && !io.output;
})());
check('内部闭合池确有外部缺口时公开同方向输入', (() => {
  const io = visibleMaterialInterfaceDirections({ mode: 'balance', dir: 'in' }, -25, true, true);
  return io.input && !io.output;
})());
check('没有外部缺口的单向叶子仍按子图拓扑公开', (() => {
  const input = visibleMaterialInterfaceDirections(undefined, 0, false, true);
  const output = visibleMaterialInterfaceDirections(undefined, 0, true, false);
  return input.input && !input.output && !output.input && output.output;
})());
for (const role of ['deposit', 'withdraw'] as const) {
  check(`旧运输 ${role} 保留独立方向，不凭角色制造折叠外部接口`, (() => {
    const data = normalizeTransportData({ kind: 'material', materialId: 'Water',
      externalPort: { mode: 'pool', role, pool: 'A' } });
    const io = visibleMaterialInterfaceDirections(data.externalPort, 0, true, true);
    return data.transport?.channel === 'A' && data.transport.role === role && data.externalPort == null
      && activeExternalFlowDirection(data.externalPort, 0) === null && !io.input && !io.output;
  })());
}

check('有向运输节点仍可另设真正的本地外部输入', (() => {
  const data = normalizeTransportData({ kind: 'material', materialId: 'Water', transport: { channel: 'A', role: 'withdraw' },
    externalPort: { mode: 'balance', dir: 'in' } });
  const io = visibleMaterialInterfaceDirections(data.externalPort, -25, true, true);
  return data.transport?.channel === 'A' && data.transport.role === 'withdraw'
    && activeExternalFlowDirection(data.externalPort, -25) === 'in'
    && io.input && !io.output;
})());

if (failures > 0) {
  console.error(`\n${failures} 项失败 ❌`);
  process.exit(1);
}
