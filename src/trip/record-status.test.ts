import { describe, expect, it } from "vitest";

import { itemStatus, statusUndo, type ToggleRecord } from "./record-status";

const rec = (over: Partial<ToggleRecord>): ToggleRecord => ({
  id: "r1",
  status: "as_planned",
  recordedAt: "2027-02-04T10:00:00.000Z",
  own: true,
  pending: false,
  hasContent: false,
  ...over,
});

describe("打卡按鈕再按一下", () => {
  it("目前狀態是本人記的同一個狀態：刪除那一筆", () => {
    expect(statusUndo([rec({})], "as_planned")).toEqual({ action: "remove", recordId: "r1" });
  });

  it("那一筆還有短文或照片時只清掉狀態", () => {
    expect(statusUndo([rec({ hasContent: true })], "as_planned")).toEqual({ action: "clear", recordId: "r1" });
  });

  it("尚未送出的就從待送佇列取消", () => {
    expect(statusUndo([rec({ pending: true })], "as_planned")).toEqual({ action: "cancel", recordId: "r1" });
  });

  it("按的是不同狀態、沒有狀態、或目前狀態是別人記的：照常新增", () => {
    expect(statusUndo([rec({})], "skipped")).toBeNull();
    expect(statusUndo([], "as_planned")).toBeNull();
    expect(statusUndo([rec({ own: false })], "as_planned")).toBeNull();
  });

  it("以最後一筆有狀態的為準", () => {
    const records = [
      rec({ id: "old", status: "as_planned" }),
      rec({ id: "new", status: "changed", recordedAt: "2027-02-04T11:00:00.000Z" }),
      rec({ id: "note", status: null, recordedAt: "2027-02-04T12:00:00.000Z", hasContent: true }),
    ];
    expect(statusUndo(records, "as_planned")).toBeNull();
    expect(statusUndo(records, "changed")).toEqual({ action: "remove", recordId: "new" });
  });
});

describe("項目的記錄狀態", () => {
  it("沒有記錄或只有短文時沒有狀態", () => {
    expect(itemStatus([])).toBeNull();
    expect(itemStatus([{ status: null, recordedAt: "2027-02-04T10:00:00.000Z" }])).toBeNull();
  });

  it("依記錄時刻取最後一筆有狀態的，不受傳入順序影響", () => {
    expect(
      itemStatus([
        { status: "changed", recordedAt: "2027-02-04T11:00:00.000Z" },
        { status: null, recordedAt: "2027-02-04T12:00:00.000Z" },
        { status: "as_planned", recordedAt: "2027-02-04T10:00:00.000Z" },
      ]),
    ).toBe("changed");
  });
});
