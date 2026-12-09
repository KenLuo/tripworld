import { describe, expect, it } from "vitest";

import { classifyResponse } from "./outbox-rules";

describe("待送佇列依回應決定下一步", () => {
  it("成功就移出佇列", () => {
    expect(classifyResponse(200)).toEqual({ kind: "done" });
  });

  it("登入過期與伺服器暫時的錯誤保留在佇列，稍後再送", () => {
    expect(classifyResponse(401, "請先登入")).toEqual({ kind: "retry", blocked: "login" });
    for (const status of [408, 429, 500, 502, 503]) expect(classifyResponse(status)).toEqual({ kind: "retry", blocked: "server" });
  });

  it("規則或權限被拒絕時標示原因，不再送", () => {
    expect(classifyResponse(422, "提醒不需要打卡")).toEqual({ kind: "failed", error: "提醒不需要打卡" });
    expect(classifyResponse(403, "只有同行成員可以記錄旅途")).toEqual({ kind: "failed", error: "只有同行成員可以記錄旅途" });
    expect(classifyResponse(413)).toEqual({ kind: "failed", error: "伺服器拒絕了這筆記錄（413）" });
  });
});
