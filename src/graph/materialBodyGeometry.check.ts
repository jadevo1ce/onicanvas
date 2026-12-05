import { MATERIAL_BODY_HANDLE_ID, materialBodyBoundsFromHandles, validMaterialBodyBounds } from './materialBodyGeometry';

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};
const measured = { id: MATERIAL_BODY_HANDLE_ID, x: 0, y: 12, width: 96, height: 85 };
const rootHandles = [
  { id: null, x: -4, y: 50, width: 8, height: 8 },
  measured,
];
const body = materialBodyBoundsFromHandles(rootHandles);
check('只取专用主体 handle，不把普通圆形连接点当作主体',
  body?.width === 96 && body.height === 85 && body.y === 12);
check('主体结果是独立矩形，不回写 React Flow 的 handle 对象',
  body !== measured && !Object.hasOwn(body ?? {}, 'id'));
check('无专用 handle 时不猜测输出标记宽度',
  materialBodyBoundsFromHandles(rootHandles.slice(0, 1)) === undefined
  && materialBodyBoundsFromHandles(undefined) === undefined);
check('零尺寸、非有限值测量不能用于连接或完成自动放置',
  !validMaterialBodyBounds({ ...measured, width: 0 })
  && !validMaterialBodyBounds({ ...measured, height: -1 })
  && !validMaterialBodyBounds({ ...measured, y: NaN })
  && !validMaterialBodyBounds({ ...measured, x: Infinity }));
const previewHandles = [{ ...measured, width: 48, height: 56 }];
check('主图与预览可使用相同 handle id，测量不会跨 React Flow 实例串用',
  materialBodyBoundsFromHandles(rootHandles)?.width === 96
  && materialBodyBoundsFromHandles(previewHandles)?.width === 48);
measured.width = 132;
measured.y = 4;
check('主体变化而外框不变时重新读取当前测量，不保留旧缓存',
  materialBodyBoundsFromHandles(rootHandles)?.width === 132
  && materialBodyBoundsFromHandles(rootHandles)?.y === 4
  && materialBodyBoundsFromHandles(previewHandles)?.width === 48);

console.log(failures === 0 ? '\n物质主体测量回归全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
