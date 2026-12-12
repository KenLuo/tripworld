# TripWorld

開工前先讀本檔與 `AGENTS.md`（工作守則），目前進度見 `HANDOFF.md`，檔案清單見 `FILES.md`。

## 系統目的與使用者

- 旅程規劃與記錄的 Web App：以行程表為核心，AI 以「變更提案」協助，規劃、旅途中查看、事後記錄都在同一份資料上完成。
- 使用者：擁有者本人與同行家人（自用）。第一個里程碑是成為崴浤（資訊服務公司）的展示作品。對外營運或白標尚未決定。
- 帳號採邀請制，行程角色為擁有者、同行編輯者、訪客（憑密碼連結唯讀）。
- 驗收旅行：2027-02-03 出發，2/28 或 3/1 回到台灣，目的地葡萄牙（第二選擇希臘）。
- 規格正本在 `docs/`，以 `docs/product-spec.md` 與 `docs/data-model.md` 為準。

## 技術棧與版本

版本取自 `package.json`（2026-11-30）。

| 項目 | 版本或說明 |
|---|---|
| Node.js | 22（CI 與開發環境） |
| Next.js | 16.4.6，App Router，啟用 `cacheComponents` 與 Turbopack |
| React | 19.3.0 |
| TypeScript | ^5，`strict` |
| Tailwind CSS | 4.3.3 |
| PostgreSQL | Neon 託管，區域新加坡；版本待確認。CI 用 17，開發時用 16 驗證過 |
| 資料存取 | drizzle-orm ^0.45.4、drizzle-kit ^0.31.11、pg ^8.23.1 |
| 驗證 | zod ^4.6.7、drizzle-zod ^0.8.3 |
| 測試 | Vitest ^5.1.2；端對端 @playwright/test 1.63.0（與環境預裝的瀏覽器版本一致） |
| 部署 | Vercel（Hobby 方案），運算區域 `sin1`；正式環境定時部署（`.github/workflows/deploy-production.yml`） |
| 自動檢查 | GitHub Actions（`.github/workflows/ci.yml`） |

已接入：Better Auth 1.7 加 Google 登入（`better-auth` 1.7.29）、Google Places API（新版，`src/places/provider.ts`）、Claude API（`@anthropic-ai/sdk` 1.15.0，模型 `claude-opus-5-5`，`src/ai/`）。Open-Meteo 天氣預報（`src/weather/`，不需金鑰）。Cloudflare R2（`src/storage/s3.ts`，自己簽章，不用 SDK）。圖像生成：OpenAI 與 Google Gemini 都接上（`src/illustrations/`，只用 fetch），試產後以 `ILLUSTRATION_PROVIDER` 選定。理由與價格見 `docs/vendors.md`。

## 目錄結構與各模組職責

| 路徑 | 職責 |
|---|---|
| `src/app/` | Next.js 頁面與路由：首頁、`login`、`wishes`（願望清單）、`trips`（行程列表、建立行程、行程頁的城市段與成員、`[tripId]/view` 手機閱覽頁（含旅途記錄的打卡與短文）、`[tripId]/journal` 旅途回顧（計畫與實際對照）、`[tripId]/tips` 行程資訊、`[tripId]/share` 分享連結管理）、`s/[slug]`（訪客憑密碼看的分享頁，含 `journal` 回顧）、`admin/invites`（邀請名單與一次性邀請連結）、`join/[token]`（邀請連結落地頁）、`admin/usage`（用量與上限）、`admin/illustrations`（示意圖試產比較）、`api/auth/[...all]`（登入端點）、`api/health/db`、`api/health/auth`（登入設定檢查，比對代轉密碼指紋）、`api/trips/[tripId]/daily-batch`（一鍵排行程逐段執行）、`api/trips/[tripId]/photos`（旅途照片上傳）、`api/trips/[tripId]/records`（離線佇列送出記錄）、`api/trips/[tripId]/export`（行程備份下載）、`trips/[tripId]/preflight`（出發前檢查）、`brand/[file]`（網站與主畫面圖示，依當天季節產生） |
| `src/app/trips/actions.ts`、`[tripId]/days/actions.ts` | 行程畫面與每日畫面的 Server Action：一律經 `action-utils.ts` 的 `authorize()`（權限模組）再經核心邏輯寫入 |
| `src/app/trips/[tripId]/days/` | 每日畫面（T9）：時段分組（`periods.ts`）、項目表單、備案、未排入、匯入確認信（`arrangements-dialog.tsx`） |
| `src/app/_ui/` | 共用介面：頂端列、圖示、季節配色（`season.ts`）、長行程的城市快捷列（`city-jump.tsx`）、等待 AI 的整頁遮罩（`busy-overlay.tsx`）、網址轉連結（`linked-text.tsx`）、標誌（`logo-art.ts` 為圖形唯一來源，四季版本依台灣日期自動切換；`logo.tsx`） |
| `src/auth/` | 登入（`auth.ts`，預覽網址的 Google 登入經正式網站代轉，`OAUTH_PROXY_SECRET`；`session.ts`、`client.ts`）、邀請名單（`invites.ts`）、一次性邀請連結（`invite-links.ts`，落地頁 `src/app/join/[token]/`，代碼經 OAuth 狀態的伺服器區帶過 Google 往返）、權限判斷的唯一模組（`permissions.ts`）、密碼分享（`share.ts`：密碼雜湊、嘗試次數與暫停、訪客憑證簽章） |
| `src/lib/db.ts` | PostgreSQL 連線池，第一次查詢時才建立 |
| `src/db/schema.ts` | 資料表定義（34 張；一次性邀請連結 `invite_link`；旅途記錄 `item_record`（項目上的 `actual` 欄位停用），訂位含機票、住宿、門票、交通票與核對狀態，草案含已確定的安排與提問，含登入用的 3 張、地點查詢快取 `place_lookup`、行程草案 `trip_draft` 與其版本、AI 用量 `ai_call`、住宿建議 `lodging_advice`、一鍵排行程的批次 `daily_batch` 與 `daily_batch_segment`、天氣用量 `weather_usage`），唯一的結構來源 |
| `src/db/json-types.ts` | jsonb 欄位的格式定義（zod）與型別 |
| `src/db/validation.ts` | 由資料表定義產生的輸入驗證規則 |
| `src/db/rules.ts` | 跨多列的規則（晚數總和、唯一主版本、座標快取期限、日期推算） |
| `src/db/client.ts` | `getDb()` 與 `createDb(pool)` |
| `src/trip/core.ts` | 行程核心邏輯。行程資料的一切修改都經由這裡（含成員增減） |
| `src/trip/read.ts` | 畫面用的讀取查詢（行程列表、行程頁、旅途記錄），依 Actor 過濾 |
| `src/trip/record-status.ts` | 項目的旅途記錄狀態（最後一筆有狀態的記錄為準），畫面共用 |
| `src/trip/journal.ts` | 旅途回顧的整趟統計（四種狀態、未記錄、短文、照片） |
| `src/trip/visits.ts`、`visit-label.ts` | 造訪紀錄（#122）：不另存資料表，由旅途記錄推算每個地點去過幾趟（同行任一成員打卡就算全家、只看本人參加過的行程）；二訪三訪標記、給 AI 排行程的背景 |
| `src/trip/travel-view.ts` | 手機閱覽頁（`src/app/trips/[tripId]/view/`）的整趟資料，依 Actor 過濾、不含座標，離線也用這一份 |
| `src/ai/` | AI 呼叫：骨架提案（`skeleton.ts`、`skeleton-model.ts`）、建立行程的草案（`draft.ts`、`draft-model.ts`）、卡片諮詢（`consult.ts`、`consult-model.ts`）、每日提案（`daily.ts`、`daily-model.ts`）、規劃前的提問（`interview.ts`，Sonnet，不計入每日次數）、一鍵排整趟每日行程（`daily-batch.ts`，由路由處理器 `src/app/api/trips/[tripId]/daily-batch/` 逐段推動）、景點卡與住宿建議（`cards.ts`、`cards-model.ts`，網路搜尋）、未排入貼地圖連結由 AI 填寫與排入最佳時間（`intake.ts`、`intake-model.ts`）、補記的 AI 整理（`record-assist.ts`、`record-assist-model.ts`，只產出草稿，確認後經 core 的 `addItemDetails`、`fillTripPlace` 寫入，景點卡只補空白欄位）、行程背景整理（`context.ts`，附使用者指定地點的位置）、共用呼叫（`claude.ts`）、每日次數上限與每趟搜尋上限（`quota.ts`，數值經 `src/usage/quotas.ts`）、用量與費用（`usage.ts`、`pricing.ts`，價格需人工維護） |
| `src/app/trips/drafts/` | 行程草案頁與其 Server Action；草案只屬於建立者 |
| `src/app/trips/[tripId]/places/` | 「景點與住宿」分頁：景點卡（T11）、AI 寫卡與住宿建議（T15） |
| `src/bookings/` | 已確定的安排（機票、住宿、門票、交通票）：格式與衝突檢查（`arrangement.ts`）、行程訂位與對應項目（`bookings.ts`）、確認信解析（`parse.ts`，原始檔不保存）與匯入（`import.ts`，由路由處理器 `src/app/api/import/` 逐份呼叫） |
| `src/proposals/` | 提案引擎（T12）：操作格式（`operations.ts`）、建立／採用／拒絕／整批還原、「第一次」的提案直接採用（`engine.ts`）、差異說明（`describe.ts`） |
| `src/wishes/wishes.ts` | 願望清單（T10）：加入、修改、刪除、放進行程；歸屬經權限模組檢查 |
| `src/places/service.ts` | 地點服務（T7）：`resolvePlace` 以名稱或連結查詢、快取、用量與上限；`purgeExpiredGeo` 清除逾期座標 |
| `src/places/provider.ts`、`links.ts` | Google Places 呼叫（只取識別碼與座標）、地圖連結解析 |
| `src/places/cities.ts` | 建立行程的城市：有金鑰時經地點服務，沒有時建為未驗證 |
| `src/app/api/cron/purge-geo/` | 每日清除逾期座標（Vercel Cron，`CRON_SECRET`；驗證共用 `src/app/api/cron/authorize.ts`） |
| `src/weather/` | 天氣預報（T20）：Open-Meteo 呼叫（`provider.ts`，位置用它自己的地名查詢，不用 Google 座標）、今天起七天內的日子與每趟每天上限（`service.ts`）、日期範圍（`window.ts`，畫面共用）；每日排程 `src/app/api/cron/weather/`，每日畫面「更新天氣」 |
| `src/photos/` | 旅途照片（里程碑三 T27）：手機端讀拍攝時間與縮小（`client.ts`）、伺服器重新壓縮並去除中繼資料、容量上限 `trip_storage`（MB）、簽章網址（`service.ts`） |
| `src/offline/` | 離線記錄（里程碑三 T28）：手機上的待送佇列（`outbox.ts`，IndexedDB；打卡、短文、照片、補記一律先放進來再依序送出）、依回應決定重送或標示失敗（`outbox-rules.ts`）；畫面在 `src/app/trips/[tripId]/view/outbox-ui.tsx` |
| `src/feedback/` | 畫面回饋（`feedback.ts`）：整理成 GitHub issue 並建立，路由 `src/app/api/feedback/`，頂端列按鈕 `src/app/_ui/feedback-button.tsx`；只有系統擁有者（管理者）可以送，權限 `assertCanSendFeedback`。AI 自動開發流程見 `docs/feedback-pipeline.md` |
| `src/ai-pipeline/rules.ts`、`scripts/ai-queue.ts`、`scripts/ai-guard.ts` | 回饋自動開發：AI 禁改路徑與佇列規則、佇列調度（`.github/workflows/ai-queue.yml`）、CI 的 AI 修改範圍檢查。AI 開發本身在 `.github/workflows/ai-dev.yml`，指示在 `.github/ai/prompt.md`，驗收截圖用 `e2e/evidence.ts` |
| `src/usage/` | 用量上限（里程碑三 T30）：六項上限的預設值與讀取、管理者調整（`quotas.ts`，各模組一律經 `quotaLimit()`）、管理頁的用量報表（`report.ts`） |
| `src/storage/s3.ts` | S3 相容儲存（R2）：上傳、刪除與限時簽章網址（AWS Signature V4）；環境變數 `R2_*` 不齊時停用 |
| `src/illustrations/` | 景點示意插畫（T23）：兩家圖像服務（`provider.ts`）、提示詞、壓縮、每個地點只畫一次、每趟上限（`service.ts`）、設定（`config.ts`）；畫面在 `src/app/trips/[tripId]/places/illustrations.tsx`，管理者的試產比較在 `src/app/admin/illustrations/` |
| `src/places/timezones.ts` | 依城市名稱判斷時區與英文名稱（常見旅遊城市對照表 `timezone-data.ts`） |
| `src/places/airports.ts` | 出發地機場對照表；依連線位置推定預設機場（台灣為桃園） |
| `src/trip/travel.ts` | 往返日期推算：離家日、抵達、搭回程、回到家 |
| `src/seed/` | 舊行程種子資料（廣島、曼谷）與載入程式，說明見 `docs/seed-data.md`；`long-trip.ts` 是端對端測試用的 26 天長行程（程式產生，不列入範例行程） |
| `src/test/db.ts` | 測試用臨時資料庫 |
| `e2e/`、`playwright.config.ts` | 端對端測試（Playwright，手機尺寸）；`e2e/prepare.ts` 重建測試資料庫並以資料庫直接建立登入狀態 |
| `drizzle/` | 遷移檔，由 `npm run db:generate` 產生，不手改 |
| `scripts/migrate.ts` | 套用遷移 |
| `scripts/seed.ts` | 載入種子資料 |
| `docs/` | 規格文件正本；`docs/reference/` 是兩趟舊行程的原始資料 |
| `neon.ts` | Neon CLI 的專案設定 |
| `vercel.json` | 框架、區域、建置指令 |

離線（T18）：`public/sw.js`（Service Worker，自己寫，不用套件；也存示意圖縮圖）、`src/app/manifest.ts`、`src/app/_ui/service-worker.tsx`；登出與登入前清除手機上存的頁面。尚未送出的旅途記錄（T28）登出時確認後清除，登入時保留（每筆記著是誰記的，只送本人的）。

出發前檢查（里程碑三 T31）：`src/trip/preflight.ts`（座標狀態、各服務設定，不呼叫外部服務）、`src/trip/backup.ts`（整趟行程匯出 JSON，不含座標；`tripPlaceIds` 也供更新座標用）、`restoreTripBackup`（`src/trip/core.ts`，指令 `npm run db:import-trip`，用 `IMPORT_DATABASE_URL`）、`refreshTripGeo`（`src/places/service.ts`）；畫面 `src/app/trips/[tripId]/preflight/`，下載 `src/app/api/trips/[tripId]/export/`，權限 `trip.export`（只有擁有者）。

端對端測試的伺服器以 `NODE_OPTIONS=--import e2e/fake-r2.mjs` 攔下送往假 R2 的上傳與刪除，並以 `e2e/fake-github.mjs` 攔下回饋建立 issue 的請求。

## 指令

```bash
npm install
npm run dev          # http://localhost:3000
npm run check        # 程式碼檢查 + 型別檢查 + 測試
npm run build
npm run test:e2e     # 端對端測試，需先 build，並需要 TEST_DATABASE_URL
npm run db:generate  # 修改 schema.ts 後產生遷移檔
npm run db:migrate   # 套用遷移，需要 DATABASE_URL_UNPOOLED
npm run db:seed      # 載入舊行程種子資料（可加 -- hiroshima 或 bangkok），寫入 DATABASE_URL
npm run db:import-trip -- 備份檔.json  # 匯回行程備份，寫入 IMPORT_DATABASE_URL
```

- 需要資料庫的測試要有 `TEST_DATABASE_URL`，指向一個可以建立資料庫的 PostgreSQL；未設定時那幾組測試會略過（不是通過）。
- 本機環境變數放 `.env.local`。登入 Neon CLI 後可用 `neon env pull` 取得 `DATABASE_URL` 與 `DATABASE_URL_UNPOOLED`。
- Vercel 建置指令是 `npm run db:migrate && npm run build`，每次部署前自動套用遷移。

### 部署方式（2026-12-10 起）

- `main` 合併後**不會**立即部署。`vercel.json` 的 `git.deploymentEnabled` 關閉 `main` 與 `claude/**` 的自動部署；正式環境由 `.github/workflows/deploy-production.yml` 在台灣時間 12:00、18:00、23:00 呼叫 Vercel Deploy Hook（Secret `VERCEL_DEPLOY_HOOK_URL`），`main` 自上次部署後沒有新 commit 就略過。
- 急著上線：在 GitHub Actions 手動執行「定時部署正式環境」。上次建置失敗或只改了 Vercel 環境變數時，勾選「強制部署」。
- 預覽部署：`ai/*` 等其他分支照舊自動建立（AI 開發的驗收依據）；`claude/**` 不建立，要看畫面請在本機或端對端測試確認。`ai-evidence` 分支以它自己的 `vercel.json` 停用部署。
- 原因：Hobby 方案每天 100 次部署、函式儲存空間 10 GB，逐次合併部署會用光（2026-12-09 一天 112 次）。合併後正式環境要等到下一個排程才會更新，遷移也是那時才套用。

## 程式風格與命名慣例

以下是現有程式碼的實際做法：

- 路徑別名 `@/*` 對應 `src/*`。
- TypeScript 用 camelCase；資料庫欄位由 Drizzle 的 `casing: "snake_case"` 自動轉換，資料表名稱用單數（`trip`、`trip_segment`）。
- 資料表的 Drizzle 變數用複數（`trips`、`tripSegments`）。
- 測試檔與原始檔同資料夾，檔名 `*.test.ts`，測試名稱用繁體中文描述行為。
- 程式註解與使用者看得到的文字用繁體中文（台灣用語）。
- 違反行程規則時丟出 `TripRuleError`，訊息為可直接顯示的中文。
- ESLint 採 `eslint-config-next`（core-web-vitals 與 typescript）。
- 提交訊息目前用繁體中文。是否定為規範：待確認。
- 程式碼格式化工具（如 Prettier）未設定：待確認。
- 介面色彩用 `globals.css` 的語意色（`bg-paper`、`bg-card`、`text-ink`、`text-muted`、`border-line`、`bg-brand`）與季節色（`season-*` class 搭配 `bg-season-soft` 等），不直接寫灰階色碼；需兼顧深色模式。
- 表單元件用 `field`、`btn-primary`、`btn-ghost` 共用樣式。
- Next 16 會把前一頁隱藏保留在畫面中，端對端測試的選取要限定在當前頁面的區塊內。

## 不可更動的限制

### 資安

- 金鑰只從環境變數讀取，不寫入程式、測試、文件、提交訊息。端點與紀錄不得輸出連線字串。
- 權限判斷集中於 `src/auth/permissions.ts`。`src/trip/core.ts` 不判斷權限；為它開對外入口（頁面、Server Action、路由）時，必須先以 `getActor()` 取得身分並經權限模組檢查。
- 第一版必須做對：登入驗證、分享密碼（伺服器端驗證並限制嘗試次數）、檔案存取權限（儲存桶不公開，限時簽章網址）。
- 分享時訂位代號、座位、房號、費用、成員姓名、旅途短文與打卡、旅途照片預設隱藏。

### 地圖服務條款（Google Places）

- 只保存地點識別碼（place_id）。
- 座標是快取，取得後 30 天必須清除。
- 不保存其回傳的名稱、營業時間、評價、照片；名稱由 AI 或使用者撰寫。
- 座標不得顯示在非 Google 的地圖上。

### 資料與流程

- 行程資料的修改一律經由 `src/trip/core.ts`；AI 只能產出變更提案（`createProposal`），不得直接寫入。
- AI 不得編造精確時間，沒有把握一律用時段。
- 資料庫結構變更一律走遷移檔。應用程式用 `DATABASE_URL`，遷移用 `DATABASE_URL_UNPOOLED`。
- 變更走分支與合併請求，不直接推送主分支。
- 照片上傳即壓縮，不保存原始檔。第一版不收影片。

### 相容性

- 元件維持標準、可搬遷：標準 PostgreSQL、S3 相容儲存、標準 Next.js。不採用綁定單一平台的資料庫或專屬服務。
- 這個版本的 Next.js 與舊版慣例不同（例如不能用 `export const dynamic`），寫程式前先查 `node_modules/next/dist/docs/`。
- 建置不得依賴連外下載（字型已改用系統字型）。

### 方案限制

- Vercel Hobby 與 Open-Meteo 免費層都限非商業用途。轉為公司對外展示前必須升級。

### 客戶要求

- 無。這是自用專案，沒有外部客戶。
