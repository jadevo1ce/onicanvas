import { countCanvasContents, shareRouteFromPathname, shareUrl, systemShareData } from './shareLink';

let failures = 0;
function check(label: string, ok: boolean) {
  console.log(`${ok ? '✅' : '❌'} ${label}`);
  if (!ok) failures += 1;
}

const id = 'AbCdEfGhIjKlMnOpQrStUv';
check('标准分享路径解析随机 ID', shareRouteFromPathname(`/s/${id}`)?.id === id);
check('末尾斜杠不会影响分享路径', shareRouteFromPathname(`/s/${id}/`)?.id === id);
check('普通首页不进入分享流程', shareRouteFromPathname('/') === null);
check('非法分享编号进入无效链接流程', shareRouteFromPathname('/s/too-short')?.id === null);
check('普通分享仍使用 share 类型', shareRouteFromPathname(`/s/${id}`)?.kind === 'share');
check('展示短链独立于普通分享路径', shareRouteFromPathname('/c/raptor')?.kind === 'showcase'
  && shareRouteFromPathname('/c/raptor')?.id === 'raptor');
check('展示短链支持稳定名称及尾斜杠', shareRouteFromPathname('/c/raptor-ranch/')?.id === 'raptor-ranch');
for (const slug of ['UPPER', '../x', '%2e%2e', '-foo', 'foo--bar', 'x'.repeat(65)]) {
  check(`非法展示名称不会生成有效编号: ${slug}`, !shareRouteFromPathname(`/c/${slug}`)?.id);
}
check('分享 URL 使用独立短路径', shareUrl('https://onicanvas.com/', id) === `https://onicanvas.com/s/${id}`);

const systemPayload = systemShareData(`https://onicanvas.com/s/${id}`);
check('系统分享正文中包含完整链接', systemPayload.text?.includes(`https://onicanvas.com/s/${id}`) === true);
check('系统分享不依赖易被忽略的 url 字段', !('url' in systemPayload));

const counts = countCanvasContents({
  nodes: [{
    id: 'group',
    data: {
      subgraph: {
        nodes: [{ id: 'nested-a' }, { id: 'nested-b' }],
        edges: [{ id: 'nested-edge' }],
      },
    },
  }],
  edges: [],
});
check('分享摘要包含折叠图内容', counts.nodeCount === 3 && counts.edgeCount === 1);

if (failures > 0) process.exitCode = 1;
else console.log('\n分享短链接工具全部通过 ✅');
