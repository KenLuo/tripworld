import { describe, expect, it } from "vitest";

import { itemStatus } from "./record-status";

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
