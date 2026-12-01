# TripWorld 進度交接

- 交接日期：2026-12-01（T13 完成後更新）
- 交接自：claude.ai 對話（2026-11-27 至 11-30）；T6、T4、T8、T9、介面改版、T7、T10、T12、T13 由 Claude Code 雲端工作階段完成
- 只記載已確認的事實；不確定處標示「待確認」

## 程式庫現況

- 程式庫：`KenLuo/tripworld`（私有）
- 正式網址：`https://tripworld-zeta.vercel.app`
- Neon：組織 `org-royal-bar-14865831`、專案 `frosty-cell-24942922`、預設分支 `production`、區域新加坡
- Vercel 與 Neon 已連結，`/api/health/db` 在正式網址回傳正常（擁有者於 11/30 確認）。連結採哪一種整合：待確認（建議的是由 Neon 管理的整合）

### 分支與合併請求

#1 至 #11 已合併進 `main`（#11 於 2026-12-01）。T13 在分支 `claude/upbeat-keller-yoewqg`。

| 合併請求 | 內容 | 狀態 |
|---|---|---|
| #1 | T2：文件入庫、Vitest、CI、工作守則 | 已合併 |
| #2 | T3：資料表、遷移檔、輸入驗證 | 已合併 |
| #3 | T5：行程核心邏輯 | 已合併 |
| #4 | 交接文件與舊行程參考資料 | 已合併 |
| #5 | 修正測試收尾時偶發的未處理錯誤 | 已合併 |
| #6 | T6：舊行程種子資料，核心邏輯補上調配晚數等操作，新增當地語言標題欄位 | 已合併 |
| #7 | T4：登入與權限 | 已合併 |
| #8 | 登入按鈕在請求被拒絕時顯示原因 | 已合併 |
| #9 | T8：骨架畫面與端對端測試 | 已合併 |
| #10 | 介面改版、時區自動判斷、T9 每日畫面 | 已合併 |
| #11 | T7 地點服務、T10 願望清單、T12 提案引擎 | 已合併（2026-12-01） |
| 待開 | T13 AI 骨架提案 | 分支 `claude/upbeat-keller-yoewqg` |

正式資料庫已套用第一個遷移（合併 #2 後的正式部署成功）。第二、三個遷移（`0001_local_title`、`0002_auth_tables`）隨 #6、#7 合併；正式環境登入成功，可推知已套用。第四、五個遷移（`0003_place_lookup`、`0004_proposal_decision`）隨 #11 合併；正式環境地點查詢成功，可推知已套用。T13 沒有新的遷移。

合併 #4 後 `main` 上的自動檢查失敗過一次：測試本身全數通過，但刪除臨時資料庫時連線被強制中斷，產生未處理的錯誤。這是時序造成的偶發問題，已由 #5 修正。

## 已完成功能

| 任務 | 內容 | 對應檔案 |
|---|---|---|
| T1 供應商選定 | 決策紀錄、價格、地圖條款的影響 | `docs/vendors.md` |
| T2 程式庫與部署骨架 | Next.js 骨架、Vercel 部署、Neon 連線、健康檢查端點、Vitest、CI、工作守則 | `src/app/`、`src/lib/db.ts`、`vercel.json`、`neon.ts`、`.github/workflows/ci.yml`、`vitest.config.mts`、`AGENTS.md` |
| T3 資料庫結構與遷移 | 21 張資料表與限制式、第一個遷移檔、輸入驗證、跨列規則、遷移指令 | `src/db/schema.ts`、`src/db/json-types.ts`、`src/db/validation.ts`、`src/db/rules.ts`、`src/db/client.ts`、`drizzle/`、`scripts/migrate.ts` |
| T5 行程核心邏輯 | 建立行程；城市段增刪、排序、調整晚數；備案版本；項目增刪改搬；還原；讀取整趟行程 | `src/trip/core.ts`、`src/test/db.ts` |
| T4 登入與權限 | Better Auth 加 Google 登入；邀請名單（建立帳號前、每次登入前各檢查一次）；第一位管理者由 `ADMIN_EMAILS` 指定；權限判斷的唯一模組；登入頁、邀請名單管理頁 | `src/auth/`、`src/app/login/`、`src/app/admin/invites/`、`src/app/api/auth/[...all]/route.ts`、`drizzle/0002_auth_tables.sql` |
| T8 骨架畫面 | 行程列表、建立行程、行程頁（城市段、晚數加減、拖曳排序、總天數固定的調配、加入與移除城市、成員管理）、管理者加入範例行程；端對端測試框架與 CI | `src/app/trips/`、`src/trip/read.ts`、`src/places/cities.ts`、`e2e/`、`playwright.config.ts` |
| T13 AI 骨架提案 | 依總晚數、想去的城市、願望清單與偏好請 Claude 分配城市段（晚數、建議範圍、理由、段間交通）；程式檢查並重試一次；轉成骨架提案；換一種分配；每日次數上限 | `src/ai/`、`src/app/trips/ai-actions.ts`、`src/app/trips/[tripId]/ai-skeleton-form.tsx` |
| T12 提案引擎 | 提案格式驗證、引用檢查、骨架限制；差異說明；逐項採用（同一交易、經核心邏輯與權限）；修改紀錄記下提案；整批還原；「AI 提案」分頁 | `src/proposals/`、`src/app/trips/[tripId]/proposals/`、`drizzle/0004_proposal_decision.sql` |
| T10 願望清單 | 一句話或地圖連結經地點服務整理成條目；狀態與標籤篩選；勾選條目建立行程（放進未排入）；條目排入某一天後狀態自動變更 | `src/wishes/`、`src/app/wishes/`、`src/trip/core.ts`（`syncWishStatuses`） |
| T7 地點服務 | 以名稱或地圖連結查詢 Google Places（只取識別碼與座標）；查詢快取、用量與每趟上限；未驗證地點；30 天座標清除排程；建立行程以座標判斷時區；每日畫面項目可填地點 | `src/places/`、`src/app/api/cron/purge-geo/`、`drizzle/0003_place_lookup.sql` |
| 介面改版 | 溫暖悠閒的視覺、電腦版多欄與手機版、深色模式、季節配色、依城市自動判斷時區 | `src/app/globals.css`、`src/app/_ui/`、`src/app/trips/trip-hero.tsx`、`src/places/timezones.ts` |
| T9 每日畫面 | 依時段分組的項目；新增、編輯、刪除、拖曳；重點；如何抵達；備案切換；擇一；未排入；天氣 | `src/app/trips/[tripId]/days/`、`src/trip/read.ts`（`getTripDays`） |
| T6 舊行程測試資料 | 廣島與曼谷種子資料，`npm run db:seed` 一行載入、可重複執行；核心邏輯補上總天數固定的晚數調配、行程與城市段與版本的其他欄位、天氣、交通路線、行程資訊、景點卡、訂位 | `src/seed/`、`scripts/seed.ts`、`src/trip/core.ts`、`docs/seed-data.md`、`drizzle/0001_local_title.sql` |

單元與整合測試共 174 項（T13 新增 `src/ai/skeleton.test.ts` 7；T12 新增 `src/proposals/engine.test.ts` 7；T7 新增 `src/places/service.test.ts` 9、`src/places/links.test.ts` 4；T10 新增 `src/wishes/wishes.test.ts` 4、核心邏輯 1）：`src/lib/db.test.ts` 2、`src/db/rules.test.ts` 9、`src/db/validation.test.ts` 11、`src/db/migration.test.ts` 8、`src/trip/core.test.ts` 27、`src/seed/load.test.ts` 11、`src/auth/auth.test.ts` 5、`src/auth/permissions.test.ts` 55、`src/trip/read.test.ts` 5、`src/places/timezones.test.ts` 5、`src/app/trips/[tripId]/days/periods.test.ts` 3；`src/trip/core.test.ts` 增為 28。其中 112 項需要 `TEST_DATABASE_URL`。端對端測試 8 項（`e2e/trip.spec.ts` 3、`e2e/days.spec.ts` 2、`e2e/wishes.spec.ts` 1、`e2e/proposals.spec.ts` 2），以 `npm run test:e2e` 執行，CI 會跑。

非程式的產出：

- 景點插畫風格試產（三種風格，選定 B 線稿淡彩）：`https://claude.ai/artifact/4VzMmszUPN2stUe6ZLSjaT`。這是以程式繪製的風格方向示意，不是圖像生成服務的實際產出。
- Claude Code 版外掛（另一個工作階段產出，與 Web App 並行）：說明見 `docs/claude-code-edition.md`。外掛壓縮檔不在本程式庫，取得方式：待確認。

## 進行中功能

### T4 上線狀態

- `ADMIN_EMAILS` 已加入 Vercel（正式與開發環境）。
- 2026-11-30 擁有者在正式網址以 Google 登入成功。第一次嘗試時登入按鈕停在「前往 Google…」，之後自行恢復，確切原因未查明（推測為環境變數生效前的部署）；#8 讓按鈕在請求被拒絕時顯示狀態碼與原因，下次可直接判斷。
- 尚待擁有者：在 `/admin/invites` 加入家人的信箱。

### 已決定（2026-11-30）

- 邀請名單由擁有者自己在網站上加入（`/admin/invites`）。第一位管理者以 `ADMIN_EMAILS` 指定。
- Google 登入的變數只套用到正式與開發環境；預覽環境一律為未登入。要在預覽環境測登入，需要另外處理重新導向網址：待確認（Better Auth 有 OAuth 代理外掛可用，尚未實測）。

- 保留舊行程的日文副標：`day_variant`、`tip_section` 新增 `local_title` 欄位（遷移檔 `0001_local_title`，合併後部署時自動套用）。

- 需要「總天數固定、兩城市互相調配」：已在核心邏輯加入 `transferNights`，一次操作、一步還原。畫面（T8）要提供這個操作，與一般的晚數加減並存。
- 廣島舊行程是 2026 年（6/4 至 6/9）。
- 介面要兼顧電腦橫式與手機直式、看起來舒服悠閒，城市段依季節配色；建立行程不問時區，由城市自動判斷。
- 下一步先做 T9（已完成），T7 地點服務在後。

## 未開始的待辦

依 `docs/milestone-1.md` 的順序。里程碑一目標日 2026-12-20。

| 順序 | 任務 | 前置 | 備註 |
|---|---|---|---|
| 1 | T14 AI 每日提案 | T13 | |
| 2 | T11 景點卡編輯 | T9 | 可延後 |
| 3 | T15 AI 景點卡與飯店推薦 | T11、T14 | 可延後 |
| 4 | T16 里程碑驗收 | 全部 | |

里程碑二（目標 2027-01-10，底線 01-20）與里程碑三（目標 2027-01-24）尚未拆解任務。

Google Cloud 已設定完成（2026-11-30）；Claude API 已申請並設定 `ANTHROPIC_API_KEY`（2026-12-01）；`CRON_SECRET` 已設定。擁有者尚未申請的帳號：Cloudflare R2（里程碑三之前）。

## 重要設計決策與理由

### 產品

| 決策 | 理由 |
|---|---|
| 自建 Web App，不沿用對話加產檔 | 實測數趟後，行程散落在對話與專案之間，介面不夠親切 |
| 行程表為主、AI 在側邊以變更提案協助 | 對話不該是資料的存放處；提案採用前看得到差異，避免 AI 改壞行程 |
| 規劃分兩階段：先排城市段與晚數，再排每日 | 擁有者的規劃習慣 |
| 第一版記錄只做輕量版，遊記網站留到第二版 | 記錄的素材只能在旅途中收集，先累積資料再設計遊記 |
| 時間以時段為主 | 舊行程多數項目沒有鐘點；避免 AI 編造精確時間 |
| 備案分兩種：整天替換、項目內擇一 | 兩趟舊行程各用了一種 |
| 景點圖片用 AI 示意插畫加實景照片連結 | 地圖服務的照片不能保存與離線顯示 |
| 邀請制、三種角色 | 記錄需要同行者寫入；開放註冊等於讓陌生人花用量費 |

### 技術

| 決策 | 理由 |
|---|---|
| Vercel、Neon、R2、Better Auth、Claude API、Google Places、Open-Meteo | 見 `docs/vendors.md` |
| 用 `pg` 連線池加 `attachDatabasePool` | Neon 給開發代理的指引：部署在 Vercel 時的建議做法 |
| Drizzle，資料表、型別、驗證規則出自同一份定義 | 規格要求全程型別與結構定義 |
| 總晚數由城市段推算 | 規格寫「增減晚數後，後續城市日期自動順延」 |
| 另有總天數固定的晚數調配 | 擁有者機票日期固定；做成一次操作，避免兩步之間總天數暫時改變、還原要按兩次 |
| 種子資料掛在固定的種子帳號下 | 登入功能完成前沒有真正的使用者 |
| 交通路線、行程資訊、景點卡、訂位、天氣不在還原快照內 | 快照只涵蓋行程結構與項目；擴大快照會讓還原牽動訂位與照片的關聯 |
| 城市段 N 晚有 N 天，最後一段多一天為離開當天 | 移動日歸屬於抵達的城市段 |
| 最後一段增減晚數時保留離開當天 | 回程航班等項目應留在最後一天 |
| 被擠掉的項目回到未排入，依原日期順序排列 | 不刪除使用者的內容；長行程一次擠掉多天時仍好整理 |
| 修改紀錄採整趟行程快照，保留最近 50 步可還原 | 還原可靠、AI 提案可整批還原；代價是佔空間 |
| Vercel 建置前自動套用遷移 | 預覽部署套用在自己的資料庫分支；正式部署隨合併套用 |
| 需要資料庫的測試各自建立臨時資料庫 | 見「被否決過的做法」 |
| 系統字型，不用 `next/font/google` | 建置不依賴連外 |

## 已知 bug 與技術債

### 已知限制

- 還原會建回被刪除的城市段與項目，但訂位與照片對它們的連結在刪除當下已解除，不會自動接回。訂位與照片功能尚未實作。
- 在最後加一個城市時，原本最後一段的離開當天被移除，上面的項目回到未排入，需人工重新安排。這是刻意的。
- 沒有反向遷移檔。回復靠資料庫分支重置（預覽）與時間點還原（正式）。與原驗收條件「遷移檔可回復」字面不同，擁有者尚未表態：待確認。

### 技術債

- `src/trip/core.ts` 不判斷權限，也還沒有對外入口。接上頁面或 Server Action 時，必須先以 `getActor()` 取得身分並經 `src/auth/permissions.ts` 檢查。
- 行程頁目前不能修改行程名稱、出發日、城市段的抵達方式與建議天數（核心邏輯已有，畫面未做）；也不能刪除行程。
- 城市段的建議天數與理由只顯示，要等 AI 骨架提案（T13）填入。
- 實際呼叫 Google Places 只能在正式環境驗證（開發環境沒有金鑰、也連不到）；測試以替身代替。請擁有者在正式環境新增一個帶地點的項目，確認顯示「已驗證」（沒有「未驗證」標籤）。
- `CRON_SECRET` 需由擁有者加入 Vercel 正式環境，否則座標不會在 30 天後清除。
- 已存在的種子資料與先前建立的城市都是未驗證；目前沒有「補查」既有地點的操作。
- 地點的國家代碼沒有寫入（地圖服務回傳的內容不保存）。
- 願望清單的地點查詢沒有每位使用者的次數上限（規格的 `user_daily_ai` 是 AI 用；地點查詢的個人上限尚未訂）。
- 願望條目目前只能在建立行程時帶入；既有行程「從願望清單加入」的操作還沒做。
- 實際呼叫 Claude API 只能在正式環境驗證（開發環境沒有金鑰）。一次骨架提案約需半分鐘；若超過 Vercel 函式的執行時間上限會中斷，需在正式環境觀察。
- 每日畫面還沒有「請 AI 安排這一天」的入口，待 T14。
- 提案的操作不含新增訂位；景點卡、行程資訊的操作採用後不能還原。
- 每日畫面的拖曳只限同一時段內；換時段要改時間。
- 時區判斷：有地圖服務時以城市座標判斷；查不到座標才用常見城市對照表或請使用者選。
- 季節配色以北半球月份為準、南半球依時區反轉；熱帶地區（如曼谷）沒有四季之分，仍依月份配色。
- 每次登入都會多查一次邀請名單（工作階段建立前），用量小，可接受。
- 登入失敗時，登入頁只顯示「可能不在邀請名單內」，不區分其他原因（例如使用者在 Google 頁面取消）。
- 交通路線、行程資訊、景點卡、訂位、天氣的修改不寫入修改紀錄、不能還原。目前只有新增或覆寫，沒有刪除與修改的操作。
- 種子帳號 `seed-owner`（`seed@tripworld.invalid`）是假帳號。它沒有 Google 登入方式，也不在邀請名單內，無法登入；管理者在行程列表按「加入範例行程」，會以自己為擁有者另外建立一份。
- 種子地點一律未驗證；T7 完成後可用種子檔裡保留的地圖搜尋字串（曼谷）驗證。
- `place.city_place_id` 與 `trip_place.cover_photo_id` 沒有外鍵。
- `quota` 資料表已建立但沒有程式使用，數值待里程碑一實測後訂定。
- `change_log` 的 `entity` 一律為 `trip`，逐實體差異未實作。
- `package.json` 的 `@neon/env` 由 `neon init` 加入，目前沒有程式使用；是否保留：待確認。
- `neon.ts` 是 `neon init` 產生的預設內容。`neon deploy` 從未執行過（先前的開發環境連不到 Neon API）；是否需要執行：待確認。
- 預設範本的 `public/*.svg` 與 `src/app/favicon.ico` 未使用、未清理。
- 端對端測試以資料庫直接建立登入狀態（`e2e/prepare.ts`），沒有測到 Google 登入本身。
- 沒有程式碼格式化工具。

### 未驗證

- claude.ai 專案知識庫裡的文件比程式庫舊：產品規格為 v0.3.1（程式庫 v0.4）、資料結構與里程碑拆解未同步。以程式庫 `docs/` 為準。

## 被否決過的做法

| 做法 | 否決原因 |
|---|---|
| 全面改用 Firebase（Firestore 或 SQL Connect） | 資料高度關聯，Firestore 讓晚數平移與還原變複雜；SQL Connect 試用期後每月約 9.37 美元起且失去離線同步；綁定專屬服務違反可搬遷原則 |
| Supabase | 免費專案閒置一週會暫停；付費每月 25 美元起，不適合間歇使用 |
| Auth.js | 團隊已併入 Better Auth，新專案建議用後者 |
| 由 Vercel 管理的 Neon 整合（Vercel 市集） | 會另建新資料庫，用不上既有專案；不支援 `neon login`；與 Neon 管理的整合不能並存 |
| 對話為主的規劃介面、表單精靈 | 行程會埋在訊息裡；表單精靈沒有持續互動 |
| 原生 App | 雙平台開發與上架成本過高 |
| 自管主機 | 自用階段流量小，託管服務省去主機維運 |
| 串接航班與訂房的即時價格 | 需要商業合作或付費授權，與自用定位不相稱 |
| 保存或離線顯示地圖服務的照片 | 服務條款不允許 |
| 第一版不配圖 | 擁有者選擇 AI 示意插畫 |
| `export const dynamic = "force-dynamic"` | 與這個版本 Next.js 的 `cacheComponents` 不相容，建置失敗。改用 `await connection()` |
| `next/font/google` | 建置時要連外下載字型，離線環境失敗 |
| 測試以獨立 schema 隔離 | 遷移檔裡的列舉型別固定建在 `public`，換 schema 會找不到型別。改為每組測試建立臨時資料庫 |
| 直接執行 `tsc --noEmit` | 全新環境沒有 `.next` 的型別檔，`LayoutProps` 找不到。改為先執行 `next typegen` |
| 在程式庫還空著時匯入 Vercel 後不指定框架 | 框架落在 Other，部署後整站 404。已在 `vercel.json` 指定 |
| 在 Vercel 註冊流程中找區域設定 | 沒有這個選項。新專案預設在美國東岸，以 `vercel.json` 指定 `sin1` |
| 逐欄位差異的修改紀錄 | 還原邏輯複雜且容易出錯，先採整趟快照 |
| 以開放街圖為基礎的地點服務 | 亞洲店家資料完整度通常較差；保留為日後備案 |

## 給接手者的提醒

- 先前的開發環境（雲端沙箱）連不到 Neon API 與 Google Fonts，所以 `neon login`、`neon deploy`、`neon env pull` 都沒在那裡成功過。在擁有者自己的電腦上應該可行：待確認。
- 擁有者偏好：繁體中文（台灣用語）、精簡、先給結論與理由、逐項確認、要可直接使用的成果。
- 金鑰不要請擁有者貼進對話。
