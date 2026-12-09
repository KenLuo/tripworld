import { connection } from "next/server";

import { assertCanOnTrip, PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { exportTripBackup } from "@/trip/backup";

// 下載整趟行程的備份（里程碑三 T31）。只有擁有者：檔案含訂位代號與成員信箱。

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: RouteContext<"/api/trips/[tripId]/export">) {
  await connection();
  const { tripId } = await params;
  if (!UUID.test(tripId)) return Response.json({ error: "找不到這趟行程" }, { status: 404 });
  const actor = await getActor();
  if (actor.kind !== "user") return Response.json({ error: "請先登入" }, { status: 401 });
  const db = getDb();
  try {
    await assertCanOnTrip(db, actor, tripId, "trip.export");
  } catch (error) {
    if (error instanceof PermissionError) return Response.json({ error: error.message }, { status: 403 });
    throw error;
  }
  const now = new Date();
  const backup = await exportTripBackup(db, tripId, now);
  if (!backup) return Response.json({ error: "找不到這趟行程" }, { status: 404 });
  const day = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  const filename = `tripworld-${day}-${tripId.slice(0, 8)}.json`;
  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });
}
