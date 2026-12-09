"use client";

import { type TextareaHTMLAttributes, useLayoutEffect, useRef } from "react";

// 依內容自動長高的單行文字欄：字多時換行顯示並把格子撐高，不需捲動。
// 內容仍是一行（按 Enter 不換行、貼上的換行改成空格），與原本的單行欄位存的資料一致。

/** 把換行（含前後空白）改成一個空格。 */
export function toSingleLine(text: string) {
  return text.replace(/\s*[\r\n]+\s*/g, " ");
}

export function AutoGrowTextarea({
  value,
  onValueChange,
  className = "",
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "rows"> & {
  value: string;
  onValueChange: (value: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    };
    fit();
    // 寬度改變（轉向、版面換行）時重新計算高度；只看寬度，避免自己改高度又觸發。
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);

  return (
    <textarea
      {...rest}
      ref={ref}
      rows={1}
      value={value}
      className={`resize-none overflow-hidden ${className}`}
      onChange={(e) => onValueChange(toSingleLine(e.target.value))}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) e.preventDefault();
      }}
    />
  );
}
