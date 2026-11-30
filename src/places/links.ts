// 解析使用者貼上的 Google 地圖連結，取出地點識別碼、名稱與大略位置。
// 短網址（maps.app.goo.gl）需先展開；展開需要連網，由呼叫端提供。

export type ParsedPlaceInput =
  | { type: "text"; text: string }
  | { type: "link"; providerPlaceId?: string; name?: string; near?: { lat: number; lng: number }; url: string };

const MAP_HOSTS = /(^|\.)google\.[a-z.]+$|^maps\.app\.goo\.gl$|^goo\.gl$/;

export function isShortMapsLink(input: string) {
  try {
    const url = new URL(input.trim());
    return url.hostname === "maps.app.goo.gl" || (url.hostname === "goo.gl" && url.pathname.startsWith("/maps"));
  } catch {
    return false;
  }
}

export function parsePlaceInput(input: string): ParsedPlaceInput {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { type: "text", text };
  }
  if (!MAP_HOSTS.test(url.hostname)) return { type: "text", text };

  const result: Extract<ParsedPlaceInput, { type: "link" }> = { type: "link", url: text };
  const placeId = url.searchParams.get("query_place_id") ?? url.searchParams.get("place_id");
  if (placeId) result.providerPlaceId = placeId;
  const q = url.searchParams.get("q") ?? url.searchParams.get("query");
  if (q?.startsWith("place_id:")) result.providerPlaceId = q.slice("place_id:".length);
  else if (q) result.name = q;

  // https://www.google.com/maps/place/嚴島神社/@34.2959,132.3198,17z/...
  const place = url.pathname.match(/\/maps\/place\/([^/]+)/);
  if (place) result.name = decodeURIComponent(place[1]).replace(/\+/g, " ");
  const at = url.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (at) result.near = { lat: Number(at[1]), lng: Number(at[2]) };
  return result;
}
