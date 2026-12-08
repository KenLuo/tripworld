import { z } from "zod";

import {
  arrivalSchema,
  itemTimeSchema,
  placeCardSectionsSchema,
  tipItemsSchema,
} from "@/db/json-types";

// AI 變更提案的操作格式（docs/data-model.md 第 12 節）。
// 一律為嚴格格式：多出未知欄位、型別不符、缺少必要欄位，整份提案都不接受。
// 提案引用的地點必須先建立 Place（以識別碼引用），不接受地點名稱。

const id = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const nights = z.number().int().min(1).max(60);
/** 網址只接受 http 與 https。 */
export const webUrl = z.url({ protocol: /^https?$/ }).max(500);

const itemKinds = ["flight", "lodging", "meal", "sight", "shopping", "transit", "activity", "free", "note"] as const;

const itemFields = z.strictObject({
  kind: z.enum(itemKinds),
  title: text(120),
  description: text(2000).optional(),
  time: itemTimeSchema.optional(),
  isKey: z.boolean().optional(),
  placeId: id.optional(),
  choicePlaceIds: z.array(id).min(2).max(6).optional(),
  arrival: arrivalSchema.optional(),
});

const segmentChanges = z
  .strictObject({
    nights: nights.optional(),
    arrival: arrivalSchema.nullable().optional(),
    note: text(500).nullable().optional(),
    suggestedNightsMin: nights.nullable().optional(),
    suggestedNightsMax: nights.nullable().optional(),
    suggestionReason: text(500).nullable().optional(),
  })
  .refine((c) => Object.keys(c).length > 0, { message: "修改內容不可為空" });

export const operationSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("add_segment"),
    cityPlaceId: id,
    nights,
    atOrder: z.number().int().min(0).optional(),
    suggestedNightsMin: nights.optional(),
    suggestedNightsMax: nights.optional(),
    suggestionReason: text(500).optional(),
    arrival: arrivalSchema.optional(),
  }),
  z.strictObject({ op: z.literal("update_segment"), segmentId: id, changes: segmentChanges }),
  z.strictObject({ op: z.literal("remove_segment"), segmentId: id }),
  z.strictObject({ op: z.literal("move_segment"), segmentId: id, toOrder: z.number().int().min(0) }),
  z.strictObject({ op: z.literal("add_item"), variantId: id.nullable(), item: itemFields }),
  z.strictObject({
    op: z.literal("update_item"),
    itemId: id,
    changes: itemFields.partial().refine((c) => Object.keys(c).length > 0, { message: "修改內容不可為空" }),
  }),
  z.strictObject({ op: z.literal("remove_item"), itemId: id }),
  z.strictObject({
    op: z.literal("move_item"),
    itemId: id,
    toVariantId: id.nullable(),
    order: z.number().int().min(0).optional(),
  }),
  z.strictObject({
    op: z.literal("add_variant"),
    dayId: id,
    variant: z.strictObject({
      label: text(40),
      title: text(120).optional(),
      summary: text(2000).optional(),
      condition: text(200).optional(),
    }),
  }),
  z.strictObject({
    op: z.literal("update_variant"),
    variantId: id,
    changes: z
      .strictObject({
        title: text(120).nullable().optional(),
        summary: text(2000).nullable().optional(),
        condition: text(200).nullable().optional(),
      })
      .refine((c) => Object.keys(c).length > 0, { message: "修改內容不可為空" }),
  }),
  z.strictObject({
    op: z.literal("upsert_trip_place"),
    placeId: id,
    card: z.strictObject({
      area: text(40).optional(),
      isMustSee: z.boolean().optional(),
      isOptional: z.boolean().optional(),
      blurb: text(200).optional(),
      sections: placeCardSectionsSchema.optional(),
      tips: z.array(text(200)).max(10).optional(),
      ticketInfo: text(200).optional(),
      hoursInfo: text(200).optional(),
      infoFetchedAt: z.iso.datetime().optional(),
      website: webUrl.optional(),
    }),
  }),
  z.strictObject({
    op: z.literal("upsert_tip_section"),
    section: z.strictObject({ title: text(60), lead: text(500).optional(), items: tipItemsSchema }),
  }),
  z.strictObject({
    op: z.literal("update_trip"),
    changes: z
      .strictObject({ title: text(80).optional(), subtitle: text(80).optional(), theme: text(200).optional() })
      .refine((c) => Object.keys(c).length > 0, { message: "修改內容不可為空" }),
  }),
]);

export type Operation = z.infer<typeof operationSchema>;
export type OperationType = Operation["op"];

export const operationsSchema = z.array(operationSchema).min(1).max(80);

/** 骨架階段（城市與天數）只能提出這些操作，不能有每日項目。 */
export const SKELETON_OPERATIONS: ReadonlySet<OperationType> = new Set([
  "add_segment",
  "update_segment",
  "remove_segment",
  "move_segment",
  "update_trip",
]);

/** 這些操作不在還原範圍內（景點卡、行程資訊不在行程快照裡），畫面上要提示。 */
export const NOT_UNDOABLE: ReadonlySet<OperationType> = new Set(["upsert_trip_place", "upsert_tip_section"]);
