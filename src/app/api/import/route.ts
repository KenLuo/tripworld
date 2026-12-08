import { connection } from "next/server";

import { AiUnavailableError } from "@/ai/claude";
import { AiQuotaError } from "@/ai/quota";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { importConfirmation } from "@/bookings/import";
import { IMAGE_TYPES, type ImportSource, MAX_FILE_BYTES, parseModelFromEnv } from "@/bookings/parse";
import { getDb } from "@/db/client";
import { PlacesProviderError, placesProviderFromEnv } from "@/places/provider";
import { TripRuleError } from "@/trip/core";

// 匯入確認信：瀏覽器一次送一份（PDF、截圖或文字），多份時依序逐份呼叫。
// 用路由處理器而不是 Server Action：Server Action 的請求大小預設只有 1 MB，
// 而且同一個瀏覽器的 Server Action 會依序送出，解析期間會擋住其他操作。
// 原始檔只在這次請求中轉給 AI，不寫入任何儲存空間。
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  await connection();
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return Response.json({ error: "來源不符" }, { status: 403 });
  const actor = await getActor();
  if (actor.kind !== "user") return Response.json({ error: "請先登入" }, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "上傳的內容無法讀取，檔案可能太大（上限 4 MB）" }, { status: 400 });
  }
  const kind = form.get("target");
  const id = form.get("id");
  if ((kind !== "draft" && kind !== "trip") || typeof id !== "string" || !UUID.test(id)) {
    return Response.json({ error: "匯入的對象不正確" }, { status: 400 });
  }

  let source: ImportSource;
  const file = form.get("file");
  const text = form.get("text");
  if (file instanceof File) {
    if (file.size > MAX_FILE_BYTES) return Response.json({ error: "檔案太大（上限 4 MB）" }, { status: 413 });
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    if (file.type === "application/pdf") source = { type: "pdf", data };
    else if ((IMAGE_TYPES as readonly string[]).includes(file.type)) source = { type: "image", mediaType: file.type as (typeof IMAGE_TYPES)[number], data };
    else if (file.type.startsWith("text/") || file.name.endsWith(".eml") || file.name.endsWith(".txt")) source = { type: "text", text: Buffer.from(data, "base64").toString("utf8") };
    else return Response.json({ error: "只支援 PDF、截圖（JPG、PNG、WebP）與文字檔" }, { status: 415 });
  } else if (typeof text === "string") {
    source = { type: "text", text };
  } else {
    return Response.json({ error: "請選擇檔案或貼上確認信" }, { status: 400 });
  }

  try {
    const result = await importConfirmation(getDb(), { model: parseModelFromEnv(), places: placesProviderFromEnv() }, actor, { kind, id }, source);
    return Response.json(result);
  } catch (error) {
    if (error instanceof PermissionError) return Response.json({ error: error.message }, { status: 403 });
    if (error instanceof AiQuotaError) return Response.json({ error: error.message }, { status: 429 });
    if (error instanceof AiUnavailableError || error instanceof TripRuleError || error instanceof PlacesProviderError) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    throw error;
  }
}
