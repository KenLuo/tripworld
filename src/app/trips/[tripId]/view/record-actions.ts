"use server";

import { z } from "zod";

import { assertCanChangeRecord, assertCanRemovePhoto } from "@/auth/permissions";
import { getDb } from "@/db/client";
import { removePhotoFiles } from "@/photos/service";
import { storageConfigFromEnv } from "@/storage/s3";
import { addRecord, addUnplannedItem, removePhoto, removeRecord, TripRuleError, updateRecord } from "@/trip/core";

import { authorize, run } from "../../action-utils";

// 旅途記錄（里程碑三 T26）的寫入。權限：trip.record（擁有者與同行編輯者）；
// 修改只限本人、刪除本人或擁有者，由權限模組的 assertCanChangeRecord 判斷。
// 寫入一律經 src/trip/core.ts。

const status = z.enum(["as_planned", "changed", "skipped"]);
const recordInput = z.object({
  id: z.uuid().optional(),
  status: status.optional(),
  chosenPlaceId: z.uuid().optional(),
  note: z.string().max(2000, "短文最多 2000 字").optional(),
  recordedAt: z.iso.datetime().optional(),
});
export type RecordInput = z.infer<typeof recordInput>;

const unplannedInput = z.object({
  variantId: z.uuid(),
  kind: z.enum(["sight", "meal", "shopping", "activity", "transit", "free"]),
  title: z.string().trim().min(1, "請填寫名稱").max(120),
  record: recordInput.omit({ status: true, chosenPlaceId: true }),
});
export type UnplannedInput = z.infer<typeof unplannedInput>;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new TripRuleError(parsed.error.issues[0]?.message ?? "記錄的格式不正確");
  return parsed.data;
}

export async function addRecordAction(tripId: string, itemId: string, input: RecordInput) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.record");
    await addRecord(getDb(), tripId, actor.userId, itemId, parse(recordInput, input));
    return "已記錄";
  });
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

export async function addUnplannedAction(tripId: string, input: UnplannedInput) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.record");
    const data = parse(unplannedInput, input);
    await addUnplannedItem(getDb(), tripId, actor.userId, data);
    return "已補記";
  });
}
