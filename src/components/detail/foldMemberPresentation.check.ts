import { processes } from '../../data/processes';
import type { ProcessNodeData } from '../../types';
import { localizedFoldMemberName } from './foldMemberPresentation';
import { readFileSync } from 'node:fs';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `: ${JSON.stringify(detail)}`}`);
};
const data = (processId: string): ProcessNodeData => ({ kind: 'process', processId });

const waterToSteam = processes.find((process) => process.id === 't:Water>Steam');
check('英文相变名称由稳定物质端口重建',
  localizedFoldMemberName(data('t:Water>Steam'), waterToSteam, 'en') === 'Water → Steam');
check('中文相变名称保持目录默认名称',
  localizedFoldMemberName(data('t:Water>Steam'), waterToSteam, 'zh-CN') === '水 → 蒸汽');

const aquatuner = processes.find((process) => process.id === 'b:LiquidConditioner#heatTransfer');
check('普通建筑继续使用官方英文实体名',
  localizedFoldMemberName(data(aquatuner?.id ?? ''), aquatuner, 'en') === 'Thermo Aquatuner');

const customName = '我的自定义热交换';
const customData: ProcessNodeData = {
  kind: 'process',
  processId: 'test:custom-driver',
  testDriver: { schemaVersion: 1, name: customName, discrete: false, ports: [] },
};
check('英文模式不翻译用户自定义内部节点名',
  localizedFoldMemberName(customData, undefined, 'en') === customName);

const han = /[\u3400-\u9fff\uf900-\ufaff]/u;
const unresolvedTransitions = processes
  .filter((process) => process.kind === 'transition')
  .map((process) => ({
    id: process.id,
    name: localizedFoldMemberName(data(process.id), process, 'en'),
  }))
  .filter(({ name }) => han.test(name));
check(`全部 ${processes.filter((process) => process.kind === 'transition').length} 个相变默认名称均可英文化`,
  unresolvedTransitions.length === 0, unresolvedTransitions.slice(0, 10));

const panelSource = readFileSync(new URL('./FoldPanel.tsx', import.meta.url), 'utf8');
const foldNodeSource = readFileSync(new URL('../nodes/FoldNode.tsx', import.meta.url), 'utf8');
check('内部卡片可见名称、图片替代文本、title 与 aria 使用同一解析结果',
  panelSource.includes('name: localizedFoldMemberName(pd, proc, locale)')
    && panelSource.includes('title={driver.name}')
    && panelSource.includes('iconAlt={driver.name}')
    && panelSource.includes('buttonProps={{ title: driver.name }}')
    && panelSource.includes('name: driver.name'));
check('折叠画布摘要与详情面板共用内部节点名称解析器',
  foldNodeSource.includes('name: localizedFoldMemberName(pd, proc, locale)'));

console.log(failures === 0 ? '\n折叠内部节点名称本地化全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
