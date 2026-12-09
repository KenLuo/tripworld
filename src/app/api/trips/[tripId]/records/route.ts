import { connection } from "next/server";

import { assertCanOnTrip, PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { addRecord, addUnplannedItem, TripRuleError } from "@/trip/core";
import { queuedRecordInput } from "@/trip/record-input";

import { sameOrigin } from "../../../same-origin";

// 離線記錄的送出（里程碑三 T28）：手機上排隊的打卡、短文、補記，連上網路後依序送到這裡。
// 用路由處理器而不是 Server Action：Server Action 的識別碼在每次部署後會變，
// 離線期間排隊的請求要在新版上線後仍能送出。
// 記錄識別碼由手機端產生，重送同一筆不會重複（core 的 addRecord、addUnplannedItem）。

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: RouteContext<"/api/trips/[tripId]/records">) {
  await connection();
  const { tripId } = await params;
  if (!UUID.test(tripId)) return Response.json({ error: "找不到這趟行程" }, { status: 404 });
  if (!sameOrigin(request)) return Response.json({ error: "來源不符" }, { status: 403 });

  const actor = await getActor();
  if (actor.kind !== "user") return Response.json({ error: "請先登入" }, { status: 401 });
  const db = getDb();
  const parsed = queuedRecordInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "記錄的格式不正確" }, { status: 400 });
  const input = parsed.data;
  try {
    await assertCanOnTrip(db, actor, tripId, "trip.record");
    if (input.type === "record") {
      const recordId = await addRecord(db, tripId, actor.userId, input.itemId, input.record);
      return Response.json({ recordId });
    }
    const itemId = await addUnplannedItem(db, tripId, actor.userId, input);
    return Response.json({ itemId, recordId: input.record.id });
  } catch (error) {
    if (error instanceof PermissionError) return Response.json({ error: error.message }, { status: 403 });
    if (error instanceof TripRuleError) return Response.json({ error: error.message }, { status: 422 });
    throw error;
  }
}
