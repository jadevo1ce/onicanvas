export type CanvasMenuIconProps = {
  size?: number;
  className?: string;
};

/**
 * 通用语言入口图标：使用地球轮廓、赤道和经线，在 16px 菜单栅格内保持清晰。
 * 图标与 CanvasMenu 的其它图标一样继承 currentColor，并由相邻文本提供可访问名称。
 */
export function LanguageIcon({ size = 16, className }: CanvasMenuIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="8" r="5.75" />
      <path d="M2.25 8h11.5" />
      <path d="M8 2.25C6.5 3.7 5.65 5.75 5.65 8S6.5 12.3 8 13.75M8 2.25c1.5 1.45 2.35 3.5 2.35 5.75S9.5 12.3 8 13.75" />
    </svg>
  );
}
