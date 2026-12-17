import { z } from "zod";

import { itemTimeSchema } from "@/db/json-types";

// 旅途記錄（里程碑三 T26、T28）由畫面送來的格式。Server Action 與離線重送的路由共用。

export const recordStatusInput = z.enum(["as_planned", "changed", "skipped"]);

export const recordInput = z.object({
  id: z.uuid().optional(),
  status: recordStatusInput.optional(),
  chosenPlaceId: z.uuid().optional(),
  note: z.string().max(2000, "短文最多 2000 字").optional(),
  recordedAt: z.iso.datetime().optional(),
});
export type RecordInput = z.infer<typeof recordInput>;

export const unplannedInput = z.object({
  variantId: z.uuid(),
  kind: z.enum(["sight", "meal", "shopping", "activity", "transit", "free"]),
  title: z.string().trim().min(1, "請填寫名稱").max(120),
  // AI 整理後使用者確認的地點與說明（#122），可不填。
  placeId: z.uuid().optional(),
  description: z.string().trim().max(2000, "說明最多 2000 字").optional(),
  // 在閱覽頁哪個時段旁按補記（#124），可不填。
  time: itemTimeSchema.optional(),
  record: recordInput.omit({ status: true, chosenPlaceId: true }),
});
export type UnplannedInput = z.infer<typeof unplannedInput>;

/** 離線佇列送出的一筆（路由 /api/trips/[tripId]/records）。重送時靠記錄識別碼不重複，所以識別碼必填。 */
export const queuedRecordInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("record"), itemId: z.uuid(), record: recordInput.required({ id: true, recordedAt: true }) }),
  unplannedInput.extend({
    type: z.literal("unplanned"),
    record: unplannedInput.shape.record.required({ id: true, recordedAt: true }),
  }),
]);
export type QueuedRecordInput = z.infer<typeof queuedRecordInput>;
