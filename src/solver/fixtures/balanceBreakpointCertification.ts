import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, TestDriverPort } from '../../types';
import { TEST_DRIVER_PROCESS_ID, testMaterialIdForNode } from '../../data/testNodes';

export function anonymousCanvasBuilder() {
  const nodes: Node<AppNodeData>[] = [];
  const edges: Edge[] = [];
  const addMaterial = (id: string, breakpoint = false, mustUse = false) => {
    nodes.push({
      id,
      type: 'material',
      position: { x: 0, y: 0 },
      data: {
        kind: 'material',
        materialId: testMaterialIdForNode(id),
        testMaterial: { schemaVersion: 1, name: id },
        ...(mustUse ? { surplusPolicy: 'all' as const } : {}),
        ...(breakpoint ? { externalPort: { mode: 'balance' as const, dir: 'out' as const } } : {}),
      },
    });
  };
  const addDriver = (
    id: string,
    rates: Record<string, number>,
    options: { fixed?: boolean; discrete?: boolean } = {},
  ) => {
    const entries = Object.entries(rates);
    const ports: TestDriverPort[] = entries.map(([, rate], index) => ({
      id: `${id}:port:${index}`,
      direction: rate < 0 ? 'input' : 'output',
      amount: Math.abs(rate) * 0.6, // g/s → kg/周期，使用公开的测试驱动配置。
    }));
    nodes.push({
      id,
      type: 'process',
      position: { x: 0, y: 0 },
      data: {
        kind: 'process',
        processId: TEST_DRIVER_PROCESS_ID,
        ...(options.fixed ? { count: 1, pinned: true } : {}),
        testDriver: {
          schemaVersion: 1,
          name: id,
          discrete: options.discrete === true,
          ports,
        },
      },
    });
    entries.forEach(([material, rate], index) => edges.push({
      id: `${id}:edge:${index}`,
      source: rate < 0 ? material : id,
      target: rate < 0 ? id : material,
      type: 'rate',
      data: {
        testPort: { id: ports[index].id },
        rate: Math.abs(rate),
        continuous: true,
      },
    }));
  };

  return {
    addMaterial,
    addDriver,
    document: () => ({ format: 'oni-canvas' as const, version: 7, nodes, edges }),
  };
}

/**
 * 匿名的认证压力图，不含用户画布、节点身份或布局。
 * 一个固定源供给多条串行链，因此它们属于同一求解分量。
 * 每路 Raw=1000，Route 每份消费 100、产出 Cut=100，整数 Route 必须为 10。
 * Raw 和 Cut 显式选择必须用完；允许剩余的默认设置不能隐式授权后续加工。
 * 保留 cut-0 的历史断点元数据，要求全链加工由可见的必须用完表达，Finish=10。
 * 不能将这份供给丢弃而停在0，也不能把认证未完成的外包络误称为真实多解。
 */
export function balanceBreakpointCertificationCanvas(branches = 16) {
  if (!Number.isInteger(branches) || branches < 1 || branches > 32) {
    throw new Error('认证夹具需要 1..32 条支路');
  }
  const { addMaterial, addDriver, document } = anonymousCanvasBuilder();
  const sourceRates: Record<string, number> = {};
  for (let index = 0; index < branches; index++) {
    const raw = `raw-${index}`;
    const cut = `cut-${index}`;
    const product = `product-${index}`;
    addMaterial(raw, false, true);
    addMaterial(cut, index === 0, true);
    addMaterial(product);
    sourceRates[raw] = 1000;
    addDriver(`route-${index}`, { [raw]: -100, [cut]: 100 }, { discrete: true });
    addDriver(`finish-${index}`, { [cut]: -100, [product]: 100 });
  }
  addDriver('anchor', sourceRates, { fixed: true });
  return document();
}

/**
 * 90 个过程构成闭环，Anchor 在对跖两点注入/取出 1。
 * 一半边 t+1、一半边 t，t>=0；正运行成本使唯一最优 t=0。
 * 环上的混合符号方程不能靠硬零/固定变量压缩掉，超过同步 exact 认证行预算。
 * 数值代表点可以找到，但必须发布 verification-incomplete，不能伪称多解。
 */
export function balanceBreakpointCertificationCycleCanvas() {
  const size = 90;
  const { addMaterial, addDriver, document } = anonymousCanvasBuilder();
  for (let index = 0; index < size; index++) addMaterial(`ring-${index}`, index === 30, true);
  for (let index = 0; index < size; index++) {
    addDriver(`leg-${index}`, { [`ring-${index}`]: -1, [`ring-${(index + 1) % size}`]: 1 });
  }
  addDriver('anchor', { 'ring-0': 1, 'ring-45': -1 }, { fixed: true });
  return document();
}

/** 两条完全相同的合法生产路线，合计 10 但分配 0..10；必须保留真实多解。 */
export function balanceBreakpointTrueTieCanvas() {
  const { addMaterial, addDriver, document } = anonymousCanvasBuilder();
  addMaterial('raw', false, true);
  addMaterial('cut', true);
  addDriver('anchor', { raw: 1000 }, { fixed: true });
  addDriver('left', { raw: -100, cut: 100 });
  addDriver('right', { raw: -100, cut: 100 });
  return document();
}
