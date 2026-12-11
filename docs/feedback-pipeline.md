# 回饋自動開發流程規格

狀態：規格定案（2026-12-09）。步驟 1（畫面回饋建立 issue）、步驟 2（AI 開發 workflow）已實作；步驟 3（以真實 issue 端對端驗證）尚未進行，第 10 節的待查證項目在步驟 3 確認。

## 1. 目的

擁有者在畫面上隨時送出回饋，系統自動建立 GitHub issue，由 Claude Code 在 GitHub Actions 中領取、開發、測試並開合併請求，附上驗收證據通知擁有者。擁有者在 GitHub App 核准後自動合併到 `main`。

## 2. 流程總覽

```
畫面回饋（擁有者）
  → API 建立 GitHub issue（自動加 ai:ready）
  → AI 工作 workflow：檢查上限 → 領取 → 開發 → 測試 → 開 PR
  → CI（lint、typecheck、test、build、e2e）＋ 路徑檢查
  → 截圖貼到 PR 留言、Vercel 預覽網址（擁有者要求時加錄影，存 artifact）
  → 指定擁有者為審查者（GitHub App 推播）
  → 擁有者 Approve → CI 通過後自動 squash 合併 → 下一個定時部署（台灣 12:00、18:00、23:00）上線正式環境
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
| `ai:ready` | 交給 AI 的入口：回饋自動加上，或擁有者手動加上。佇列收到後改成 `ai:queued` |
| `ai:queued` | 在佇列中等待（一次只跑一個、待驗收已滿、或等待中的修改） |
| `ai:working` | AI 正在處理 |
| `ai:needs-owner` | 需要擁有者決定（需求不清、敏感區域、退回超過 3 輪） |
| `ai:failed` | 逾時或 CI 無法通過 |
| `ai:pr` | AI 開的 PR |
| `ai:sync` | AI 的 PR 與 main 衝突，等待自動同步（合併 main 並解決衝突，不算退回輪數） |

## 5. AI 工作範圍

可以直接開發到開 PR：介面文字、版面、樣式、一般錯誤、不涉及下列區域的小型功能。

只提方案、不改程式（留言後加 `ai:needs-owner`；留言最後附一段提示詞，擁有者可直接貼到 Claude Code 自己處理）：

- 資料庫結構：`src/db/schema.ts`、`drizzle/`
- 權限與登入：`src/auth/`
- Google Places：`src/places/`
- CI 與 workflow：`.github/`
- 新增或升級套件：`package.json`、`package-lock.json`
- 部署設定與工作守則：`vercel.json`、`CLAUDE.md`、`AGENTS.md`
- 這套流程本身：`src/ai-pipeline/`、`scripts/ai-*`
- 規格未寫、需要產品判斷的需求
- 預估修改超過約 10 個檔案

除了在 AI 的指示中寫明，CI 另加一道**路徑檢查**：分支名稱以 `ai/` 開頭或作者是 `claude[bot]` 的 PR，只要修改上列路徑就判定失敗。指示可能被忽略，路徑檢查才是強制的控制。禁改清單在 `src/ai-pipeline/rules.ts`，檢查程式 `scripts/ai-guard.ts`；CI 從目標分支（main）取出這兩個檔執行，PR 裡對它們的修改不會生效。

## 6. 執行與上限

| 規則 | 數值 |
|---|---|
| 同時執行的 AI 工作 | 1 個（由佇列判斷，`ai:working` 存在時不啟動新的） |
| 單次工作時間 | 60 分鐘，並限制對話輪數；超過即停 |
| 待驗收 AI PR 上限 | 5 個；達到上限時新 issue 改標 `ai:queued` |
| 自動遞補 | AI 工作結束、擁有者核准或關閉 AI PR 時，佇列啟動下一件（先進先出；同步 main 最優先，其次修改既有 PR） |
| 自動同步 main | 每次佇列執行都檢查等待驗收的 AI PR，與 main 衝突的標 `ai:sync`，由 AI 以 `sync` 模式合併 main 並解決衝突（不改功能、不附截圖、不算退回輪數，但計入每日次數）。核准事件會先等該 PR 合併（最多約 2 分鐘）再檢查。2026-12-11 #117 因 #118 先合併而衝突、核准後無法合併，因此加入 |
| 手動加入 | 擁有者隨時可把 issue 標成 `ai:ready` |
| 保險 | 每次執行都補收擁有者加上、但還沒進佇列的 `ai:ready`（事件觸發的執行可能被取代而取消，2026-12-09 #78 實際發生）；每 6 小時檢查一次佇列；`ai:working` 卻沒有執行中的工作超過 15 分鐘，改標 `ai:failed` |
| 每日安全上限 | 20 次（台灣日期，含失敗與修改），只用來防止失控。被擋住時在排隊中的 issue 留言說明（每件每天一次），台灣時間 00:05 的排程讓它們自動開始 |
| 不計入待驗收上限 | Draft PR、`ai:failed` 的 PR |
| 模型 | Opus |
| 計費 | Claude 訂閱的 OAuth token（`CLAUDE_CODE_OAUTH_TOKEN`）；若不適用則改用 API 金鑰並另訂費用上限 |

上限判斷放在 `src/ai-pipeline/rules.ts` 的 `LIMITS`，由 `.github/workflows/ai-queue.yml` 執行 `scripts/ai-queue.ts`，不放在 `src/usage/quotas.ts`；調整數值需修改程式。

### 實作

| 檔案 | 用途 |
|---|---|
| `.github/workflows/ai-queue.yml` | 佇列：接收事件、放進佇列、挑下一件，以 `workflow_dispatch` 啟動開發（以 `GITHUB_TOKEN` 改標籤不會觸發其他 workflow，`workflow_dispatch` 是例外）。AI 開發結束時由 `ai-dev.yml` 最後一步以 `workflow_dispatch` 叫佇列（`GITHUB_TOKEN` 啟動的 workflow 結束時不會發出 `workflow_run` 事件，2026-12-09 實測） |
| `.github/workflows/ai-dev.yml` | 開發：切分支、執行 Claude Code Action、讀結構化結果、截圖（要求時加錄影）、留言、請審查、啟用自動合併、失敗處理 |
| `.github/ai/prompt.md` | 給 AI 的工作指示 |
| `scripts/ai-queue.ts`、`scripts/ai-guard.ts`、`src/ai-pipeline/rules.ts` | 佇列邏輯、路徑檢查、共用規則（以 Node 直接執行 TypeScript，不需 `npm ci`） |
| `e2e/evidence.ts` | 端對端測試裡的驗收截圖（`AI_EVIDENCE=1` 時才存） |

## 7. 驗收證據與通知

1. **Vercel 預覽網址**（主要依據）：Preview 環境使用獨立的 Neon 資料庫分支。驗收留言直接貼出網址（取自 Vercel 在 PR 的留言，分支固定網址）。
2. **截圖**：AI 為該 issue 新增或修改端對端測試，在關鍵步驟以手機尺寸截圖；workflow 把截圖提交到 `ai-evidence` 分支，在 PR 留言引用。該分支根目錄放 `vercel.json`（`git.deploymentEnabled: false`），不觸發 Vercel 部署。
3. **錄影**：預設不錄（2026-12-09 擁有者決定）。擁有者在 issue 或留言明確要求時，AI 在結構化輸出回報 `record_video: true`，workflow 以 `AI_EVIDENCE_VIDEO=1` 讓 Playwright 錄影，以 Actions artifact 保存（14 天），PR 留言附連結。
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
| 驗收不滿意 | 擁有者按 Request changes 並寫原因（不需要 `@claude`），或在 PR 留言加 `@claude`；AI 在同一分支修改、重跑 CI、更新截圖、再請審查；最多 3 輪，超過改標 `ai:needs-owner` 由擁有者處理 |
| 合併後正式環境出錯 | 不交給 AI。用 GitHub Revert 產生還原 PR 後核准，再手動執行「定時部署正式環境」讓還原立即上線；緊急時先用 Vercel 回到上一版部署 |

### 已知的取捨

- 自動合併由 `GITHUB_TOKEN` 執行，合併後的事件不會觸發其他 workflow：`main` 的 CI（push）與清除預覽部署（`cleanup-preview.yml`）不會為 AI 的 PR 執行。CI 已在 PR 上跑過；預覽部署需另行清除。
- 同樣原因，程式庫的「合併後自動刪除分支」不會刪 AI 的 `ai/*` 分支（2026-12-10 發現 17 條留存），Neon 整合因此不清除對應的預覽資料庫分支，直到超出分支上限。改由 `.github/workflows/delete-merged-branches.yml` 每小時刪除 PR 已合併的分支，刪除前也清除該分支的 Vercel 預覽部署。
- 正式環境改為定時部署（2026-12-10，`.github/workflows/deploy-production.yml`）：合併後要等下一個排程才上線，驗收正式環境的時間點隨之延後。要立即上線就手動執行該工作。合併由 `GITHUB_TOKEN` 執行不影響定時部署，因為它不是由合併事件觸發。
- AI 推送與開 PR 用 Claude GitHub App 的身分（由 Action 提供）；佇列、留言、截圖分支與失敗處理用 `GITHUB_TOKEN`。
- 同樣因為自動合併由 `GITHUB_TOKEN` 執行，GitHub 不會依 PR 的 `Closes #N` 關閉 issue（2026-12-09 #56 發現）。佇列每次執行時會把 AI PR 已合併、但還開著的 issue 關閉並留言。

## 10. 待查證

- 2026-12-09 以 #53 實際驗證（#56）：訂閱 OAuth token 可在 Action 使用；AI 以 `claude[bot]` 推送與開 PR，會觸發 CI；CI 的 AI 修改範圍檢查有執行；截圖、錄影、驗收留言、指定審查者、自動合併、核准後佇列啟動下一件、失敗後留言 `@claude` 重試，都正常。
- 訂閱的 OAuth token 是否有使用條款上的限制：未查證。
- Claude Code Action 在 `workflow_dispatch`（automation 模式）下以 OIDC 取得 Claude GitHub App 的權杖：2026-12-09 第一次執行已確認。是否以它設定 git 推送與 `gh`，使 AI 推送與開 PR 能觸發 CI：待確認。
- Action 預設拒絕機器人啟動的工作；`workflow_dispatch` 由佇列以 `GITHUB_TOKEN` 啟動，需設定 `allowed_bots: github-actions`（第一次執行時發現）。
- `--allowedTools` 清單是否足夠（例如 `gh api` 的模式比對）。
- 佇列只接受 repo 擁有者的動作（`sender` 比對），不依賴 Action 自己的寫入權限檢查；開放給其他人前要重新設計放行閘門。
- `ai-evidence` 分支上的圖片在 GitHub App 的 PR 留言中可以正常顯示（私有 repo）：2026-12-09 擁有者確認。
- 本帳號方案的 Actions 每月免費分鐘數，以及每則 issue 實際耗用的分鐘數。
- Vercel Hobby 方案的部署回滾範圍。

## 11. 後續

- 擁有者實際使用幾次後，評估開放給同行編輯者與訪客（見第 3 節的前提）。
- 第二版評估回饋附截圖（隱私處理、存放位置）。
