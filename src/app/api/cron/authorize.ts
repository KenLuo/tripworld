import { timingSafeEqual } from "node:crypto";

/** 排程端點的驗證：Vercel Cron 帶 `Authorization: Bearer <CRON_SECRET>`；沒有設定時一律拒絕。 */
export function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  return !!secret && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
