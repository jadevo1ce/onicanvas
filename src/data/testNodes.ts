import type {
  ProcessNodeData,
  TestDriverConfig,
  TestDriverPort,
  TestMaterialConfig,
} from '../types';

export const TEST_DRIVER_PROCESS_ID = 'test:custom-driver';
export const TEST_MATERIAL_ID_PREFIX = 'test-material:';
export const TEST_NODE_SCHEMA_VERSION = 1 as const;
export const TEST_NODE_NAME_MAX_LENGTH = 80;
export const TEST_DRIVER_MAX_PORTS = 32;
export const TEST_DRIVER_MAX_AMOUNT = 1_000_000_000;

export type TestPortEdgeData = {
  testPort: { id: string };
  rate?: number;
  continuous?: boolean;
  label?: string;
};

export function isTestMaterialId(materialId: unknown): boolean {
  return typeof materialId === 'string'
    && materialId.startsWith(TEST_MATERIAL_ID_PREFIX)
    && materialId.length > TEST_MATERIAL_ID_PREFIX.length
    && materialId.length <= TEST_MATERIAL_ID_PREFIX.length + 128
    && /^[A-Za-z0-9:_-]+$/.test(materialId);
}

export function testMaterialIdForNode(nodeId: string): string {
  return `${TEST_MATERIAL_ID_PREFIX}${nodeId}`;
}

export function normalizeTestNodeName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim().replace(/\s+/g, ' ').slice(0, TEST_NODE_NAME_MAX_LENGTH);
  return normalized || fallback;
}

export function normalizeTestMaterialConfig(
  value: unknown,
  fallbackName = '测试物质',
): TestMaterialConfig | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<TestMaterialConfig>;
  if (raw.schemaVersion !== TEST_NODE_SCHEMA_VERSION) return null;
  const createdForPortId = typeof raw.createdForPortId === 'string'
    && raw.createdForPortId.length > 0
    && raw.createdForPortId.length <= 128
    ? raw.createdForPortId
    : undefined;
  return {
    schemaVersion: TEST_NODE_SCHEMA_VERSION,
    name: normalizeTestNodeName(raw.name, fallbackName),
    ...(createdForPortId ? { createdForPortId } : {}),
  };
}

export function isValidTestDriverAmount(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value > 0
    && value <= TEST_DRIVER_MAX_AMOUNT;
}

export function normalizeTestDriverPort(value: unknown): TestDriverPort | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<TestDriverPort>;
  if (typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > 128) return null;
  if (raw.direction !== 'input' && raw.direction !== 'output') return null;
  if (!isValidTestDriverAmount(raw.amount)) return null;
  return { id: raw.id, direction: raw.direction, amount: raw.amount };
}

export function normalizeTestDriverConfig(
  value: unknown,
  fallbackName = '测试驱动',
): TestDriverConfig | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<TestDriverConfig>;
  if (raw.schemaVersion !== TEST_NODE_SCHEMA_VERSION || !Array.isArray(raw.ports)) return null;
  if (raw.ports.length > TEST_DRIVER_MAX_PORTS) return null;
  const ports = raw.ports.map(normalizeTestDriverPort);
  if (ports.some((port) => !port)) return null;
  const normalizedPorts = ports as TestDriverPort[];
  if (new Set(normalizedPorts.map((port) => port.id)).size !== normalizedPorts.length) return null;
  return {
    schemaVersion: TEST_NODE_SCHEMA_VERSION,
    name: normalizeTestNodeName(raw.name, fallbackName),
    discrete: raw.discrete === true,
    ports: normalizedPorts,
  };
}

export function processNodeDisplayName(
  data: ProcessNodeData,
  process?: { entityName?: string; name?: string },
): string {
  return data.testDriver
    ? normalizeTestNodeName(data.testDriver.name, '测试驱动')
    : process?.entityName ?? process?.name ?? '驱动';
}
