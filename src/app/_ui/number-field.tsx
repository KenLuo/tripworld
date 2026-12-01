"use client";

import { useState, type ComponentProps } from "react";

type Props = Omit<ComponentProps<"input">, "type" | "value" | "onChange"> & {
  value: number;
  onValueChange: (value: number) => void;
};

// 數字欄位：畫面上保留使用者輸入的文字，清空時維持空白，不會變成 0 再把新數字接在後面。
// 只有輸入能轉成數字時才回報；空白時由 required 等原生驗證擋下送出。
export function NumberField({ value, onValueChange, ...rest }: Props) {
  const [text, setText] = useState(String(value));
  const [synced, setSynced] = useState(value);
  // 外部改了數值（例如表單重設）時跟著更新顯示
  if (value !== synced) {
    setSynced(value);
    setText(String(value));
  }
  return (
    <input
      inputMode="numeric"
      {...rest}
      type="number"
      value={text}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (next.trim() === "") return;
        const parsed = Number(next);
        if (!Number.isFinite(parsed)) return;
        setSynced(parsed);
        onValueChange(parsed);
      }}
    />
  );
}
