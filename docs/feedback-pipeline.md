# 回饋自動開發流程規格

狀態：規格定案（2026-12-09）。步驟 1（畫面回饋建立 issue）已實作；步驟 2（AI 開發 workflow）、步驟 3（端對端驗證）尚未開始。

## 1. 目的

擁有者在畫面上隨時送出回饋，系統自動建立 GitHub issue，由 Claude Code 在 GitHub Actions 中領取、開發、測試並開合併請求，附上驗收證據通知擁有者。擁有者在 GitHub App 核准後自動合併到 `main`。

## 2. 流程總覽

```
畫面回饋（擁有者）
  → API 建立 GitHub issue（自動加 ai:ready）
  → AI 工作 workflow：檢查上限 → 領取 → 開發 → 測試 → 開 PR
  → CI（lint、typecheck、test、build、e2e）＋ 路徑檢查
  → 截圖貼到 PR 留言、錄影存 artifact、Vercel 預覽網址
  → 指定擁有者為審查者（GitHub App 推播）
  → 擁有者 Approve → CI 通過後自動 squash 合併 → Vercel 部署正式環境
```

## 3. 回饋輸入（App 端）

- 回饋按鈕只對系統擁有者顯示。「擁有者」指管理者（`ADMIN_EMAILS`），不是行程的擁有者角色：家人自己建立行程也會成為那趟的擁有者。權限為 `src/auth/permissions.ts` 的 `assertCanSendFeedback`，伺服器端同樣檢查。
- 第一版不開放同行編輯者與訪客。開放前必須加上「擁有者手動加標籤才放行」的閘門；訪客端還要加防濫用機制。
- 欄位：

| 欄位 | 來源 | 說明 |
|---|---|---|
| 類型 | 使用者選擇 | 錯誤／改善建議／新功能，對應 issue 標籤 `type:bug`、`type:improvement`、`type:feature` |
| 描述 | 使用者輸入 | 必填 |
| 頁面路徑 | 自動 | 只帶路由與 ID，不帶行程內容 |
| 部署版本 | 自動 | `VERCEL_GIT_COMMIT_SHA` |
| 裝置與畫面寬度 | 自動 | User-Agent、viewport 寬高 |
| 時間 | 自動 | 台灣時間 |
| 環境 | 自動 | production 或 preview，對應標籤 `env:*` |

- 不附截圖（第二版再評估），不帶訂位代號、行程內容等資料進 GitHub。
- 憑證：`GITHUB_FEEDBACK_TOKEN`，fine-grained personal access token，只開本 repo 的 Issues 讀寫。只從環境變數讀取。設定方式見 `docs/setup-guide.md` 1.1。
- 只有正式環境（`VERCEL_ENV=production`）送出的回饋自動加 `ai:ready`；本機開發送出的只建立 issue，不自動開工。

## 4. 標籤

| 標籤 | 意義 |
|---|---|
| `ai:ready` | 可以由 AI 領取 |
| `ai:queued` | 待驗收 PR 已達上限，排隊中 |
| `ai:working` | AI 正在處理 |
| `ai:needs-owner` | 需要擁有者決定（需求不清、敏感區域、退回超過 3 輪） |
| `ai:failed` | 逾時或 CI 無法通過 |
| `ai:pr` | AI 開的 PR |

## 5. AI 工作範圍

可以直接開發到開 PR：介面文字、版面、樣式、一般錯誤、不涉及下列區域的小型功能。

只提方案、不改程式（留言後加 `ai:needs-owner`）：

- 資料庫結構：`src/db/schema.ts`、`drizzle/`
- 權限與登入：`src/auth/`
- Google Places：`src/places/`
- CI 與 workflow：`.github/`
- 新增或升級套件：`package.json`、`package-lock.json`
- 規格未寫、需要產品判斷的需求
- 預估修改超過約 10 個檔案

除了在 AI 的指示中寫明，CI 另加一道**路徑檢查**：`ai:pr` 標籤的 PR 只要修改上列路徑就判定失敗。指示可能被忽略，路徑檢查才是強制的控制。

## 6. 執行與上限

| 規則 | 數值 |
|---|---|
| 同時執行的 AI 工作 | 1 個（workflow `concurrency` 排隊） |
| 單次工作時間 | 60 分鐘，並限制對話輪數；超過即停 |
| 待驗收 AI PR 上限 | 5 個；達到上限時新 issue 改標 `ai:queued` |
| 自動遞補 | AI PR 合併或關閉時，最早的 `ai:queued` 改為 `ai:ready` |
| 手動插隊 | 擁有者隨時可把 issue 改標 `ai:ready` |
| 每日安全上限 | 10 則，只用來防止失控 |
| 不計入待驗收上限 | Draft PR、`ai:failed` 的 PR |
| 模型 | Opus |
| 計費 | Claude 訂閱的 OAuth token（`CLAUDE_CODE_OAUTH_TOKEN`）；若不適用則改用 API 金鑰並另訂費用上限 |

上限判斷放在 workflow，不放在 `src/usage/quotas.ts`；調整數值需修改 workflow 檔。

## 7. 驗收證據與通知

1. **Vercel 預覽網址**（主要依據）：Preview 環境使用獨立的 Neon 資料庫分支。
2. **截圖**：AI 為該 issue 新增或修改端對端測試，在關鍵步驟以手機尺寸截圖；workflow 把截圖提交到 `ai-evidence` 分支，在 PR 留言引用。
3. **錄影**：Playwright 錄影，以 Actions artifact 保存，PR 留言附連結。
4. **通知**：workflow 把擁有者設為審查者，由 GitHub App 推播。

## 8. 合併

- `main` 分支保護：必須通過 CI 與路徑檢查、必須有 1 個核准。
- AI 開 PR 時一併啟用 auto-merge（squash）。擁有者 Approve 是最後一個動作。
- PR 必須以 Claude GitHub App 的身分建立：以 `GITHUB_TOKEN` 建立的 PR 不會觸發 CI，且作者不能核准自己的 PR。

## 9. 失敗與退回

| 情況 | 處理 |
|---|---|
| 需求不清或屬敏感區域 | AI 在 issue 留言提問或提方案，加 `ai:needs-owner`；擁有者留言加 `@claude` 後繼續 |
| 逾時或 CI 無法通過 | 保留分支、開 Draft PR、留言說明卡點、加 `ai:failed`、通知擁有者 |
| 驗收不滿意 | 擁有者 Request changes 並寫原因（加 `@claude`）；AI 在同一分支修改、重跑 CI、更新截圖、再請審查；最多 3 輪，超過改標 `ai:needs-owner` |
| 合併後正式環境出錯 | 不交給 AI。用 GitHub Revert 產生還原 PR 後核准；緊急時先用 Vercel 回到上一版部署 |

## 10. 待查證

- 訂閱的 OAuth token 能否用於 Claude Code Action、是否有使用條款限制。
- Claude Code Action 的 `@claude` 觸發是否預設只接受有寫入權限的人。開放給同行編輯者或訪客前必須確認。
- `ai-evidence` 分支上的圖片能否在 GitHub App 的 PR 留言中正常顯示（私有 repo）。
- 本帳號方案的 Actions 每月免費分鐘數，以及每則 issue 實際耗用的分鐘數。
- Vercel Hobby 方案的部署回滾範圍。

## 11. 後續

- 擁有者實際使用幾次後，評估開放給同行編輯者與訪客（見第 3 節的前提）。
- 第二版評估回饋附截圖（隱私處理、存放位置）。
