// TripWorld 標誌：從家出發（大圓點），經過每天的停留點，抵達目的地（地圖標記）。
// 完整版用於首頁與 apple-icon.png；色彩固定，不隨深色模式改變。
// compact 是小尺寸（約 32px 以下）用的簡化版，與 src/app/icon.svg、favicon.ico 相同。
export function LogoMark({ className = "h-7 w-7", compact = false }: { className?: string; compact?: boolean }) {
  if (compact) {
    return (
      <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
        <rect width="64" height="64" rx="14" fill="#2f6f6a" />
        <path
          d="M14 50 C 28 50, 30 40, 24 37"
          fill="none"
          stroke="#f8f4ee"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="0.01 10"
        />
        <circle cx="14" cy="50" r="6" fill="#f8f4ee" />
        <path d="M42 6c-8.6 0-15 6.4-15 14.5 0 10.5 15 23 15 23s15-12.5 15-23C57 12.4 50.6 6 42 6z" fill="#eaa35a" />
        <circle cx="42" cy="20.5" r="5.4" fill="#2f6f6a" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="#2f6f6a" />
      <path
        d="M13.5 50.5 C 22 50.5, 21 41, 28.5 41 S 33 47, 39.5 43.5"
        fill="none"
        stroke="#f8f4ee"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray="0.01 7.2"
      />
      <circle cx="13.5" cy="50.5" r="4.6" fill="#f8f4ee" />
      <path
        d="M45 9c-7.2 0-12.5 5.4-12.5 12.2 0 8.8 12.5 19.3 12.5 19.3s12.5-10.5 12.5-19.3C57.5 14.4 52.2 9 45 9z"
        fill="#eaa35a"
      />
      <circle cx="45" cy="21.4" r="4.6" fill="#2f6f6a" />
    </svg>
  );
}
