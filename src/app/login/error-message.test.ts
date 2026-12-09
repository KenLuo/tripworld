import { describe, expect, it } from "vitest";

import { NOT_INVITED_MESSAGE } from "@/auth/auth";

import { loginErrorMessage } from "./error-message";

describe("登入頁的錯誤說明", () => {
  it("名單外的信箱顯示邀請名單的說明", () => {
    expect(loginErrorMessage("not_invited")).toBe(NOT_INVITED_MESSAGE);
  });

  it("登入流程中斷（含預覽網址代轉失敗）請使用者再登入一次", () => {
    expect(loginErrorMessage("state_mismatch")).toContain("請再登入一次");
    expect(loginErrorMessage("payload_expired")).toContain("請再登入一次");
  });

  it("在 Google 按取消", () => {
    expect(loginErrorMessage("access_denied")).toContain("已取消");
  });

  it("其他代碼沿用原本的說明", () => {
    expect(loginErrorMessage("unable_to_get_user_info")).toContain("邀請名單");
  });
});
