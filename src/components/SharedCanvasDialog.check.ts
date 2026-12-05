// 分享画布错误映射回归：node --import tsx src/components/SharedCanvasDialog.check.ts
import { sharedCanvasHttpErrorCode } from './SharedCanvasDialog';
import { shareCreationErrorCode } from './ShareDialog';

let failures = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};

check('服务端 share_expired code 映射为过期提示',
  sharedCanvasHttpErrorCode(400, JSON.stringify({ error: 'share_expired', message: '任意原始消息' })) === 'expired');
check('404 非 JSON 响应映射为链接不可用',
  sharedCanvasHttpErrorCode(404, '<html>not found</html>') === 'unavailable');
check('服务端原始 message 不决定英文 UI 文案',
  sharedCanvasHttpErrorCode(503, JSON.stringify({ message: '服务器中文详情' })) === 'loadFailed');
check('创建分享只按服务端 error code 映射限流提示',
  shareCreationErrorCode(400, 'rate_limited') === 'rateLimited');

console.log(failures === 0 ? '\n分享画布错误映射全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
