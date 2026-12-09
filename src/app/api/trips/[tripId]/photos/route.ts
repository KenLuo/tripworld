import { eq } from "drizzle-orm";
import { connection } from "next/server";

import { assertCanOnTrip, PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { trips } from "@/db/schema";
import { MAX_UPLOAD_BYTES, uploadTripPhoto } from "@/photos/service";
import { storageConfigFromEnv } from "@/storage/s3";
import { TripRuleError } from "@/trip/core";

import { sameOrigin } from "../../../same-origin";

// 旅途照片上傳（里程碑三 T27）：瀏覽器一次送一張（手機端已先縮小）。
// 用路由處理器而不是 Server Action：Server Action 的請求大小預設只有 1 MB，
// 而且同一個瀏覽器的 Server Action 會依序送出，上傳期間會擋住打卡。
// 收到的檔案只在這次請求中重新壓縮，不保存。
// 離線時排隊的照片（T28）帶手機端產生的照片與記錄識別碼，重送不會重複。
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

export async function POST(request: Request, { params }: RouteContext<"/api/trips/[tripId]/photos">) {
  await connection();
  const { tripId } = await params;
  if (!UUID.test(tripId)) return Response.json({ error: "找不到這趟行程" }, { status: 404 });
  if (!sameOrigin(request)) return Response.json({ error: "來源不符" }, { status: 403 });

  const actor = await getActor();
  if (actor.kind !== "user") return Response.json({ error: "請先登入" }, { status: 401 });
  const db = getDb();
  try {
    await assertCanOnTrip(db, actor, tripId, "trip.record");
  } catch (error) {
    if (error instanceof PermissionError) return Response.json({ error: error.message }, { status: 403 });
    throw error;
  }
  const storage = storageConfigFromEnv();
  if (!storage) return Response.json({ error: "照片儲存空間尚未設定" }, { status: 503 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "上傳的內容無法讀取，照片可能太大（上限 4 MB）" }, { status: 400 });
  }
  const file = form.get("file");
  const itemId = form.get("itemId");
  const recordId = form.get("recordId");
  const photoId = form.get("photoId");
  const takenLocal = form.get("takenLocal");
  if (!(file instanceof File) || typeof itemId !== "string" || !UUID.test(itemId)) {
    return Response.json({ error: "上傳的內容不正確" }, { status: 400 });
  }
  const optionalId = (value: FormDataEntryValue | null) => value === null || (typeof value === "string" && UUID.test(value));
  if (!optionalId(recordId) || !optionalId(photoId)) {
    return Response.json({ error: "上傳的內容不正確" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "照片太大（上限 4 MB）" }, { status: 413 });

  const [trip] = await db.select({ timezone: trips.timezone }).from(trips).where(eq(trips.id, tripId));
  try {
    const result = await uploadTripPhoto(db, storage, {
      tripId,
      timezone: trip.timezone,
      actorId: actor.userId,
      itemId,
      photoId: (photoId as string | null) ?? undefined,
      recordId: (recordId as string | null) ?? undefined,
      data: new Uint8Array(await file.arrayBuffer()),
      takenLocal: typeof takenLocal === "string" && LOCAL_TIME.test(takenLocal) ? takenLocal : undefined,
    });
    return Response.json(result);
  } catch (error) {
    if (error instanceof TripRuleError) return Response.json({ error: error.message }, { status: 422 });
    // 儲存服務的錯誤訊息不含網址與金鑰。
    if (error instanceof Error && error.message.startsWith("儲存服務")) return Response.json({ error: "照片存檔失敗，請稍後再試" }, { status: 502 });
    throw error;
  }
}
