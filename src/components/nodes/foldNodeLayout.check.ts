import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./FoldNode.tsx', import.meta.url), 'utf8');
let failures = 0;

const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('折叠卡按内部驱动组织，并且每行最多两个驱动',
  source.includes('Math.min(2, Math.max(1, drivers.length))')
    && source.includes('repeat(${driverColumns}, max-content)'));
check('驱动按内容收缩，两个驱动仍受紧凑最大宽度限制',
  source.includes('grid w-fit max-w-[324px] auto-rows-auto gap-x-2 gap-y-1')
    && source.includes('flex min-h-[60px] w-fit max-w-[158px] items-center gap-1.5'));
check('每个驱动保留身份区与整组 Tag 区',
  source.includes('flex w-[64px] min-w-0 shrink-0 flex-col items-center justify-center')
    && source.includes('flex w-fit max-w-[88px] min-w-0 items-center justify-center overflow-hidden')
    && source.includes('<StatusList items={statuses} />'));
check('奇数个驱动的最后一项跨两列居中，避免右侧空洞',
  source.includes('drivers.length % 2 === 1 && index === drivers.length - 1')
    && source.includes("'col-span-2 justify-self-center'"));
check('折叠卡不重复显示内部驱动的辅助图标',
  !source.includes('<VisualStrip'));
check('详情开关隐藏的内部节点不会出现在折叠卡片摘要，但仍留在子图计算中',
  source.includes('foldProcessMembers(d, id)')
    && source.includes('.filter((member) => member.canvasVisible)')
    && source.includes('powerSummaryForNodes(subgraphNodes, solvedProcesses)'));

console.log(failures === 0 ? '\n折叠节点布局 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
