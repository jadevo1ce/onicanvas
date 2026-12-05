import type { CanvasDocument } from './persistence/canvasDocument';

export const SHARE_ARCHIVE_MAX_BYTES = 5 * 1024 * 1024;
export const SHARE_RETENTION_DAYS = 180;

const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/u;
const SHARE_PATH_PATTERN = /^\/s\/([^/]+)\/?$/u;

export type ShareRoute = Readonly<{ id: string | null; kind: 'share' | 'showcase' }>;

export function shareRouteFromPathname(pathname: string): ShareRoute | null {
  const showcase = /^\/c\/([^/]+)\/?$/u.exec(pathname);
  if (showcase) return {
    kind: 'showcase',
    id: showcase[1].length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(showcase[1]) ? showcase[1] : null,
  };
  const match = SHARE_PATH_PATTERN.exec(pathname);
  if (!match) return null;
  return { kind: 'share', id: SHARE_ID_PATTERN.test(match[1]) ? match[1] : null };
}

export function shareUrl(origin: string, id: string): string {
  if (!SHARE_ID_PATTERN.test(id)) throw new Error('分享编号无效');
  return `${origin.replace(/\/$/u, '')}/s/${id}`;
}

export function systemShareData(link: string): ShareData {
  return {
    title: '缺氧计算画布',
    // 有些系统分享目标会忽略 Web Share API 的 url 字段，
    // 把链接放进正文才能保证 QQ、微信和短信等目标都收得到。
    text: `我分享了一张缺氧计算画布\n${link}`,
  };
}

export function countCanvasContents(document: Pick<CanvasDocument, 'nodes' | 'edges'>): {
  nodeCount: number;
  edgeCount: number;
} {
  let nodeCount = 0;
  let edgeCount = 0;
  const visit = (nodes: unknown[], edges: unknown[]) => {
    nodeCount += nodes.length;
    edgeCount += edges.length;
    for (const node of nodes) {
      if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
      const data = (node as { data?: unknown }).data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
      const subgraph = (data as { implementation?: unknown }).implementation ?? (data as { subgraph?: unknown }).subgraph;
      if (!subgraph || typeof subgraph !== 'object' || Array.isArray(subgraph)) continue;
      const nested = subgraph as { nodes?: unknown; edges?: unknown };
      if (Array.isArray(nested.nodes) && Array.isArray(nested.edges)) visit(nested.nodes, nested.edges);
    }
  };
  visit(document.nodes, document.edges);
  return { nodeCount, edgeCount };
}
