<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## TripWorld 工作守則

開工前先讀 `docs/product-spec.md` 與 `docs/data-model.md`；任務內容與驗收條件在 `docs/milestone-1.md`。`docs/` 是文件的唯一正本。

- **流程**：變更走分支與合併請求，不直接推送主分支。提交前執行 `npm run check` 與 `npm run build`，四項都要通過。
- **測試**：新增的邏輯必須附測試（Vitest，檔名 `*.test.ts`，與原始檔同資料夾）。
- **資料庫**：結構變更一律以遷移檔進行，不手動改資料庫。應用程式查詢用 `DATABASE_URL`，遷移用 `DATABASE_URL_UNPOOLED`。
- **權限**：誰能讀寫什麼只在單一模組判斷，其他程式一律呼叫它，不自行比對角色。
- **行程資料**：一切修改經由行程核心邏輯；AI 只能產出變更提案，不得直接寫入行程。
- **地圖服務**：只保存地點識別碼；座標是 30 天期限的快取；不保存其回傳的名稱、營業時間、照片。細節見 `docs/data-model.md` 第 3 節。
- **機密**：金鑰只從環境變數讀取，不寫入程式、測試、文件或提交訊息；端點與紀錄不得輸出連線字串。
- **介面文字**：繁體中文（台灣用語）。
- **不確定時**：規格沒寫或互相矛盾，先提出問題，不自行擴大範圍。
