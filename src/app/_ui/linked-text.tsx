import { Fragment } from "react";

// 文字中的網址變成可以點的連結（另開分頁）。只辨識 http 與 https。

const URL_PATTERN = /https?:\/\/[^\s<>"'，。、；）」』】]+/g;
/** 網址尾端常黏著的標點，不算在網址裡。 */
const TRAILING = /[.,;:!?)\]]+$/;

export function splitLinks(text: string): ({ text: string } | { url: string })[] {
  const parts: ({ text: string } | { url: string })[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const raw = match[0];
    const url = raw.replace(TRAILING, "");
    const start = match.index;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ url });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/**
 * 顯示一段文字，其中的網址可以直接點。
 * 長網址與沒有空白的長字串可在任意位置折行，手機上不會撐出畫面（#125）。
 */
export function LinkedText({ text, className }: { text: string; className?: string }) {
  return (
    <span className={className ? `${className} [overflow-wrap:anywhere]` : "[overflow-wrap:anywhere]"}>
      {splitLinks(text).map((part, index) =>
        "url" in part ? (
          <a key={index} href={part.url} target="_blank" rel="noreferrer noopener" className="break-all text-brand underline underline-offset-2 hover:text-ink">
            {part.url}
          </a>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </span>
  );
}
