/** 只接受同一個網站發出的請求（沒有 Origin 標頭時放行，例如同站的舊瀏覽器）。 */
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  return !(origin && host && new URL(origin).host !== host);
}
