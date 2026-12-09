import { describe, expect, it } from "vitest";

import { journalStats } from "./journal";

const record = (status: "as_planned" | "changed" | "skipped" | "unplanned" | null, at: string, note: string | null = null, photos = 0) => ({
  status,
  recordedAt: at,
  note,
  photos: Array.from({ length: photos }),
});

describe("整趟的計畫與實際統計", () => {
  it("依各項目最後的狀態計數；未記錄只算主行程且不算提醒；短文與照片逐筆加總", () => {
    const stats = journalStats([
      {
        primary: {
          items: [
            { kind: "sight", records: [record("as_planned", "2027-02-04T10:00:00Z", "很美", 2)] },
            { kind: "meal", records: [record("as_planned", "2027-02-04T12:00:00Z"), record("changed", "2027-02-04T13:00:00Z", "換一家")] },
            { kind: "sight", records: [record("skipped", "2027-02-04T15:00:00Z")] },
            { kind: "meal", records: [record("unplanned", "2027-02-04T18:00:00Z", "路邊小店", 1)] },
            { kind: "sight", records: [] },
            { kind: "note", records: [] },
            // 只有照片的記錄不改變狀態
            { kind: "shopping", records: [record(null, "2027-02-04T16:00:00Z", null, 3)] },
          ],
        },
        alternates: [{ items: [{ kind: "sight", records: [record("as_planned", "2027-02-04T11:00:00Z")] }, { kind: "sight", records: [] }] }],
      },
    ]);
    expect(stats).toEqual({ as_planned: 2, changed: 1, skipped: 1, unplanned: 1, unrecorded: 2, notes: 3, photos: 6 });
  });
});
