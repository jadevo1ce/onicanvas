import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { rocketGraphProblem } from '../src/persistence/rocketSchema.mjs';

export const SHARE_CANVAS_VERSION = 18;
// The last deployed page still exports v17. Its ordinary source graph is
// compatible, so keep sharing usable without forcing an open page to reload.
const SHARE_COMPATIBLE_CANVAS_VERSIONS = new Set([17, SHARE_CANVAS_VERSION]);
export const SHARE_ARCHIVE_MAX_BYTES = 5 * 1024 * 1024;
export const SHARE_BODY_MAX_BYTES = 6 * 1024 * 1024;
export const SHARE_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/u;
const MAX_GRAPH_DEPTH = 24;
const MAX_TOTAL_NODES = 20_000;
const MAX_TOTAL_EDGES = 40_000;
const MAX_TRANSPORT_CHANNEL_LENGTH = 128;

export class ShareStoreError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'ShareStoreError';
    this.code = code;
    this.status = status;
  }
}

const isRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

function transportChannel(data) {
  if (data.kind === 'process' && data.mode !== undefined) {
    throw new ShareStoreError('invalid_canvas', '运行方式已取消，请先导入迁移后重新分享');
  }
  if (isRecord(data.externalPort) && data.externalPort.mode === 'pool') {
    throw new ShareStoreError('invalid_canvas', '旧运输端口必须先导入迁移，当前分享只接受独立的有向运输配置');
  }
  if (data.transport === undefined) return undefined;
  const transport = data.transport;
  if (data.kind !== 'material' || !isRecord(transport)
    || Object.keys(transport).some((key) => key !== 'channel' && key !== 'role' && key !== 'priority')
    || (transport.role !== undefined && transport.role !== 'deposit' && transport.role !== 'withdraw')
    || (transport.priority !== undefined && (!Number.isInteger(transport.priority)
      || transport.priority < 1 || transport.priority > 9))
    || typeof transport.channel !== 'string' || !transport.channel.trim()
    || transport.channel.length > MAX_TRANSPORT_CHANNEL_LENGTH
    || /[\u0000-\u001f\u007f]/u.test(transport.channel)) {
    throw new ShareStoreError('invalid_canvas', '运输标记需要1–128字符频道、存入或取出方向以及1–9整数优先级');
  }
  const channel = transport.channel.trim();
  return /^#?[0-9a-f]{6}$/iu.test(channel) ? `#${channel.replace(/^#/u, '').toLowerCase()}` : channel;
}

function validateLocalCondition(data, field) {
  const value = data[field];
  if (value == null) return undefined;
  if (!isRecord(value)) throw new ShareStoreError('invalid_canvas', '运输节点的本地条件无效');
  if (field === 'externalPort') {
    if (value.mode === 'balance') {
      const direction = value.dir ?? 'out';
      if (direction !== 'in' && direction !== 'out') throw new ShareStoreError('invalid_canvas', '平衡断点方向无效');
      return;
    }
    if (value.mode !== 'pin' || !Number.isFinite(value.value)) throw new ShareStoreError('invalid_canvas', '固定边界无效');
    // The original pin and its unit-source evidence are archived unchanged.
    return;
  }
  if (value.mode === 'solve' || value.mode === 'default') return undefined;
  if (value.mode === 'ignore') return;
  if (value.mode === 'fixed' && Number.isFinite(value.valueC)) return;
  if (value.mode === 'variable') {
    // Match src/temperatureVariables.ts: user-visible normalized names own the
    // equality relation; IDs are only a fallback for older unnamed references.
    const name = typeof value.variableName === 'string'
      ? Array.from(value.variableName.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().replace(/\s+/gu, ' ')).slice(0, 12).join('')
      : '';
    if (name) return;
    if (typeof value.variableId === 'string' && value.variableId) return;
  }
  throw new ShareStoreError('invalid_canvas', '运输节点的本地温度条件无效');
}

/** Local boundaries and temperatures belong to each node, never to its transport channel. */
function validateTransportConditions(nodes) {
  for (const node of nodes) {
    const data = node.data;
    if (isRecord(data.externalPort) && data.externalPort.mode === 'reference') {
      throw new ShareStoreError('invalid_canvas', '数量关联实验已暂停，请先解除关联再分享');
    }
    if (data.settlement !== undefined && (data.kind !== 'material'
      || typeof data.settlement !== 'string' || !['normal', 'breakpoint', 'all'].includes(data.settlement))) {
      throw new ShareStoreError('invalid_canvas', '物料处理方式无效');
    }
    if (data.surplusPolicy !== undefined
      && (data.kind !== 'material' || !['hold', 'all'].includes(data.surplusPolicy))) {
      throw new ShareStoreError('invalid_canvas', '物料余量处理方式无效');
    }
    const channel = transportChannel(data);
    if (channel !== undefined) {
      if (typeof data.materialId !== 'string' || !data.materialId
        || (data.itemMaterial !== undefined && (!isRecord(data.itemMaterial)
          || typeof data.itemMaterial.primaryElementId !== 'string' || !data.itemMaterial.primaryElementId))) {
        throw new ShareStoreError('invalid_canvas', '运输节点缺少有效物质身份');
      }
      for (const field of ['externalPort', 'temperature']) {
        validateLocalCondition(data, field);
      }
    }
    if (data.kind === 'system') validateTransportConditions(data.implementation.nodes);
  }
}

function validateGraph(nodes, edges, depth, totals, bindings = new Set(), identities = { nodes: new Set(), edges: new Set(), ports: new Set() }) {
  if (depth > MAX_GRAPH_DEPTH) {
    throw new ShareStoreError('invalid_canvas', '画布折叠层级过深');
  }
  totals.nodes += nodes.length;
  totals.edges += edges.length;
  if (totals.nodes > MAX_TOTAL_NODES || totals.edges > MAX_TOTAL_EDGES) {
    throw new ShareStoreError('canvas_too_large', '画布节点或连线数量过多', 413);
  }

  const nodeIds = new Set(bindings);
  const materials = new Set(bindings);
  const systems = new Set();
  for (const node of nodes) {
    if (!isRecord(node)
      || typeof node.id !== 'string'
      || !isRecord(node.position)
      || !Number.isFinite(node.position.x)
      || !Number.isFinite(node.position.y)
      || !isRecord(node.data)
      || typeof node.data.kind !== 'string') {
      throw new ShareStoreError('invalid_canvas', '画布包含结构无效的节点');
    }
    if (nodeIds.has(node.id) || identities.nodes.has(node.id)) {
      throw new ShareStoreError('invalid_canvas', `画布包含重复节点 ID：${node.id}`);
    }
    nodeIds.add(node.id);
    identities.nodes.add(node.id);
    transportChannel(node.data);
    if (node.data.kind === 'material') materials.add(node.id);
    if (node.data.kind === 'system') systems.add(node.id);
    if (node.data.kind === 'group' || node.data.subgraph !== undefined || node.data.foldPortDirection !== undefined) {
      throw new ShareStoreError('invalid_canvas', '当前画布必须使用系统端口引用');
    }
  }

  for (const node of nodes) {
    if (node.data.kind !== 'system') continue;
    const subgraph = node.data.implementation;
    if (!isRecord(subgraph)
      || !Array.isArray(subgraph.nodes)
      || !Array.isArray(subgraph.edges)
      || !Array.isArray(subgraph.ports)) {
      throw new ShareStoreError('invalid_canvas', '画布包含结构无效的折叠图');
    }
    const portMaterials = new Set();
    for (const port of subgraph.ports) {
      if (!isRecord(port) || typeof port.id !== 'string' || typeof port.materialNodeId !== 'string'
        || !materials.has(port.materialNodeId) || portMaterials.has(port.materialNodeId) || identities.ports.has(port.id)
        || !isRecord(port.position) || !Number.isFinite(port.position.x) || !Number.isFinite(port.position.y)
        || (port.direction !== undefined && port.direction !== 'input' && port.direction !== 'output')
        || port.data !== undefined || port.externalPort !== undefined || port.temperature !== undefined || port.transport !== undefined) {
        throw new ShareStoreError('invalid_canvas', '系统端口引用无效');
      }
      portMaterials.add(port.materialNodeId);
      identities.ports.add(port.id);
    }
    validateGraph(subgraph.nodes, subgraph.edges, depth + 1, totals, portMaterials, identities);
  }

  const edgeIds = new Set();
  for (const edge of edges) {
    if (!isRecord(edge)
      || typeof edge.id !== 'string'
      || typeof edge.source !== 'string'
      || typeof edge.target !== 'string'
      || !nodeIds.has(edge.source)
      || !nodeIds.has(edge.target)) {
      throw new ShareStoreError('invalid_canvas', '画布包含结构无效的连线');
    }
    if (edge.data?.fold === true || systems.has(edge.source) || systems.has(edge.target)) {
      throw new ShareStoreError('invalid_canvas', '系统连线必须连接物质端口');
    }
    if (edgeIds.has(edge.id) || identities.edges.has(edge.id)) {
      throw new ShareStoreError('invalid_canvas', `画布包含重复连线 ID：${edge.id}`);
    }
    edgeIds.add(edge.id);
    identities.edges.add(edge.id);
    const rate = isRecord(edge.data) ? edge.data.rate : undefined;
    if (rate != null && !Number.isFinite(rate)) {
      throw new ShareStoreError('invalid_canvas', `连线 ${edge.id} 的速率无效`);
    }
  }
}

export function validateSharePayload(payload) {
  if (!isRecord(payload) || !isRecord(payload.canvas)) {
    throw new ShareStoreError('invalid_canvas', '没有收到有效的画布数据');
  }
  const canvas = payload.canvas;
  if (canvas.format !== 'oni-canvas'
    || !SHARE_COMPATIBLE_CANVAS_VERSIONS.has(canvas.version)
    || !Array.isArray(canvas.nodes)
    || !Array.isArray(canvas.edges)
    || (canvas.moduleLabels != null
      && (!isRecord(canvas.moduleLabels)
        || Object.values(canvas.moduleLabels).some((label) => typeof label !== 'string')))) {
    throw new ShareStoreError('invalid_canvas', `只支持 v17 或 v${SHARE_CANVAS_VERSION} 画布存档`);
  }

  const totals = { nodes: 0, edges: 0 };
  validateGraph(canvas.nodes, canvas.edges, 0, totals);
  const rocketProblem = rocketGraphProblem(canvas.nodes, canvas.edges);
  if (rocketProblem) throw new ShareStoreError('invalid_canvas', rocketProblem);
  validateTransportConditions(canvas.nodes);
  const archive = JSON.stringify(canvas);
  const bytes = Buffer.byteLength(archive, 'utf8');
  if (bytes > SHARE_ARCHIVE_MAX_BYTES) {
    throw new ShareStoreError(
      'canvas_too_large',
      `分享画布不能超过 ${SHARE_ARCHIVE_MAX_BYTES / 1024 / 1024} MB，请改用 JSON 文件分享`,
      413,
    );
  }
  return { archive, bytes, version: canvas.version, nodeCount: totals.nodes, edgeCount: totals.edges };
}

function createShareId() {
  return randomBytes(16).toString('base64url');
}

function shareEntryDir(rootDir, id) {
  if (!SHARE_ID_PATTERN.test(id)) {
    throw new ShareStoreError('share_not_found', '分享链接不存在', 404);
  }
  return path.join(path.resolve(rootDir), id.slice(0, 2), id);
}

export async function storeShare(rootDir, payload, now = new Date()) {
  const canvas = validateSharePayload(payload);
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + SHARE_RETENTION_MS).toISOString();
  const root = path.resolve(rootDir);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const id = createShareId();
    const finalDir = shareEntryDir(root, id);
    const shardDir = path.dirname(finalDir);
    const pendingDir = `${finalDir}.pending`;
    await mkdir(shardDir, { recursive: true });
    try {
      await mkdir(pendingDir);
    } catch (error) {
      if (error?.code === 'EEXIST') continue;
      throw error;
    }

    const metadata = {
      id,
      createdAt,
      expiresAt,
      bytes: canvas.bytes,
      version: canvas.version,
      nodeCount: canvas.nodeCount,
      edgeCount: canvas.edgeCount,
    };
    try {
      await writeFile(path.join(pendingDir, 'canvas.json'), canvas.archive, { encoding: 'utf8', flag: 'wx' });
      await writeFile(path.join(pendingDir, 'share.json'), `${JSON.stringify(metadata, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
      await rename(pendingDir, finalDir);
      return metadata;
    } catch (error) {
      await rm(pendingDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }
  throw new ShareStoreError('share_id_unavailable', '暂时无法生成分享链接，请稍后重试', 503);
}

export async function readShare(rootDir, id, now = new Date()) {
  const entryDir = shareEntryDir(rootDir, id);
  let metadata;
  try {
    metadata = JSON.parse(await readFile(path.join(entryDir, 'share.json'), 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT' || error instanceof SyntaxError) {
      throw new ShareStoreError('share_not_found', '分享链接不存在', 404);
    }
    throw error;
  }
  if (!isRecord(metadata)
    || metadata.id !== id
    || typeof metadata.createdAt !== 'string'
    || typeof metadata.expiresAt !== 'string') {
    throw new ShareStoreError('share_not_found', '分享链接不存在', 404);
  }
  const expiresAtMs = Date.parse(metadata.expiresAt);
  if (!Number.isFinite(expiresAtMs) || now.getTime() >= expiresAtMs) {
    throw new ShareStoreError('share_expired', '这个分享链接已经过期', 410);
  }
  try {
    const archive = await readFile(path.join(entryDir, 'canvas.json'), 'utf8');
    return { metadata, archive };
  } catch (error) {
    if (error?.code === 'ENOENT') throw new ShareStoreError('share_not_found', '分享链接不存在', 404);
    throw error;
  }
}

export async function pruneExpiredShares(rootDir, now = new Date()) {
  const root = path.resolve(rootDir);
  let shards;
  try {
    shards = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return 0;
    throw error;
  }
  let removed = 0;
  for (const shard of shards) {
    if (!shard.isDirectory()) continue;
    const shardDir = path.join(root, shard.name);
    const entries = await readdir(shardDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.endsWith('.pending')) continue;
      const entryDir = path.join(shardDir, entry.name);
      try {
        const metadata = JSON.parse(await readFile(path.join(entryDir, 'share.json'), 'utf8'));
        const expiresAtMs = Date.parse(metadata?.expiresAt);
        if (Number.isFinite(expiresAtMs) && now.getTime() >= expiresAtMs) {
          await rm(entryDir, { recursive: true, force: true });
          removed += 1;
        }
      } catch {
        // 损坏条目留给管理员检查，不在自动清理中删除。
      }
    }
  }
  return removed;
}
