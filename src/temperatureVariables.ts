import type { Edge } from '@xyflow/react';
import type { AppNodeData, FoldNodeData, MaterialNodeData } from './types';

type TemperatureGraphNode = {
  id: string;
  data: AppNodeData;
};

export type TemperatureVariableSummary = Readonly<{
  id: string;
  name: string;
  memberNodeIds: readonly string[];
}>;

const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]/gu;
export const MAX_TEMPERATURE_VARIABLE_NAME_CODE_POINTS = 12;

/**
 * 变量名就是等温关系的用户语义。允许 x、T回、T₁ 等 Unicode 名称，
 * 但移除控制字符并限制长度，避免画布标签和选择器被不可见字符破坏。
 */
export function normalizeTemperatureVariableName(value: string): string {
  const normalized = value
    .normalize('NFC')
    .replace(CONTROL_CHARACTERS, '')
    .trim()
    .replace(/\s+/g, ' ');
  return Array.from(normalized).slice(0, MAX_TEMPERATURE_VARIABLE_NAME_CODE_POINTS).join('');
}

export function validTemperatureVariableRef(config: MaterialNodeData['temperature']): config is NonNullable<MaterialNodeData['temperature']> & {
  mode: 'variable';
  variableId: string;
  variableName: string;
} {
  return config?.mode === 'variable'
    && typeof config.variableId === 'string'
    && config.variableId.length > 0
    && typeof config.variableName === 'string'
    && normalizeTemperatureVariableName(config.variableName).length > 0;
}

/**
 * 变量目录由物质节点配置派生：没有脱离节点的悬空定义，存档/撤销天然跟随图数据。
 * 规范化名称就是用户看到的等温关系；稳定 ID 仅用于兼容存档与内部引用。
 */
export function temperatureVariablesOf(nodes: readonly TemperatureGraphNode[], edges: readonly Edge[] = []): TemperatureVariableSummary[] {
  // 用户语义只认规范化后的名称：同名即同一个等温关系。稳定 ID 只作
  // 存档内部引用；目录按名称聚合，旧档中的同名异 ID 不会重复出现。
  const variables = new Map<string, { id: string; name: string; memberNodeIds: Set<string> }>();
  const visit = (items: readonly TemperatureGraphNode[], connections: readonly Edge[]) => {
    for (const edge of connections) {
      const config = edge.data?.inletTemperature as MaterialNodeData['temperature'];
      if (!validTemperatureVariableRef(config)) continue;
      const name = normalizeTemperatureVariableName(config.variableName);
      const current = variables.get(name) ?? { id: config.variableId, name, memberNodeIds: new Set<string>() };
      current.memberNodeIds.add(edge.target);
      variables.set(name, current);
    }
    for (const node of items) {
      if (node.data.kind === 'material') {
        const config = (node.data as MaterialNodeData).temperature;
        if (!validTemperatureVariableRef(config)) continue;
        const name = normalizeTemperatureVariableName(config.variableName);
        const current = variables.get(name) ?? {
          id: config.variableId,
          name,
          memberNodeIds: new Set<string>(),
        };
        // 折叠图的边界节点可能同时出现在根图和子图快照中；变量成员按稳定节点 ID 去重。
        current.memberNodeIds.add(node.id);
        variables.set(name, current);
        continue;
      }
      if (node.data.kind === 'group') {
        const subgraph = (node.data as FoldNodeData).subgraph;
        visit(subgraph.nodes as TemperatureGraphNode[], subgraph.edges);
      }
    }
  };
  visit(nodes, edges);
  return [...variables.values()]
    .map((value) => ({ id: value.id, name: value.name, memberNodeIds: [...value.memberNodeIds] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id));
}

export function temperatureVariableEquationKey(variableName: string): string {
  return `temperature-variable:${normalizeTemperatureVariableName(variableName)}`;
}

export function temperatureNodeEquationKey(materialNodeId: string): string {
  return `temperature-node:${materialNodeId}`;
}
