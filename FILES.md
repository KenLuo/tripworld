# TripWorld 檔案清單

- 日期：2026-12-08
- 範圍：`main` 的全部檔案（#1 至 #20 已合併），加上分支 `claude/optimistic-franklin-iyw135` 新增與修改的檔案（標示 U）
- 所有程式檔都已完整提交到 `KenLuo/tripworld`，**沒有只存在於對話中的片段**
- 「產出」欄：對話階段、最後修改的提交、所屬合併請求

## 對話階段對照

| 代號 | 日期 | 對話內容 | 提交 | 合併請求 |
|---|---|---|---|---|
| A | 11/30 | 建立部署骨架並接上 Neon | `5ce7432` | 直接提交 |
| B | 11/30 | 修正 Vercel 整站 404 | `0cf44d0` | 直接提交 |
| C | 11/30 | 補完 T2：文件、測試、CI | `7e0dcbb`、`f9e2ede`、`5693ca4` | #1 |
| D | 11/30 | T3：資料庫結構與遷移 | `09e1fac`、`f497e17`、`ff7cf1e` | #2 |
| E | 11/30 | T5：行程核心邏輯 | `c8c7c5f` | #3 |
| F | 11/30 | 移轉交接 | 分支 `handoff` | #4 |
| G | 11/30 | 修正測試收尾的偶發錯誤 | 分支 `fix-test-teardown` | #5 |
| H | 11/30 | T6：舊行程種子資料（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #6 |
| I | 11/30 | T4：登入與權限（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #7、#8 |
| J | 11/30 | T8：骨架畫面與端對端測試（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #9 |
| K | 11/30 | 介面改版、時區自動判斷、T9 每日畫面（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #10 |
| L | 11/30 | T7 地點服務（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #11 |
| M | 11/30 | T10 願望清單（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #11 |
| N | 11/30 | T12 提案引擎（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #11 |
| O | 12/01 | T13 AI 骨架提案（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #12 |
| P | 12/01 | 建立行程的 AI 草案、AI 以已規劃內容為背景、卡片的 AI 諮詢（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #13 |
| Q | 12/01 | AI 用量與費用、出發地與往返日期、城市名稱、草案列表（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #14 |
| R | 12/01 | T14 AI 每日提案、T11 景點卡頁、T15 AI 景點卡與住宿建議（Claude Code 雲端工作階段） | 分支 `claude/upbeat-keller-yoewqg` | #16 |
| S | 12/02 | 一鍵排整趟每日行程（Claude Code 雲端工作階段） | 分支 `claude/bold-brown-66230a` | #17 |
| T | 12/08 | 已確定的安排、匯入確認信、規劃前的提問（Claude Code 雲端工作階段） | 分支 `claude/pensive-ptolemy-rzxlt7` | #20 |
| U | 12/08 | 第一次的 AI 提案直接採用與標示、景點卡官網與照片連結、原頁面景點卡與問 AI、備案 AI、住宿加入行程、等待動畫、跨時段拖曳（Claude Code 雲端工作階段） | 分支 `claude/optimistic-franklin-iyw135` | #21、#23 |
| T | 12/02 | 合併後清除 Vercel 預覽部署（Claude Code 雲端工作階段） | 分支 `claude/ecstatic-wright-avmq6c` | #18 |
| V | 12/08 | 交接更新；一鍵排整趟時超過 7 天的城市段拆批；里程碑二 T17 手機閱覽頁、T21 行程資訊頁（Claude Code 雲端工作階段） | 分支 `claude/tender-keller-1rfmsh` | #24 至 #31 |
| W | 12/08 | 里程碑二 T18 離線：Service Worker、加入主畫面、離線提示（Claude Code 雲端工作階段） | 分支 `claude/tender-keller-1rfmsh` | #32 |
| X | 12/09 | 里程碑二 T19 密碼分享（Claude Code 雲端工作階段） | 分支 `claude/tender-keller-1rfmsh` | #33 |
| Y | 12/09 | 里程碑二 T20 天氣預報（Claude Code 雲端工作階段） | 分支 `claude/tender-keller-1rfmsh` | #34 |
| Z | 12/09 | 里程碑二 T22 長行程的瀏覽檢查（Claude Code 雲端工作階段） | 分支 `claude/tender-keller-1rfmsh` | #35 |
| AA | 12/09 | 標誌與網站圖示，依季節自動切換（Claude Code 雲端工作階段） | 分支 `claude/eloquent-cerf-i2761j` | #36 |
| AB | 12/09 | 里程碑二 T23 示意插畫（Claude Code 雲端工作階段） | 分支 `claude/tender-keller-1rfmsh` | #37 |
| AC | 12/09 | 回饋自動開發流程：規格與步驟 1 畫面回饋（Claude Code 雲端工作階段） | 分支 `claude/relaxed-knuth-d3ufc2` | #50 |
| AD | 12/09 | 回饋自動開發流程步驟 2：AI 佇列與開發 workflow（Claude Code 雲端工作階段） | 分支 `claude/relaxed-knuth-d3ufc2` | 待建立 |
| AE | 12/12 | #122：行程分頁列置頂、補記的 AI 整理、造訪紀錄（二訪、三訪）與排行程排除去過的景點（Claude Code 雲端工作階段） | 分支 `claude/quirky-cray-e3x0ul` | 待建立 |

文件內容多數源自 11/27 的規劃對話，11/30 才入庫。

## 1. 交接文件

| 路徑 | 用途 | 產出 |
|---|---|---|
| `CLAUDE.md` | 給 Claude Code 長期讀取的專案說明 | F 建立，H、I 修改 |
| `HANDOFF.md` | 進度交接 | F 建立，G、H、I 修改 |
| `FILES.md` | 本清單 | F |
| `AGENTS.md` | Next.js 的提醒（由 `next dev` 維護的區塊）加專案工作守則 | A 建立，C 修改 |
| `README.md` | 專案簡介、指令、環境變數、文件索引 | A 建立，D、H、I 修改 |

## 2. 設定檔

| 路徑 | 用途 | 產出 |
|---|---|---|
| `package.json` | 相依套件與指令 | A 建立，D、H、I 修改 |
| `package-lock.json` | 套件鎖定檔，自動產生 | A 建立，D 修改 |
| `tsconfig.json` | TypeScript 設定，範本預設 | A |
| `next.config.ts` | Next.js 設定，範本預設（含 `cacheComponents`） | A |
| `eslint.config.mjs` | ESLint 設定；F 加入忽略 `docs/` | A 建立，F 修改 |
| `vitest.config.mts` | Vitest 設定與 `@` 路徑別名 | C |
| `drizzle.config.ts` | Drizzle 遷移檔產生設定 | D |
| `vercel.json` | 框架、區域 `sin1`、建置前套用遷移 | A 建立，B、D 修改 |
| `neon.ts` | Neon CLI 專案設定，`neon init` 產生的預設內容 | A |
| `.gitignore` | 忽略清單，含 `.env*`、`.neon` 與端對端測試產出 | A 建立，J 修改 |
| `.github/workflows/ci.yml` | 推送與合併請求時執行檢查、測試（含 PostgreSQL 服務）、建置、端對端測試 | C 建立，D、J 修改 |
| `.github/workflows/cleanup-preview.yml` | 合併請求合併後，以 Vercel API 刪除該分支的預覽部署（可手動指定分支） | T |
| `.github/workflows/delete-merged-branches.yml` | 刪除 PR 已合併的分支（人工合併當下、AI 自動合併靠每小時排程，排程也一併清除預覽部署），讓 Neon 整合清掉對應的預覽資料庫分支 | 2026-12-10 |
| `scripts/vercel-cleanup-preview.sh` | 以 Vercel API 刪除指定分支的預覽部署，`cleanup-preview.yml` 與 `delete-merged-branches.yml` 共用 | 2026-12-10 |

## 3. 應用程式

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/app/layout.tsx` | 根版面，語系 `zh-Hant`，系統字型 | A |
| `src/app/page.tsx` | 首頁：登入狀態、我的行程與邀請名單連結 | A 建立，I、J、AA 修改 |
| `src/app/globals.css` | 全域樣式與字型設定 | A |
| `src/app/api/health/db/route.ts` | 資料庫連線檢查端點 | A |
| `src/app/api/health/auth/route.ts` | 登入設定檢查端點：代轉是否啟用、密碼指紋、預覽缺的設定 | A |
| `public/favicon.ico` | 只給直接索取 `/favicon.ico` 的程式的備用圖示（不隨季節變） | A 建立，AA 更換並移出 `src/app/` |
| `src/app/brand/[file]/route.tsx` | 網站與主畫面圖示（`icon.svg`、32／180／192／512px、maskable），網址固定、內容依當天季節產生，快取一小時 | AA |
| `public/file.svg`、`globe.svg`、`next.svg`、`vercel.svg`、`window.svg` | 範本預設圖檔，未使用 | A |

## 4. 資料庫

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/lib/db.ts` | PostgreSQL 連線池（`getPool`） | A |
| `src/lib/db.test.ts` | 連線池測試，2 項 | C |
| `src/db/schema.ts` | 24 張資料表、列舉、限制式 | D 建立，H 加入 `localTitle`，I 加入登入用的 3 張表 |
| `src/db/json-types.ts` | jsonb 欄位的 zod 定義與型別 | D |
| `src/db/validation.ts` | 輸入驗證規則 | D 建立，H 加入訂位與交通路線 |
| `src/db/validation.test.ts` | 驗證規則測試，11 項 | D |
| `src/db/rules.ts` | 跨列規則與日期推算 | D |
| `src/db/rules.test.ts` | 規則測試，9 項 | D |
| `src/db/client.ts` | `getDb`、`createDb` | D 建立，E 修改 |
| `src/db/migration.test.ts` | 套用遷移並檢查資料庫限制式，8 項，需要資料庫 | D 建立，G、I、P、S 修改 |
| `drizzle/0000_init.sql` | 第一個遷移檔，自動產生 | D |
| `drizzle/meta/0000_snapshot.json` | Drizzle 的結構快照，自動產生 | D |
| `drizzle/0001_local_title.sql` | 第二個遷移檔：版本與行程資訊新增當地語言標題，自動產生 | H |
| `drizzle/meta/0001_snapshot.json` | 對應的結構快照，自動產生 | H |
| `drizzle/0002_auth_tables.sql` | 第三個遷移檔：登入用的 session、account、verification，自動產生 | I |
| `drizzle/meta/0002_snapshot.json` | 對應的結構快照，自動產生 | I |
| `drizzle/meta/_journal.json` | Drizzle 的遷移紀錄，自動產生 | D 建立，H 更新 |
| `scripts/migrate.ts` | 套用遷移的指令 | D |
| `scripts/seed.ts` | 載入種子資料的指令 | H |

## 4.5 登入與權限

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/auth/auth.ts` | Better Auth 設定、邀請名單檢查的掛鉤、`getAuth()`、`isAuthConfigured()` | I |
| `src/auth/session.ts` | 伺服器端讀取目前使用者（`getActor`、`getCurrentUser`） | I |
| `src/auth/client.ts` | 瀏覽器端登入介面 | I |
| `src/auth/invites.ts` | 邀請名單的查詢與管理 | I |
| `src/auth/invite-links.ts`、`invite-links.test.ts` | 一次性邀請連結：產生、撤銷、登入時使用（加入名單與行程）；測試 7 項，需要資料庫 | 一次性邀請連結 |
| `src/app/join/[token]/` | 邀請連結的落地頁與「使用 Google 登入並加入」按鈕 | 一次性邀請連結 |
| `drizzle/0016_invite_link.sql`、`drizzle/meta/0016_snapshot.json` | 第十七個遷移檔：`invite_link` 資料表 | 一次性邀請連結 |
| `e2e/invite-links.spec.ts` | 一次性邀請連結端對端測試，1 項 | 一次性邀請連結 |
| `src/auth/permissions.ts` | 權限判斷的唯一模組 | I |
| `src/auth/auth.test.ts` | 登入與邀請名單測試，5 項，需要資料庫 | I |
| `src/auth/permissions.test.ts` | 權限矩陣與邀請名單管理測試，55 項，需要資料庫 | I |
| `src/app/api/auth/[...all]/route.ts` | 登入端點 | I |
| `src/app/login/page.tsx`、`sign-in-button.tsx` | 登入頁 | I |
| `src/app/admin/invites/` | 邀請名單管理頁與 Server Action；一次性邀請連結的產生表單（`invite-link-form.tsx`）與清單 | I、一次性邀請連結 |
| `src/app/sign-out-button.tsx` | 登出按鈕 | I |

## 4.6 行程畫面與端對端測試

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/app/trips/page.tsx`、`load-samples-button.tsx`、`delete-trip-button.tsx` | 行程列表、管理者加入範例行程、擁有者刪除行程（卡片上確認後刪除） | J |
| `src/app/trips/new/` | 建立行程：AI 草案（預設）或自己安排、還沒完成的草案 | J 建立，P 修改 |
| `src/app/trips/drafts/` | 行程草案頁（卡片編輯、請 AI 修改、版本、建立行程）與其 Server Action | P |
| `src/app/trips/[tripId]/` | 行程頁：城市段編輯（`segment-editor.tsx`）、成員（`members.tsx`） | J |
| `src/app/trips/actions.ts` | 行程畫面的 Server Action | J |
| `src/app/trips/format.ts` | 日期與交通的顯示格式；時間點以指定時區自己組字串（`zonedDateTime`、`zonedDate`、`zonedMonthDayTime`、`zonedTime`），伺服器與瀏覽器一致 | J、#418 修正 |
| `src/app/trips/format.test.ts` | 顯示格式的單元測試，4 項 | #418 修正 |
| `e2e/hydration.ts` | 端對端測試共用：以台北時區手機直接打開頁面，不得有 pageerror | #418 修正 |
| `src/trip/read.ts` | 畫面用的讀取查詢 | J |
| `src/trip/travel-view.ts`、`src/trip/travel-view.test.ts`、`src/trip/today.ts` | 手機閱覽頁的整趟資料（依權限過濾、不含座標）與今天的判斷；測試 5 項（4 項需要資料庫） | V |
| `src/app/trips/[tripId]/view/page.tsx`、`travel-view.tsx` | 手機閱覽頁（T17） | V |
| `public/sw.js` | Service Worker（T18）：閱覽頁與行程列表先連網、連不上用存的那一份；網站程式存過直接用；沒存過的頁面顯示離線清單 | W |
| `src/app/_ui/service-worker.tsx` | 註冊 Service Worker（正式建置）、登出與登入前清除存的頁面 | W |
| `src/app/trips/[tripId]/view/offline-notice.tsx` | 離線提示與恢復連線後自動更新 | W |
| `src/app/manifest.ts` | 加入主畫面的設定；圖示指向 `src/app/brand/` 的季節標誌 | W 建立，AA 修改（原 `public/icons/` 圖示移除） |
| `e2e/offline.spec.ts` | 離線的端對端測試，1 項 | W |
| `src/auth/share.ts`、`share.test.ts` | 密碼分享（T19）：密碼雜湊、解鎖與嘗試次數、訪客憑證的簽章；測試 8 項（5 項需要資料庫） | X |
| `src/app/s/[slug]/` | 訪客的分享頁：輸入密碼、唯讀閱覽頁 | X |
| `src/app/trips/[tripId]/share/` | 擁有者管理分享連結的畫面與 Server Action | X |
| `drizzle/0012_share_link_label.sql` | 分享連結的名稱欄位 | X |
| `e2e/share.spec.ts` | 密碼分享的端對端測試，1 項（含訪客沒有打卡按鈕） | X |
| `e2e/photos.spec.ts` | 旅途照片的端對端測試，1 項 | 里程碑三 T27 |
| `e2e/fake-r2.mjs` | 端對端測試伺服器的假 R2 上傳與刪除（NODE_OPTIONS 載入） | 里程碑三 T27 |
| `src/photos/service.ts` | 旅途照片：重新壓縮、存檔、容量上限、簽章網址、刪檔 | 里程碑三 T27 |
| `src/photos/client.ts` | 手機端讀拍攝時間、縮小後上傳 | 里程碑三 T27 |
| `src/photos/service.test.ts`、`client.test.ts` | 照片的測試，13 項（11 項需要資料庫，含 T28 重送不重複 3 項、T29 訪客與景點卡封面 2 項）與 2 項 | 里程碑三 T27 至 T29 |
| `src/app/api/trips/[tripId]/photos/route.ts` | 照片上傳的路由處理器 | 里程碑三 T27 |
| `e2e/records.spec.ts` | 旅途記錄的端對端測試，1 項（兩個帳號各自記錄） | 里程碑三 T26 |
| `src/app/trips/[tripId]/view/item-records.tsx` | 閱覽頁的打卡、短文、擇一實際選擇、補記計畫外項目 | 里程碑三 T26 |
| `src/app/trips/[tripId]/view/record-actions.ts` | 旅途記錄的 Server Action（修改與刪除；新增改走離線佇列） | 里程碑三 T26 |
| `src/offline/outbox.ts` | 離線記錄的待送佇列（IndexedDB）：放入、依序送出、失敗原因、登出清空 | 里程碑三 T28 |
| `src/offline/outbox-rules.ts`、`outbox-rules.test.ts` | 依伺服器回應決定送出的下一步；測試 3 項 | 里程碑三 T28 |
| `src/app/api/trips/[tripId]/records/route.ts` | 離線佇列送出記錄與補記的路由處理器 | 里程碑三 T28 |
| `src/app/api/same-origin.ts` | 路由處理器共用的同站來源檢查 | 里程碑三 T28 |
| `src/trip/record-input.ts` | 旅途記錄的輸入格式（Server Action 與路由共用） | 里程碑三 T28 |
| `src/app/trips/[tripId]/view/outbox-ui.tsx` | 閱覽頁的自動送出、待送提示、尚未送出的記錄與照片 | 里程碑三 T28 |
| `e2e/offline-records.spec.ts` | 離線記錄的端對端測試，1 項 | 里程碑三 T28 |
| `src/trip/journal.ts`、`journal.test.ts` | 計畫與實際的整趟統計；測試 1 項 | 里程碑三 T29 |
| `src/app/trips/[tripId]/journal/` | 旅途回顧頁（成員）與共用的畫面 `journal-view.tsx` | 里程碑三 T29 |
| `src/app/s/[slug]/journal/page.tsx` | 訪客的旅途回顧頁 | 里程碑三 T29 |
| `src/app/trips/[tripId]/places/cover-photo.tsx` | 景點卡改用自己拍的照片 | 里程碑三 T29 |
| `src/usage/quotas.ts` | 各項用量上限：預設值、讀取、管理者調整 | 里程碑三 T30 |
| `src/usage/report.ts` | 用量管理頁的數字：每人、每趟、上限 | 里程碑三 T30 |
| `src/usage/quotas.test.ts` | 上限與報表的測試，5 項（4 項需要資料庫） | 里程碑三 T30 |
| `src/app/admin/usage/` | 用量管理頁與調整上限的 Server Action | 里程碑三 T30 |
| `drizzle/0015_quota_weather.sql` | 上限項目新增每趟每天天氣查詢 | 里程碑三 T30 |
| `e2e/usage.spec.ts` | 用量管理頁的端對端測試，1 項 | 里程碑三 T30 |
| `src/trip/backup.ts`、`backup.test.ts` | 整趟行程匯出成 JSON 備份、行程用到的地點；測試 3 項（需要資料庫） | 里程碑三 T31 |
| `src/trip/preflight.ts`、`preflight.test.ts` | 出發前檢查的資料：座標狀態、各服務設定與使用紀錄；測試 5 項（3 項需要資料庫） | 里程碑三 T31 |
| `src/app/trips/[tripId]/preflight/` | 出發前檢查頁、更新座標的 Server Action、人工確認清單 | 里程碑三 T31 |
| `src/app/api/trips/[tripId]/export/route.ts` | 下載行程備份（只有擁有者） | 里程碑三 T31 |
| `scripts/import-trip.ts` | 匯回行程備份的指令（`npm run db:import-trip`，寫入 `IMPORT_DATABASE_URL`） | 里程碑三 T31 |
| `e2e/preflight.spec.ts` | 出發前檢查與備份下載的端對端測試，1 項 | 里程碑三 T31 |
| `e2e/journal.spec.ts` | 旅途回顧、景點卡照片、訪客依分享設定的端對端測試，1 項 | 里程碑三 T29 |
| `src/weather/provider.ts`、`service.ts`、`window.ts`、`service.test.ts` | 天氣預報（T20）：Open-Meteo 呼叫、七天內的日子與上限、日期範圍；測試 7 項（4 項需要資料庫） | Y |
| `src/app/api/cron/weather/route.ts`、`src/app/api/cron/authorize.ts` | 每日更新天氣的排程與排程共用的密鑰驗證 | Y |
| `src/app/trips/[tripId]/days/weather-actions.ts` | 每日畫面「更新天氣」的 Server Action | Y |
| `drizzle/0013_weather_usage.sql` | 天氣用量資料表 | Y |
| `src/app/_ui/city-jump.tsx` | 長行程的城市快捷列（T22）：閱覽頁與每日畫面共用 | Z |
| `src/seed/long-trip.ts`、`e2e/long-trip.ts` | 26 天長行程的測試資料（程式產生）與端對端測試的載入 | Z |
| `e2e/long-trip.spec.ts` | 長行程瀏覽的端對端測試，2 項 | Z |
| `src/storage/s3.ts`、`s3.test.ts` | S3 相容儲存（R2）：上傳、限時簽章網址 | AB |
| `src/illustrations/provider.ts`、`service.ts`、`config.ts` 與測試 | 示意插畫：兩家圖像服務、提示詞、壓縮、只畫一次、每趟上限 | AB |
| `src/app/trips/[tripId]/places/illustrations.tsx`、`illustration-actions.ts` | 景點卡的示意圖與產生按鈕 | AB |
| `src/app/admin/illustrations/page.tsx` | 管理者的示意圖試產比較 | AB |
| `e2e/illustrations.spec.ts` | 示意圖顯示與離線的端對端測試 | AB |
| `src/app/trips/[tripId]/tips/page.tsx`、`actions.ts`、`tip-sections.tsx` | 行程資訊頁（T21）：區塊的檢視、新增、修改、排序、刪除；`TipSectionView` 閱覽頁共用 | V |
| `src/trip/tips.test.ts` | 行程資訊的核心邏輯與讀取，2 項（需要資料庫） | V |
| `src/trip/records.test.ts` | 旅途記錄的核心邏輯、權限與讀取，9 項（需要資料庫） | 里程碑三 T25 |
| `src/trip/record-status.ts` | 項目的旅途記錄狀態與顯示名稱 | 里程碑三 T25 |
| `src/trip/record-status.test.ts` | 記錄狀態的判斷，2 項 | 里程碑三 T25 |
| `src/trip/visits.ts`、`src/trip/visit-label.ts`、`src/trip/visits.test.ts` | 造訪紀錄：由旅途記錄推算每個地點去過幾趟、二訪三訪標記、給 AI 的背景；測試 7 項（1 項需要資料庫） | AE |
| `src/ai/record-assist-model.ts`、`src/ai/record-assist.ts`、`src/ai/record-assist.test.ts` | 補記的 AI 整理：讀短文或網址整理地點、補充說明、景點卡欄位，回傳草稿不寫入；測試 6 項（5 項需要資料庫） | AE |
| `src/app/trips/[tripId]/view/record-assist.tsx`、`visit-badge.tsx` | 閱覽頁的「AI 整理」按鈕與確認區塊、造訪標記 | AE |
| `e2e/sticky.spec.ts` | 行程分頁列、日期列、閱覽頁頂端列捲動時固定，3 項 | AE |
| `src/trip/read.test.ts` | 讀取查詢、成員、城市、範例行程測試，5 項，需要資料庫 | J |
| `src/places/cities.ts` | 建立行程時的未驗證城市地點 | J |
| `playwright.config.ts` | 端對端測試設定（手機尺寸） | J |
| `e2e/env.ts`、`e2e/prepare.ts` | 端對端測試的設定與準備（重建資料庫、建立登入狀態） | J |
| `e2e/trip.spec.ts` | 端對端測試，2 項 | J |

## 4.11 AI

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/ai/skeleton-model.ts` | 呼叫 Claude 取得骨架分配（結構化輸出） | O |
| `src/ai/skeleton.ts` | 骨架提案：組請求（含已規劃內容的背景）、檢查、重試、城市對應、轉成提案 | O 建立，P 修改 |
| `src/ai/quota.ts` | 每位使用者每日 AI 次數上限（預設 50） | O 建立，P 修改 |
| `src/ai/skeleton.test.ts` | 骨架提案測試，8 項（7 項需要資料庫），替身模型 | O 建立，P 修改 |
| `src/ai/context.ts` | 把整趟行程整理成給 AI 的文字背景（可附識別碼），不含敏感欄位 | P |
| `src/ai/claude.ts` | 共用的 Claude 結構化呼叫（串流、錯誤轉換） | P |
| `src/ai/draft-model.ts`、`src/ai/draft.ts` | 建立行程的 AI 草案：格式、檢查、修改與版本、建立行程 | P |
| `src/ai/draft.test.ts` | 草案測試，7 項（4 項需要資料庫），替身模型 | P |
| `src/ai/consult-model.ts`、`src/ai/consult.ts` | 卡片的 AI 諮詢：格式、檢查、轉成提案 | P |
| `src/ai/consult.test.ts` | 卡片諮詢測試，4 項，需要資料庫，替身模型 | P 建立，Q 修改 |
| `src/ai/daily-model.ts`、`src/ai/daily.ts` | T14 每日提案：格式、檢查、轉成提案；可附前段提案摘要 | R 建立，S 修改 |
| `src/ai/daily.test.ts` | 每日提案測試，4 項，需要資料庫，替身模型 | R |
| `src/ai/cards-model.ts`、`src/ai/cards.ts` | T15 AI 景點卡與住宿建議：格式、檢查、提案、住宿建議的儲存與讀取 | R |
| `src/ai/cards.test.ts` | 景點卡與住宿建議測試，3 項，需要資料庫，替身模型 | R |
| `src/app/trips/[tripId]/places/` | 「景點與住宿」分頁：景點卡（檢視、篩選、編輯）、AI 寫卡按鈕、住宿建議 | R |
| `e2e/places.spec.ts` | 景點卡與住宿建議的端對端測試，1 項 | R |
| `drizzle/0007_lodging_search.sql`、`drizzle/meta/0007_snapshot.json` | 第八個遷移檔：住宿建議、網路搜尋次數 | R |
| `src/app/trips/[tripId]/days/ai-daily.tsx` | 每日畫面的「請 AI 排行程」；超過 7 天的城市段改用一鍵排行程逐批排 | R、V |
| `src/ai/daily-parts.ts` | 一鍵排行程的拆批規則（每批最多 7 天），伺服器與畫面共用 | V |
| `src/ai/daily-batch.ts` | 一鍵排整趟每日行程：批次、逐段認領與排程、前段提案摘要、預檢次數、繼續與結束、重新排一段、畫面用的進度 | S |
| `src/ai/daily-batch.test.ts` | 一鍵排行程測試，6 項，需要資料庫，替身模型 | S |
| `src/app/api/trips/[tripId]/daily-batch/route.ts` | 逐段排行程的路由處理器（瀏覽器逐段呼叫，時間上限 300 秒） | S |
| `src/app/trips/[tripId]/proposals/daily-batch-panel.tsx` | 「AI 提案」分頁的一鍵排每日行程面板 | S |
| `e2e/daily-batch.spec.ts` | 一鍵排行程的端對端測試，1 項 | S |
| `drizzle/0008_daily_batch.sql`、`drizzle/meta/0008_snapshot.json` | 第九個遷移檔：一鍵排行程的批次與各段進度 | S |
| `src/ai/usage.ts`、`src/ai/usage-types.ts` | AI 呼叫的用量紀錄與彙總（草案版本、提案、行程） | Q |
| `src/ai/pricing.ts`、`src/ai/pricing.test.ts` | 公開價格與費用估算、顯示格式；測試 2 項 | Q |
| `src/ai/draft-dates.ts` | 草案的往返日期推算（畫面與伺服器共用） | Q |
| `src/places/airports.ts`、`src/places/airports.test.ts` | 出發地機場對照表、依連線位置推定預設機場；測試 3 項 | Q |
| `src/trip/travel.ts` | 行程的往返日期推算 | Q |
| `src/app/_ui/airport-select.tsx` | 出發地機場與往返天數的選單 | Q |
| `src/app/trips/[tripId]/travel-editor.tsx` | 行程頁的往返資訊與修改 | Q |
| `src/app/trips/[tripId]/ai-usage/` | 行程的 AI 用量總表分頁 | Q |
| `drizzle/0006_ai_usage_travel.sql`、`drizzle/meta/0006_snapshot.json` | 第七個遷移檔：AI 用量、行程往返欄位、地點英文名稱 | Q |
| `src/app/trips/[tripId]/days/ai-consult.tsx` | 卡片上的「問 AI」 | P |
| `e2e/drafts.spec.ts` | AI 草案與卡片諮詢的端對端測試，3 項 | P |
| `drizzle/0005_trip_draft.sql`、`drizzle/meta/0005_snapshot.json` | 第六個遷移檔：行程草案與版本 | P |
| `src/app/trips/ai-actions.ts` | 請 AI 提案的 Server Action（骨架、卡片諮詢、每日、景點卡、住宿、一鍵排行程的開始／繼續／重新排／結束） | O 建立，P、S 修改 |
| `src/app/trips/[tripId]/ai-skeleton-form.tsx` | 行程頁的「請 AI 建議城市與天數」 | O |
| `src/ai/intake-model.ts`、`src/ai/intake.ts`、`src/ai/intake.test.ts` | 未排入貼任何連結或文字由 AI 分析（讀網頁與網路搜尋），回傳草稿給使用者確認，不寫入；畫面在 `src/app/trips/[tripId]/days/place-intake.tsx`；測試 7 項（3 項需要資料庫） | U |
| `src/ai/interview.ts`、`src/ai/interview.test.ts` | 規劃前的提問（Sonnet、每輪一題、可多選、每十題確認）；測試 4 項（2 項需要資料庫） | T |
| `src/bookings/arrangement.ts` | 已確定的安排：格式、文字描述、與城市段日期的衝突檢查 | T |
| `src/bookings/bookings.ts` | 行程的已確定安排（訂位）：新增、修改、核對、刪除、對應的行程項目；權限經權限模組 | T |
| `src/bookings/parse.ts`、`src/bookings/import.ts` | 確認信解析（PDF、截圖、文字，原始檔不保存）與存成待核對 | T |
| `src/bookings/bookings.test.ts` | 已確定安排與匯入測試，5 項（4 項需要資料庫），替身模型 | T |
| `src/app/api/import/route.ts` | 匯入確認信的路由處理器（一次一份，4 MB 以內） | T |
| `src/app/_ui/arrangements-panel.tsx` | 已確定的安排面板（草案與行程共用）：自己填、核對、修改、刪除、多檔匯入 | T |
| `src/app/trips/arrangement-actions.ts` | 已確定安排的 Server Action | T |
| `src/app/trips/drafts/[draftId]/interview-panel.tsx`、`generate-button.tsx` | 草案準備頁的提問與「請 AI 擬草案」 | T |
| `drizzle/0009_arrangements_interview.sql`、`drizzle/meta/0009_snapshot.json` | 第十個遷移檔：訂位新增種類與當地日期時間、核對狀態；草案的安排與提問 | T |
| `drizzle/0010_trip_place_website.sql`、`drizzle/meta/0010_snapshot.json` | 第十一個遷移檔：景點卡的官方網站 | U |
| `drizzle/0011_daily_batch_parts.sql`、`drizzle/meta/0011_snapshot.json` | 第十二個遷移檔：一鍵排行程的段落可為城市段的其中幾天（`day_from`、`day_count`），主鍵改為批次加順序 | V |
| `src/app/trips/[tripId]/highlight.ts` | 採用提案後的標示（分頁的 sessionStorage）與跳到第一個有變動的日子 | U |
| `src/app/trips/[tripId]/proposals/proposal-review.tsx` | 一份待決定提案的勾選與採用（AI 提案分頁與卡片的問 AI 共用） | U |
| `src/app/trips/[tripId]/proposals/view.ts` | 提案的差異說明與用量（畫面用） | U |
| `src/app/trips/[tripId]/days/place-card-dialog.tsx` | 每日畫面在原頁面打開景點卡，沒有卡時可請 AI 寫 | U |
| `src/app/trips/[tripId]/days/place-intake.tsx` | 未排入「貼上連結或文字由 AI 分析」與確認視窗（選日子、時段或確切時間後加入） | U |
| `src/app/trips/[tripId]/days/arrangements-dialog.tsx` | 每日畫面的匯入確認信：在原頁面打開已確定的安排，核對後跳到放進的那一天 | U |
| `src/app/_ui/busy-overlay.tsx` | 等待 AI 時凍結整頁的遮罩與動畫 | U |
| `src/app/_ui/linked-text.tsx`、`linked-text.test.ts` | 文字中的網址變成可點的連結；測試 2 項 | U |

## 4.12 畫面回饋

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/feedback/feedback.ts` | 回饋內容驗證、整理成 GitHub issue、呼叫 GitHub、設定讀取 | AC |
| `src/feedback/feedback.test.ts` | 回饋的權限、驗證、issue 內容、設定與 GitHub 呼叫，11 項 | AC |
| `src/app/api/feedback/route.ts` | 回饋的路由處理器，只有系統擁有者（管理者）可以送 | AC |
| `src/app/_ui/feedback-button.tsx` | 頂端列的「回饋」按鈕與對話框 | AC |
| `e2e/feedback.spec.ts` | 回饋的端對端測試 | AC |
| `e2e/fake-github.mjs` | 端對端測試時攔下送往假 repo 的建立 issue 請求 | AC |
| `src/ai-pipeline/rules.ts` | AI 禁改路徑、標籤、上限、佇列調度判斷 | AD |
| `src/ai-pipeline/rules.test.ts` | 禁改路徑、佇列調度與輔助函式的測試，11 項 | AD |
| `scripts/ai-queue.ts` | 佇列調度腳本（GitHub Actions 執行） | AD |
| `scripts/ai-guard.ts` | CI 的 AI 修改範圍檢查 | AD |
| `.github/workflows/ai-queue.yml` | AI 佇列 workflow | AD |
| `.github/workflows/ai-dev.yml` | AI 開發 workflow | AD |
| `.github/ai/prompt.md` | 給 AI 的工作指示 | AD |
| `e2e/evidence.ts` | 驗收截圖（`AI_EVIDENCE=1` 時才存） | AD |

## 4.10 提案引擎

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/proposals/operations.ts` | 提案操作的嚴格格式 | N |
| `src/proposals/engine.ts` | 建立、採用、拒絕、整批還原、列出 | N |
| `src/proposals/describe.ts` | 差異說明 | N |
| `src/proposals/engine.test.ts` | 提案引擎測試，7 項，需要資料庫，固定的假提案 | N |
| `src/app/trips/[tripId]/proposals/` | 「AI 提案」分頁（S 加上一鍵排每日行程面板與提案錨點） | N 建立，S 修改 |
| `e2e/proposals.spec.ts` | 提案端對端測試，1 項 | N |
| `drizzle/0004_proposal_decision.sql`、`drizzle/meta/0004_snapshot.json` | 第五個遷移檔：提案的採用紀錄欄位 | N |

## 4.9 願望清單

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/wishes/wishes.ts` | 願望清單：加入、修改、刪除、列出、放進行程 | M |
| `src/wishes/wishes.test.ts` | 願望清單測試，4 項（3 項需要資料庫） | M |
| `src/app/wishes/` | 願望清單頁、Server Action | M |
| `e2e/wishes.spec.ts` | 願望清單端對端測試，1 項 | M |
| `e2e/view.spec.ts` | 手機閱覽頁端對端測試，2 項（含直接打開沒有 hydration 錯誤） | V、#418 修正 |
| `e2e/tips.spec.ts` | 行程資訊頁端對端測試，1 項 | V |

## 4.8 地點服務

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/places/provider.ts` | 地點服務介面與 Google Places (New) 實作 | L |
| `src/places/links.ts`、`links.test.ts` | 地圖連結解析與測試（4 項） | L |
| `src/places/service.ts` | 查詢、快取、用量、上限、座標清除、依座標判斷時區 | L |
| `src/places/service.test.ts` | 地點服務測試，9 項，需要資料庫，以替身代替地圖服務 | L |
| `src/places/cities.ts` | 城市地點（經地點服務或未驗證） | J 建立，L 修改 |
| `src/app/api/cron/purge-geo/route.ts` | 每日清除逾期座標 | L |
| `drizzle/0003_place_lookup.sql`、`drizzle/meta/0003_snapshot.json` | 第四個遷移檔：地點查詢快取 | L |
| `vercel.json` | 加入每日排程 | A 建立，B、D、L 修改 |

## 4.7 介面共用元件與每日畫面

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/app/globals.css` | 語意色、季節配色、共用表單樣式、深色模式 | A 建立，K 改寫 |
| `src/app/layout.tsx` | 根版面與頂端列 | A 建立，K 修改 |
| `src/app/_ui/site-header.tsx` | 全站頂端列 | K 建立，AA 修改 |
| `src/app/_ui/logo-art.ts`、`logo-art.test.ts` | 標誌圖形的唯一來源：從家出發、經過每天的停留點、抵達目的地；四季配色與小圖案（春櫻、夏日、秋葉、冬雪）、依台灣日期判斷季節；測試 5 項 | AA |
| `src/app/_ui/logo.tsx` | 標誌元件：指定季節的 `LogoMark`、請求時取當季的 `SeasonLogo` | AA |
| `src/app/_ui/icons.tsx` | 線條圖示 | K |
| `src/app/_ui/season.ts` | 依日期與時區判斷季節 | K |
| `src/app/_ui/number-field.tsx` | 數字欄位：清空時維持空白，不會變成 0 | K |
| `src/app/trips/trip-hero.tsx` | 行程封面與分頁 | K |
| `src/app/trips/action-utils.ts` | Server Action 共用的權限檢查與錯誤處理 | K |
| `src/places/timezone-data.ts`、`timezones.ts` | 城市與時區對照、判斷 | K |
| `src/places/timezones.test.ts` | 時區判斷測試，5 項 | K |
| `src/app/trips/[tripId]/days/page.tsx` | 每日畫面 | K |
| `src/app/trips/[tripId]/days/days-view.tsx` | 每日畫面的互動元件 | K |
| `src/app/trips/[tripId]/days/item-form.tsx` | 新增與編輯項目的表單 | K |
| `src/app/trips/[tripId]/days/actions.ts` | 每日畫面的 Server Action | K |
| `src/app/trips/[tripId]/days/periods.ts`、`kinds.tsx` | 時段分組、項目類型 | K |
| `src/app/trips/[tripId]/days/periods.test.ts` | 時段分組測試，3 項 | K |
| `e2e/days.spec.ts` | 每日畫面端對端測試（U 加入拖到別的時段；#418 修正加入天氣取得時間沒有 hydration 錯誤） | K、U、#418 修正 |

## 5. 行程核心邏輯

| 路徑 | 用途 | 產出 |
|---|---|---|
| `src/trip/core.ts` | 行程資料唯一的修改入口 | E 建立，H、J、K 擴充 |
| `src/trip/core.test.ts` | 核心邏輯測試，28 項，需要資料庫 | E 建立，H、K 擴充 |
| `src/seed/types.ts` | 種子資料的格式 | H |
| `src/seed/hiroshima.ts` | 廣島行程種子資料 | H |
| `src/seed/bangkok.ts` | 曼谷行程種子資料 | H |
| `src/seed/load.ts` | 載入種子資料；管理者加入範例行程 | H 建立，J 修改 |
| `src/seed/load.test.ts` | 種子資料測試，11 項，需要資料庫；與原檔逐項比對 | H |
| `src/test/db.ts` | 測試用臨時資料庫 | E 建立，G 修改 |

## 6. 文件

| 路徑 | 用途 | 產出 |
|---|---|---|
| `docs/product-spec.md` | 產品規格 v0.4.1 | 11/27 規劃對話；C 入庫，D 併入旅行日期，H 加入晚數調配 |
| `docs/data-model.md` | 資料結構 v0.3.1 | 11/27 規劃對話；C 入庫，E 補充說明，H 加入 `localTitle`，I 補登入說明 |
| `docs/milestone-1.md` | 里程碑一任務拆解與進度 | 11/27 規劃對話；C 入庫，D、E、H、I 更新 |
| `docs/milestone-2.md` | 里程碑二任務拆解與進度（T17 至 T24） | V |
| `docs/milestone-3.md` | 里程碑三任務拆解與進度（T25 至 T32） | 2026-12-09 擬定 |
| `docs/seed-data.md` | 種子資料的用法、對應方式與無法表達的內容 | H |
| `docs/vendors.md` | 供應商決策紀錄 | 11/27 規劃對話；C 入庫 |
| `docs/setup-guide.md` | 帳號申請與設定指南 | 11/27 規劃對話；C 入庫並更正，I 更新 Google Cloud 狀態與 `ADMIN_EMAILS` |
| `docs/feedback-pipeline.md` | 回饋自動開發流程規格（畫面回饋、GitHub issue、AI 開發、驗收合併） | AC |
| `docs/claude-code-edition.md` | Claude Code 版外掛的說明 | 另一個工作階段撰寫；C 入庫 |
| `docs/reference/hiroshima-trip-data.js` | 廣島行程（2026 年）的原始資料，供 T6 使用 | 11/27 自擁有者提供的離線網頁檔解出；F 入庫 |
| `docs/reference/bangkok-trip-data.js` | 曼谷行程的原始資料，供 T6 使用 | 11/27 讀取的 artifact；F 轉錄入庫 |

## 不完整或需留意的檔案

| 項目 | 狀況 |
|---|---|
| `docs/reference/bangkok-trip-data.js` | 人工轉錄自 artifact，可能有誤，以原頁為準。原頁的版面、樣式、天氣顯示邏輯沒有收錄 |
| `docs/reference/hiroshima-trip-data.js` | 只有行程資料。原網頁的介面程式、手繪地圖、9 張圖片沒有收錄。檔內引用的 `assets/new/*.png` 不在程式庫 |
| `neon.ts` | 是工具產生的預設內容，尚未依需求調整 |

## 不在程式庫內的產出

| 項目 | 位置 | 狀況 |
|---|---|---|
| 曼谷行程原頁 | `https://claude.ai/artifact/6zE4WkkP32T3MSGtav3czD` | 需擁有者登入 |
| 廣島行程原檔 `Hiroshima-offline.html`（約 17 MB） | 擁有者的 Google 雲端硬碟 `TripWorld` 資料夾 | 完整，含圖片與字型 |
| 景點插畫風格試產（三種風格） | `https://claude.ai/artifact/4VzMmszUPN2stUe6ZLSjaT` | 風格方向示意，不是圖像生成服務的產出 |
| Claude Code 版的設計稿 | `https://claude.ai/artifact/6YD8drfw5WY7YoFrzUQqyW` | 另一個工作階段產出，內容未在本對話檢視 |
| Claude Code 版外掛 `tripworld-marketplace.zip` | 待確認 | 另一個工作階段產出，本對話未取得 |
| claude.ai 專案知識庫的六份文件 | 專案 TripWorld | 部分比程式庫舊，以程式庫為準 |
