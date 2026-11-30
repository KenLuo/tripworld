import { describe, expect, it } from "vitest";

import { itemTimeSchema } from "./json-types";
import { itemInput, placeInput, tripInput, tripPlaceInput, tripSegmentInput } from "./validation";

const uuid = "11111111-1111-4111-8111-111111111111";

describe("itemTimeSchema", () => {
  it("接受鐘點與時段兩種形式", () => {
    expect(itemTimeSchema.safeParse({ type: "clock", start: "17:30" }).success).toBe(true);
    expect(itemTimeSchema.safeParse({ type: "slot", slot: "all_day" }).success).toBe(true);
  });

  it("拒絕格式錯誤的鐘點與不存在的時段", () => {
    expect(itemTimeSchema.safeParse({ type: "clock", start: "25:00" }).success).toBe(false);
    expect(itemTimeSchema.safeParse({ type: "clock", start: "5pm" }).success).toBe(false);
    expect(itemTimeSchema.safeParse({ type: "slot", slot: "teatime" }).success).toBe(false);
  });
});

describe("tripInput", () => {
  const base = { title: "廣島散步", startDate: "2026-06-04", totalNights: 5, timezone: "Asia/Tokyo" };

  it("接受完整的行程", () => {
    expect(tripInput.safeParse(base).success).toBe(true);
  });

  it("拒絕空白標題、錯誤日期與零晚", () => {
    expect(tripInput.safeParse({ ...base, title: "  " }).success).toBe(false);
    expect(tripInput.safeParse({ ...base, startDate: "2026/06/04" }).success).toBe(false);
    expect(tripInput.safeParse({ ...base, totalNights: 0 }).success).toBe(false);
  });
});

describe("tripSegmentInput", () => {
  const base = { tripId: uuid, order: 0, cityPlaceId: uuid, nights: 1 };

  it("拒絕零晚的城市段", () => {
    expect(tripSegmentInput.safeParse(base).success).toBe(true);
    expect(tripSegmentInput.safeParse({ ...base, nights: 0 }).success).toBe(false);
  });

  it("建議天數下限不可大於上限", () => {
    expect(
      tripSegmentInput.safeParse({ ...base, suggestedNightsMin: 4, suggestedNightsMax: 2 }).success,
    ).toBe(false);
  });
});

describe("placeInput", () => {
  it("已驗證的地點必須有識別碼", () => {
    const base = { kind: "sight", name: "嚴島神社" } as const;
    expect(placeInput.safeParse(base).success).toBe(true);
    expect(placeInput.safeParse({ ...base, verification: "verified" }).success).toBe(false);
    expect(
      placeInput.safeParse({
        ...base,
        verification: "verified",
        provider: "google",
        providerPlaceId: "abc",
      }).success,
    ).toBe(true);
  });
});

describe("itemInput", () => {
  const base = { tripId: uuid, kind: "sight", title: "嚴島神社", source: "user" } as const;

  it("入住與退房只能用在住宿項目", () => {
    expect(itemInput.safeParse({ ...base, lodgingAction: "check_in" }).success).toBe(false);
    expect(
      itemInput.safeParse({ ...base, kind: "lodging", lodgingAction: "check_in" }).success,
    ).toBe(true);
  });

  it("擇一選項至少要有兩個候選地點", () => {
    expect(itemInput.safeParse({ ...base, choicePlaceIds: [uuid] }).success).toBe(false);
    expect(itemInput.safeParse({ ...base, choicePlaceIds: [uuid, uuid] }).success).toBe(true);
  });

  it("時間欄位套用時段與鐘點的格式規則", () => {
    expect(itemInput.safeParse({ ...base, time: { type: "clock", start: "9:00" } }).success).toBe(false);
  });
});

describe("tripPlaceInput", () => {
  it("門票與開放時間必須附上取得日期", () => {
    const base = { tripId: uuid, placeId: uuid, source: "ai" } as const;
    expect(tripPlaceInput.safeParse({ ...base, ticketInfo: "成人 ¥300" }).success).toBe(false);
    expect(
      tripPlaceInput.safeParse({ ...base, ticketInfo: "成人 ¥300", infoFetchedAt: new Date() }).success,
    ).toBe(true);
  });
});
