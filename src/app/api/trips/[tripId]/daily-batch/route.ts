import { connection } from "next/server";

import { DailyBatchError, runNextBatchSegment } from "@/ai/daily-batch";
import { dailyModelFromEnv } from "@/ai/daily-model";
import { PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { placesProviderFromEnv } from "@/places/provider";

// 一鍵排整趟每日行程：瀏覽器逐段呼叫，每次只排一段。
// 用路由處理器而不是 Server Action：同一個瀏覽器的 Server Action 會依序送出，
// 這裡一次要一兩分鐘，會擋住使用者同時採用或拒絕提案。
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: RouteContext<"/api/trips/[tripId]/daily-batch">) {
  await connection();
  const { tripId } = await params;
  if (!UUID.test(tripId)) return Response.json({ error: "找不到這趟行程" }, { status: 404 });
  // 只接受同一個網站發出的請求。
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return Response.json({ error: "來源不符" }, { status: 403 });

  const actor = await getActor();
  if (actor.kind === "anonymous") return Response.json({ error: "請先登入" }, { status: 401 });
  try {
    const result = await runNextBatchSegment(getDb(), { model: dailyModelFromEnv(), places: placesProviderFromEnv() }, actor, tripId);
    return Response.json(result);
  } catch (error) {
    if (error instanceof PermissionError) return Response.json({ error: error.message }, { status: 403 });
    if (error instanceof DailyBatchError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
}
