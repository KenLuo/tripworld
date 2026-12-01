import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

import {
  actualSchema,
  arrivalSchema,
  itemTimeSchema,
  placeCardSectionsSchema,
  tipItemsSchema,
} from "./json-types";
import {
  bookings,
  items,
  places,
  tipSections,
  transitLines,
  tripPlaces,
  trips,
  tripSegments,
} from "./schema";

// 輸入驗證規則由資料表定義產生，再補上資料庫表達不了的格式要求。
// 資料表與驗證規則因此不會各說各話。

const nonEmpty = z.string().trim().min(1);

export const tripInput = createInsertSchema(trips, {
  title: nonEmpty,
  startDate: z.iso.date(),
  totalNights: z.number().int().min(1),
  timezone: nonEmpty,
  originAirport: z.string().trim().regex(/^[A-Za-z]{3}$/, "機場代碼是三個英文字母").transform((v) => v.toUpperCase()).nullable().optional(),
  arriveOffsetDays: z.number().int().min(0).max(3).optional(),
  homeOffsetDays: z.number().int().min(0).max(3).optional(),
  outboundNote: z.string().trim().max(300).nullable().optional(),
  returnNote: z.string().trim().max(300).nullable().optional(),
}).omit({ id: true, createdAt: true, updatedAt: true });

export const tripSegmentInput = createInsertSchema(tripSegments, {
  order: z.number().int().min(0),
  nights: z.number().int().min(1),
  arrival: arrivalSchema.optional(),
})
  .omit({ id: true })
  .refine(
    (s) =>
      s.suggestedNightsMin == null ||
      s.suggestedNightsMax == null ||
      s.suggestedNightsMin <= s.suggestedNightsMax,
    { message: "建議天數的下限不可大於上限" },
  );

export const placeInput = createInsertSchema(places, {
  name: nonEmpty,
  countryCode: z.string().length(2).optional(),
})
  .omit({ id: true, createdAt: true })
  .refine((p) => p.verification !== "verified" || !!p.providerPlaceId, {
    message: "已驗證的地點必須有地圖服務的識別碼",
  });

export const itemInput = createInsertSchema(items, {
  title: nonEmpty,
  time: itemTimeSchema.optional(),
  arrival: arrivalSchema.optional(),
  actual: actualSchema.optional(),
  choicePlaceIds: z.array(z.uuid()).min(2).optional(),
})
  .omit({ id: true, updatedAt: true })
  .refine((i) => i.lodgingAction == null || i.kind === "lodging", {
    message: "入住與退房只能用在住宿項目",
  });

export const tripPlaceInput = createInsertSchema(tripPlaces, {
  sections: placeCardSectionsSchema.optional(),
})
  .omit({ id: true })
  .refine(
    (c) => (c.ticketInfo == null && c.hoursInfo == null) || c.infoFetchedAt != null,
    { message: "門票與開放時間必須附上取得日期" },
  );

export const tipSectionInput = createInsertSchema(tipSections, {
  title: nonEmpty,
  items: tipItemsSchema.optional(),
}).omit({ id: true });

export const transitLineInput = createInsertSchema(transitLines, {
  name: nonEmpty,
}).omit({ id: true });

export const bookingInput = createInsertSchema(bookings, {
  costAmount: z.string().regex(/^\d+(\.\d{1,2})?$/, "金額格式不正確").optional(),
  costCurrency: z.string().length(3).optional(),
})
  .omit({ id: true, createdAt: true })
  .refine((b) => b.kind !== "lodging" || !!b.placeId, {
    message: "住宿訂位必須指定地點",
  })
  .refine((b) => b.costAmount == null || b.costCurrency != null, {
    message: "有金額就必須有幣別",
  });
