import { hideOnErr } from './detail/chrome';

export function EdgeEndpointIcon({
  sourceIcon,
  targetIcon,
  size = 'header',
}: {
  sourceIcon: string;
  targetIcon: string;
  size?: 'header' | 'bar';
}) {
  const frameClass = size === 'header' ? 'h-11 w-[60px]' : 'h-11 w-14';
  const iconClass = size === 'header' ? 'h-[26px] w-[26px]' : 'h-6 w-6';

  return (
    <span
      aria-hidden="true"
      className={`relative inline-block shrink-0 text-codex-maroon/80 ${frameClass}`}
    >
      <svg viewBox="0 0 60 44" className="absolute inset-0 h-full w-full" fill="none">
        {/* 与计算图普通边一致：三次贝塞尔曲线、圆头线条和微弧开放箭头。 */}
        <path
          d="M17 24 C17 37 25 31 33 31"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M28 27.5 Q30.6 28.8 33 31 Q30.6 33.2 28 34.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <img
        src={sourceIcon}
        alt=""
        className={`absolute left-0 top-0 ${iconClass} object-contain drop-shadow-sm`}
        onError={hideOnErr}
      />
      <img
        src={targetIcon}
        alt=""
        className={`absolute bottom-0 right-0 ${iconClass} object-contain drop-shadow-sm`}
        onError={hideOnErr}
      />
    </span>
  );
}
