import { z } from "zod";

// 存在 jsonb 欄位裡的結構。資料庫只知道它是 JSON，
// 格式由這裡的定義把關；型別也由同一份定義推導。

export const transitModes = [
  "walk",
  "metro",
  "train",
  "bus",
  "tram",
  "taxi",
  "rideshare",
  "car",
  "ferry",
  "ropeway",
  "flight",
  "other",
] as const;
export const transitModeSchema = z.enum(transitModes);

export const timeSlots = [
  "morning",
  "noon",
  "afternoon",
  "evening",
  "night",
  "all_day",
  "breakfast",
  "lunch",
  "dinner",
] as const;

const clockTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時間格式須為 HH:MM");

// 時間以時段為主、鐘點為輔；沒有把握的時間一律用時段。
export const itemTimeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("clock"),
    start: clockTime,
    end: clockTime.optional(),
  }),
  z.strictObject({ type: z.literal("slot"), slot: z.enum(timeSlots) }),
]);
export type ItemTime = z.infer<typeof itemTimeSchema>;

export const arrivalLegSchema = z.strictObject({
  mode: transitModeSchema,
  lineId: z.uuid().optional(),
  fromStation: z.string().min(1).optional(),
  toStation: z.string().min(1).optional(),
});

export const arrivalSchema = z.strictObject({
  legs: z.array(arrivalLegSchema).min(1),
  durationMinutes: z.number().int().positive().optional(),
  note: z.string().min(1).optional(),
});
export type Arrival = z.infer<typeof arrivalSchema>;

export const actualSchema = z.strictObject({
  status: z.enum(["as_planned", "changed", "skipped", "unplanned"]),
  chosenPlaceId: z.uuid().optional(),
  checkedInAt: z.iso.datetime().optional(),
  note: z.string().optional(),
  photoIds: z.array(z.uuid()),
  recordedBy: z.string().min(1),
});
export type Actual = z.infer<typeof actualSchema>;

export const weatherSnapshotSchema = z.strictObject({
  highC: z.number(),
  lowC: z.number(),
  rainProbability: z.number().min(0).max(100),
  advice: z.string().optional(),
  provider: z.string().min(1),
  fetchedAt: z.iso.datetime(),
});
export type WeatherSnapshot = z.infer<typeof weatherSnapshotSchema>;

export const placeCardSectionsSchema = z.array(
  z.strictObject({ label: z.string().min(1), body: z.string().min(1) }),
);
export type PlaceCardSection = z.infer<typeof placeCardSectionsSchema>[number];

export const tipItemsSchema = z.array(
  z.strictObject({ label: z.string().optional(), text: z.string().min(1) }),
);
export type TipItem = z.infer<typeof tipItemsSchema>[number];

export const sensitiveFields = [
  "confirmationCode",
  "seat",
  "roomNumber",
  "cost",
  "memberNames",
  // 旅途記錄（里程碑三 T29）：短文（含打卡狀態）與照片，訪客預設看不到。
  "recordNotes",
  "photos",
] as const;
export const revealFieldsSchema = z.array(z.enum(sensitiveFields));
export type SensitiveField = (typeof sensitiveFields)[number];
