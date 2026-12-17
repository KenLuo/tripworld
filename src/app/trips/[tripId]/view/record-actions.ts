"use server";

import { z } from "zod";

import { AiUnavailableError } from "@/ai/claude";
import { AiQuotaError } from "@/ai/quota";
import { assistRecord, type RecordAssistDraft, type RecordAssistTarget } from "@/ai/record-assist";
import { recordAssistModelFromEnv } from "@/ai/record-assist-model";
import { assertCanChangeRecord, assertCanRemovePhoto, PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { removePhotoFiles } from "@/photos/service";
import { placesProviderFromEnv } from "@/places/provider";
import { ProposalError } from "@/proposals/engine";
import { webUrl } from "@/proposals/operations";
import { storageConfigFromEnv } from "@/storage/s3";
import { addItemDetails, fillTripPlace, removePhoto, removeRecord, removeUnplannedItem, TripRuleError, updateRecord } from "@/trip/core";
import { itemRecordIds } from "@/trip/read";
import { recordStatusInput } from "@/trip/record-input";

import { authorize, run } from "../../action-utils";

// 旅途記錄（里程碑三 T26）的修改與刪除。新增經離線佇列送到 /api/trips/[tripId]/records（T28）。權限：trip.record（擁有者與同行編輯者）；
// 修改只限本人、刪除本人或擁有者，由權限模組的 assertCanChangeRecord 判斷。
// 寫入一律經 src/trip/core.ts。

const status = recordStatusInput;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new TripRuleError(parsed.error.issues[0]?.message ?? "記錄的格式不正確");
  return parsed.data;
}

export async function updateRecordAction(
  tripId: string,
  recordId: string,
  changes: { status?: z.infer<typeof status> | null; note?: string | null },
) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.record");
    await assertCanChangeRecord(getDb(), actor, tripId, recordId, "edit");
    const parsed = parse(
      z.object({ status: status.nullable().optional(), note: z.string().max(2000, "短文最多 2000 字").nullable().optional() }),
      changes,
    );
    await updateRecord(getDb(), tripId, recordId, parsed);
    return "已儲存";
  });
}

export async function removeRecordAction(tripId: string, recordId: string) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.record");
    await assertCanChangeRecord(getDb(), actor, tripId, recordId, "delete");
    const keys = await removeRecord(getDb(), tripId, recordId);
    await removePhotoFiles(storageConfigFromEnv(), keys);
    return "已刪除";
  });
}

/**
 * 刪除補記的計畫外項目（#124）：連同記錄與照片。項目上的每一筆記錄都要是自己能刪的
 * （本人記的，或擁有者），別人也在上面記了東西時，只有擁有者能整個刪掉。
 */
export async function removeUnplannedItemAction(tripId: string, itemId: string) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.record");
    const db = getDb();
    const id = parse(z.uuid(), itemId);
    for (const recordId of await itemRecordIds(db, tripId, id)) await assertCanChangeRecord(db, actor, tripId, recordId, "delete");
    const keys = await removeUnplannedItem(db, tripId, actor.userId, id);
    await removePhotoFiles(storageConfigFromEnv(), keys);
    return "已刪除";
  });
}

/** 刪除照片（T27）：上傳的本人或擁有者。 */
export async function removePhotoAction(tripId: string, photoId: string) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.record");
    await assertCanRemovePhoto(getDb(), actor, tripId, photoId);
    const keys = await removePhoto(getDb(), tripId, photoId);
    await removePhotoFiles(storageConfigFromEnv(), keys);
    return "已刪除照片";
  });
}

// ---------- 補記的 AI 整理（#122） ----------
// AI 只產出草稿（assistRecordAction）；使用者確認後才寫入：項目經 core 的 addItemDetails，
// 景點卡經 fillTripPlace 只補空白欄位。AI 與寫入都要 trip.useAi 與 trip.edit（目前只有擁有者）。

const cardFields = z.object({
  blurb: z.string().trim().max(200, "一句話簡介最多 200 字"),
  area: z.string().trim().max(40, "區域最多 40 字"),
  website: z.union([z.literal(""), webUrl]),
});
export type AssistCard = z.infer<typeof cardFields>;

export async function assistRecordAction(
  tripId: string,
  target: RecordAssistTarget,
  input: string,
): Promise<{ draft?: RecordAssistDraft; error?: string }> {
  try {
    const parsedTarget = parse(z.union([z.object({ itemId: z.uuid() }), z.object({ variantId: z.uuid(), title: z.string().max(120).optional() })]), target);
    const draft = await assistRecord(
      getDb(),
      { model: recordAssistModelFromEnv(), places: placesProviderFromEnv() },
      await getActor(),
      tripId,
      parsedTarget,
      parse(z.string().max(2000, "最多 2000 字"), input),
    );
    return { draft };
  } catch (error) {
    if (
      error instanceof AiUnavailableError ||
      error instanceof AiQuotaError ||
      error instanceof ProposalError ||
      error instanceof PermissionError ||
      error instanceof TripRuleError
    ) {
      return { error: error.message };
    }
    throw error;
  }
}

/** 既有項目：確認 AI 整理的結果，補上地點與說明，並補景點卡空白的欄位。 */
export async function applyRecordAssistAction(
  tripId: string,
  itemId: string,
  input: { placeId: string | null; description: string; card: AssistCard },
) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    await authorize(tripId, "trip.useAi");
    const parsed = parse(
      z.object({ placeId: z.uuid().nullable(), description: z.string().trim().max(2000, "說明最多 2000 字"), card: cardFields }),
      input,
    );
    const db = getDb();
    await addItemDetails(db, tripId, actor.userId, parse(z.uuid(), itemId), { placeId: parsed.placeId, description: parsed.description });
    if (parsed.placeId) await fillTripPlace(db, tripId, parsed.placeId, parsed.card);
    return "已補上 AI 整理的資料";
  });
}

/** 補記計畫外的項目：項目經離線佇列送出，景點卡在這裡先補（只填空白欄位）。 */
export async function fillAssistCardAction(tripId: string, placeId: string, card: AssistCard) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    await authorize(tripId, "trip.useAi");
    await fillTripPlace(getDb(), tripId, parse(z.uuid(), placeId), parse(cardFields, card));
  });
}
