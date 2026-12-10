# TripWorld 進度交接

- 交接日期：2026-12-09（里程碑二程式完成、待擁有者驗收；里程碑三已拆解，見 `docs/milestone-3.md`）
- 交接自：claude.ai 對話（2026-11-27 至 11-30）；T6、T4、T8、T9、介面改版、T7、T10、T12、T13、AI 草案與卡片諮詢由 Claude Code 雲端工作階段完成
- 只記載已確認的事實；不確定處標示「待確認」

## 程式庫現況

- 程式庫：`KenLuo/tripworld`（私有）
- 正式網址：`https://tripworld-zeta.vercel.app`
- Neon：組織 `org-royal-bar-14865831`、專案 `frosty-cell-24942922`、預設分支 `production`、區域新加坡
- Vercel 與 Neon 已連結，`/api/health/db` 在正式網址回傳正常（擁有者於 11/30 確認）。連結採哪一種整合：待確認（建議的是由 Neon 管理的整合）

### 分支與合併請求

#1 至 #31 已合併進 `main`（#20 為已確定的安排、匯入確認信、規劃前的提問，含第十個遷移 `0009_arrangements_interview`；#21 為 AI 提案直接採用與標示等 12 項改善與每日畫面的匯入確認信，含第十一個遷移 `0010_trip_place_website`，2026-12-08 合併）。#23 為未排入貼地圖連結由 AI 填寫、AI 參考地點位置、列表直接開每日行程，沒有新的遷移（2026-12-08 合併）。#24 至 #26 為交接文件更新。#27 為一鍵排整趟的長城市段拆批，含第十二個遷移 `0011_daily_batch_parts`。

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
| #12 | T13 AI 骨架提案 | 已合併（2026-12-01） |
| #13 | 建立行程的 AI 草案、AI 以已規劃內容為背景、卡片的 AI 諮詢、每日上限 50 次 | 已合併（2026-12-01） |
| #14 | AI 用量與費用、出發地與往返日期、城市的當地與英文名稱、草案列表醒目化 | 已合併（2026-12-01） |
| #15 | 數字欄位清空後變成 0 的修正（另一個工作階段） | 已合併（2026-12-01） |
| #16 | T14 AI 每日提案；T11 景點卡頁；T15 AI 景點卡與住宿建議 | 已合併 |
| #17 | T14 延伸：一鍵排整趟每日行程 | 已合併 |
| #18 | 合併後自動清除 Vercel 預覽部署 | 已合併 |
| #19 | 行程列表可刪除行程（只有擁有者） | 已合併 |
| #20 | 已確定的安排、匯入確認信、規劃前的提問 | 已合併 |
| #21 | AI 提案第一次直接採用與標示、景點卡官網與實景照片、住宿加入行程、拖到別的時段、每日畫面匯入確認信 | 已合併（2026-12-08） |
| #22 | 文件：交接補上合併請求編號 #21 | 已合併（2026-12-08） |
| #23 | 未排入貼地圖連結由 AI 填寫（可排入最佳時間）、AI 以指定地點的位置判斷順路、列表直接開每日行程 | 已合併（2026-12-08） |
| #24 至 #26 | 交接文件：補上 #22、#23，記下驗收前置與 25 天行程實測 | 已合併（2026-12-08） |
| #27 | 一鍵排整趟：超過 7 天的城市段拆成幾批排 | 已合併（2026-12-08） |
| #28 | 每日畫面「請 AI 排行程」排超過 7 天的城市段時也分批 | 已合併（2026-12-08） |
| #29 | 文件：T16 驗收完成，拆解里程碑二 | 已合併（2026-12-08） |
| #30 | 里程碑二 T17：手機閱覽頁 | 已合併（2026-12-08） |
| #31 | 里程碑二 T21：行程資訊頁 | 已合併（2026-12-08） |
| #32 | 里程碑二 T18：離線（Service Worker、加入主畫面） | 已合併（2026-12-09） |
| #33 | 里程碑二 T19：密碼分享，含第十三個遷移 `0012_share_link_label` | 已合併（2026-12-09） |
| #34 | 里程碑二 T20：天氣預報，含第十四個遷移 `0013_weather_usage` | 已合併（2026-12-09） |
| #35 | 里程碑二 T22：長行程的瀏覽（城市快捷列、景點依城市篩選） | 已合併（2026-12-09） |
| #37 | 里程碑二 T23：示意插畫（OpenAI 與 Gemini 試產、R2 儲存） | 已合併（2026-12-09） |
| #38 | 文件：拆解里程碑三，記下擁有者的六項決定 | 已合併（2026-12-09） |
| #39 | 里程碑三 T25：旅途記錄的資料與核心邏輯，含第十五個遷移 `0014_item_record` | 已合併（2026-12-09） |
| #40 | 里程碑三 T26：閱覽頁打卡與短文 | 已合併（2026-12-09） |
| #41 | 里程碑三 T27：旅途照片 | 已合併（2026-12-09） |
| #42 | 里程碑三 T28：離線記錄 | 已合併（2026-12-09） |
| #43 | 里程碑三 T29：計畫與實際對照 | 已合併（2026-12-09） |
| #45 | 里程碑三 T30：用量上限與管理頁，含第十六個遷移 `0015_quota_weather` | 已合併（2026-12-09） |
| #47 | 里程碑三 T31：出發前檢查與行程備份 | 已合併（2026-12-09） |
| #91 | 邀請名單新增一次性邀請連結（家人點連結以 Google 登入即加入名單與行程），含第十七個遷移 `0016_invite_link` | 已合併（2026-12-09）；真實 Google 登入待擁有者在正式網址實測 |

正式資料庫已套用第一個遷移（合併 #2 後的正式部署成功）。第二、三個遷移（`0001_local_title`、`0002_auth_tables`）隨 #6、#7 合併；正式環境登入成功，可推知已套用。第四、五個遷移（`0003_place_lookup`、`0004_proposal_decision`）隨 #11 合併；正式環境地點查詢成功，可推知已套用。T13 沒有新的遷移。AI 草案的第六個遷移 `0005_trip_draft` 隨 #13 合併。第七個遷移 `0006_ai_usage_travel`（`ai_call` 表、行程的往返欄位、地點的英文名稱）隨 #14 合併。T14 每日提案沒有新的遷移。T15 新增第八個遷移 `0007_lodging_search`（`lodging_advice` 表、`ai_call.web_searches`），隨 #16 合併部署時套用。一鍵排整趟每日行程新增第九個遷移 `0008_daily_batch`（`daily_batch`、`daily_batch_segment` 兩張表），合併部署時套用。長城市段拆批新增第十二個遷移 `0011_daily_batch_parts`（`daily_batch_segment` 新增 `day_from`、`day_count`，主鍵改為批次加順序；既有資料的順序本來就不重複，可直接套用），合併部署時套用。T30 新增第十六個遷移 `0015_quota_weather`（`quota_scope` 加一個值，只新增、不改既有資料），合併部署時套用。一次性邀請連結新增第十七個遷移 `0016_invite_link`（新增 `invite_link` 表，不改既有資料），隨 #91 合併部署時套用。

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
| T14 延伸：一鍵排整趟每日行程 | 「AI 提案」分頁一鍵依城市段逐段排（瀏覽器逐段呼叫路由處理器）；每段一份提案；後段附前段待決定提案的摘要；失敗停下、中斷後詢問才繼續、結束這次；前段變動時提示重新排；每段計一次並預檢 | `src/ai/daily-batch.ts`、`src/app/api/trips/[tripId]/daily-batch/route.ts`、`src/app/trips/[tripId]/proposals/daily-batch-panel.tsx`、`drizzle/0008_daily_batch.sql` |
| 已確定的安排、匯入確認信、規劃前的提問（12/08） | 建立行程三步：條件 → 已確定的安排 → 提問 → AI 擬草案；安排可自己填或匯入確認信（一次 5 份、逐份解析、待核對、原始檔不保存），AI 照確定日期時刻規劃並寫銜接方式；建立行程後成為訂位與對應項目，行程頁可隨時加並列出日期衝突；提問用 Sonnet、可多選、每十題確認、不計入每日次數 | `src/bookings/`、`src/ai/interview.ts`、`src/ai/draft.ts`、`src/app/api/import/route.ts`、`src/app/_ui/arrangements-panel.tsx`、`drizzle/0009_arrangements_interview.sql` |
| AI 提案與景點卡等 12 項改善（12/08） | 第一次的提案（只在空白日子或新備案加內容、為沒有卡的地點寫卡）直接採用，其餘仍勾選；採用後跳到第一個有變動的日子，變動項目虛線框加標記、日期列標點，可清除；卡片的問 AI 在原頁面確認；每日畫面在原頁面開景點卡、沒有卡可請 AI 寫；景點卡加官網（AI 搜尋或自填）與實景照片連結，卡片內網址可點；新增備案可請 AI 排；住宿建議可選一家加入行程（第一天的入住項目）；等待 AI 時整頁凍結並顯示動畫；項目可拖到別的時段 | `src/proposals/engine.ts`（`isFirstTimeProposal`、`autoAcceptIfFirstTime`、`summarizeChanges`）、`src/app/trips/[tripId]/highlight.ts`、`src/app/trips/[tripId]/proposals/proposal-review.tsx`、`view.ts`、`src/app/trips/[tripId]/days/place-card-dialog.tsx`、`src/app/_ui/busy-overlay.tsx`、`linked-text.tsx`、`src/trip/core.ts`（`moveItem` 可一併改時間）、`src/ai/daily.ts`（備案）、`drizzle/0010_trip_place_website.sql` |
| 未排入貼地圖連結、AI 參考地點位置（12/08） | 未排入可貼 Google 地圖連結或名稱，AI 上網查資料寫成一項，或「排入最佳時間」直接排進最順路的一天與時段（直接採用）；給 AI 的行程背景附上使用者指定地點的位置，不改用同名分店；地圖連結帶座標時只在附近 300 公尺內搜尋；問 AI 寫出同一地點名稱時保留原本那一家；行程列表點進已排過每日項目的行程直接開每日行程 | `src/ai/intake.ts`、`src/ai/intake-model.ts`、`src/ai/context.ts`、`src/ai/consult.ts`、`src/places/service.ts`、`src/app/trips/ai-actions.ts`、`src/app/trips/[tripId]/days/days-view.tsx` |
| T21 行程資訊頁（12/08） | 「行程資訊」分頁：區塊的標題、當地語言標題、引言、條目，可新增、修改、上下移動、刪除；閱覽頁可展開 | `src/app/trips/[tripId]/tips/`、`src/trip/core.ts`（`updateTipSection`、`removeTipSection`、`moveTipSection`）、`src/trip/read.ts`（`getTripTips`） |
| T17 手機閱覽頁（12/08） | 帶出門看的唯讀頁面 `/trips/[id]/view`：旅途中一打開就是今天；日期橫向切換；項目依時段、備案收合、景點卡在項目下方展開；項目對應的訂位與已確定的安排；訪客看不到的欄位不會送出；旅途中從列表直接開這一頁；行程頁封面有「帶出門看 →」 | `src/trip/travel-view.ts`、`src/trip/today.ts`、`src/app/trips/[tripId]/view/`、`src/trip/read.ts`（`traveling`）、`src/app/trips/trip-hero.tsx` |
| 刪除行程 | 行程列表卡片上的刪除按鈕（只有擁有者看得到，權限 `trip.delete`）；卡片上確認一次；附屬資料由串聯刪除一併移除，地點與願望條目保留，條目不再排在任何一天時回到「想去」；無法還原，沒有新的遷移 | `src/trip/core.ts`（`deleteTrip`）、`src/app/trips/delete-trip-button.tsx`、`src/app/trips/actions.ts`（`deleteTripAction`）、`src/auth/permissions.ts`（`roleCan`） |
| T6 舊行程測試資料 | 廣島與曼谷種子資料，`npm run db:seed` 一行載入、可重複執行；核心邏輯補上總天數固定的晚數調配、行程與城市段與版本的其他欄位、天氣、交通路線、行程資訊、景點卡、訂位 | `src/seed/`、`scripts/seed.ts`、`src/trip/core.ts`、`docs/seed-data.md`、`drizzle/0001_local_title.sql` |

單元與整合測試共 338 項（12/09 hydration 修正新增 `src/app/trips/format.test.ts` 4；12/09 里程碑三 T31 出發前檢查新增 `src/trip/backup.test.ts` 3、`src/trip/preflight.test.ts` 5，權限測試的行數增加；12/09 里程碑三 T30 用量上限新增 `src/usage/quotas.test.ts` 5；12/09 里程碑三 T29 計畫與實際新增 `src/trip/journal.test.ts` 1、`src/photos/service.test.ts` 2；12/09 里程碑三 T28 離線記錄新增 `src/offline/outbox-rules.test.ts` 3、`src/photos/service.test.ts` 3；12/09 里程碑三 T27 照片新增 `src/photos/service.test.ts` 8、`src/photos/client.test.ts` 2、`src/storage/s3.test.ts` 1；12/09 里程碑三 T25 旅途記錄新增 `src/trip/records.test.ts` 9、`src/trip/record-status.test.ts` 2；12/09 #36 標誌新增 `src/app/_ui/logo-art.test.ts` 5；12/09 T23 示意插畫新增 `src/storage/s3.test.ts` 6、`src/illustrations/provider.test.ts` 4、`src/illustrations/service.test.ts` 5；12/09 T20 天氣預報新增 `src/weather/service.test.ts` 7；12/09 T19 密碼分享新增 `src/auth/share.test.ts` 8；12/08 T21 行程資訊新增 `src/trip/tips.test.ts` 2；12/08 T17 閱覽頁新增 `src/trip/travel-view.test.ts` 5；12/08 每日畫面分批新增 `src/ai/daily-batch.test.ts` 1；長城市段拆批新增 `src/ai/daily-batch.test.ts` 2；12/08 貼地圖連結新增 `src/ai/intake.test.ts` 3、`src/places/service.test.ts` 1；12/08 的 12 項改善新增 `src/proposals/engine.test.ts` 3、`src/trip/core.test.ts` 1、`src/ai/daily.test.ts` 1、`src/ai/daily-batch.test.ts` 1、`src/app/_ui/linked-text.test.ts` 2；已確定的安排與提問新增 `src/bookings/bookings.test.ts` 5、`src/ai/interview.test.ts` 4、草案測試 2；刪除行程新增 `src/trip/core.test.ts` 1；一鍵排行程新增 `src/ai/daily-batch.test.ts` 6；T11 新增 `src/trip/read.test.ts` 1、T15 新增 `src/ai/cards.test.ts` 3；T14 每日提案新增 `src/ai/daily.test.ts` 4；AI 用量與往返新增 `src/places/airports.test.ts` 3、`src/ai/pricing.test.ts` 2，草案測試改寫為 9 項；AI 草案新增 `src/ai/draft.test.ts` 7、卡片諮詢新增 `src/ai/consult.test.ts` 4、骨架背景 1；T13 新增 `src/ai/skeleton.test.ts` 7；T12 新增 `src/proposals/engine.test.ts` 7；T7 新增 `src/places/service.test.ts` 9、`src/places/links.test.ts` 4；T10 新增 `src/wishes/wishes.test.ts` 4、核心邏輯 1）：`src/lib/db.test.ts` 2、`src/db/rules.test.ts` 9、`src/db/validation.test.ts` 11、`src/db/migration.test.ts` 8、`src/trip/core.test.ts` 27、`src/seed/load.test.ts` 11、`src/auth/auth.test.ts` 5、`src/auth/permissions.test.ts` 55、`src/trip/read.test.ts` 5、`src/places/timezones.test.ts` 5、`src/app/trips/[tripId]/days/periods.test.ts` 3；`src/trip/core.test.ts` 增為 28。其中 137 項需要 `TEST_DATABASE_URL`。端對端測試 33 項（12/09 hydration 修正新增 `e2e/view.spec.ts` 1、`e2e/days.spec.ts` 1，`e2e/proposals.spec.ts`、`e2e/share.spec.ts` 加查直接打開沒有 pageerror；12/09 里程碑三 T31 新增 `e2e/preflight.spec.ts` 1；12/09 里程碑三 T30 新增 `e2e/usage.spec.ts` 1；12/09 里程碑三 T29 新增 `e2e/journal.spec.ts` 1；12/09 里程碑三 T28 新增 `e2e/offline-records.spec.ts` 1；12/09 里程碑三 T27 新增 `e2e/photos.spec.ts` 1；12/09 里程碑三 T26 新增 `e2e/records.spec.ts` 1，`e2e/share.spec.ts` 加查訪客沒有打卡按鈕；12/09 T23 新增 `e2e/illustrations.spec.ts` 1；12/09 T22 新增 `e2e/long-trip.spec.ts` 2；12/09 T20 新增 `e2e/trip.spec.ts` 天氣排程端點需要密鑰 1；12/09 T19 新增 `e2e/share.spec.ts` 1；12/08 T18 離線新增 `e2e/offline.spec.ts` 1；12/08 T21 新增 `e2e/tips.spec.ts` 1；12/08 T17 新增 `e2e/view.spec.ts` 1；12/08 貼地圖連結新增 `e2e/days.spec.ts` 1；12/08 每日畫面匯入確認信新增 `e2e/days.spec.ts` 1；12/08 改善新增 `e2e/places.spec.ts` 住宿加入行程 1，並改寫每日畫面拖到別的時段、提案採用後跳轉與標示、原頁面景點卡；刪除行程新增 `e2e/trip.spec.ts` 1；`e2e/daily-batch.spec.ts` 1、`e2e/places.spec.ts` 1、`e2e/trip.spec.ts` 3、`e2e/days.spec.ts` 4、`e2e/wishes.spec.ts` 1、`e2e/proposals.spec.ts` 2、`e2e/drafts.spec.ts` 3，草案測試另檢查往返日期、城市名稱、用量），以 `npm run test:e2e` 執行，CI 會跑。

非程式的產出：

- 景點插畫風格試產（三種風格，選定 B 線稿淡彩）：`https://claude.ai/artifact/4VzMmszUPN2stUe6ZLSjaT`。這是以程式繪製的風格方向示意，不是圖像生成服務的實際產出。
- Claude Code 版外掛（另一個工作階段產出，與 Web App 並行）：說明見 `docs/claude-code-edition.md`。外掛壓縮檔不在本程式庫，取得方式：待確認。

## 進行中功能

### T4 上線狀態

- `ADMIN_EMAILS` 已加入 Vercel（正式與開發環境）。
- 2026-11-30 擁有者在正式網址以 Google 登入成功。第一次嘗試時登入按鈕停在「前往 Google…」，之後自行恢復，確切原因未查明（推測為環境變數生效前的部署）；#8 讓按鈕在請求被拒絕時顯示狀態碼與原因，下次可直接判斷。
- 擁有者已在 `/admin/invites` 加入家人的信箱（2026-12-08 擁有者確認）。

### 已決定（2026-11-30）

- 邀請名單由擁有者自己在網站上加入（`/admin/invites`）。第一位管理者以 `ADMIN_EMAILS` 指定。
- 預覽網址的 Google 登入經正式網站代轉（Better Auth `oAuthProxy`，`OAUTH_PROXY_SECRET`），2026-12-10 實測可用。登入失敗會回到登入頁並顯示錯誤代碼；排查時正式與預覽網址各開 `/api/health/auth`，比對密碼指紋，步驟見 `docs/setup-guide.md`「預覽網址登入」。

- 保留舊行程的日文副標：`day_variant`、`tip_section` 新增 `local_title` 欄位（遷移檔 `0001_local_title`，合併後部署時自動套用）。

- 需要「總天數固定、兩城市互相調配」：已在核心邏輯加入 `transferNights`，一次操作、一步還原。畫面（T8）要提供這個操作，與一般的晚數加減並存。
- 廣島舊行程是 2026 年（6/4 至 6/9）。
- 介面要兼顧電腦橫式與手機直式、看起來舒服悠閒，城市段依季節配色；建立行程不問時區，由城市自動判斷。
- 下一步先做 T9（已完成），T7 地點服務在後。

## 未開始的待辦

依 `docs/milestone-1.md` 的順序。里程碑一目標日 2026-12-20。

| 順序 | 任務 | 前置 | 備註 |
|---|---|---|---|
| — | T17 手機閱覽頁 | 無 | 完成（2026-12-08） |
| — | T21 行程資訊頁 | T17 | 完成（2026-12-08） |
| — | T18 離線 | T17 | 完成（2026-12-08） |
| — | T19 密碼分享 | T17 | 完成（2026-12-09） |
| — | T20 天氣預報 | T17 | 完成（2026-12-09）；實際呼叫待正式環境驗證 |
| — | T22 長行程的瀏覽檢查 | T17 | 完成（2026-12-09） |
| — | T23 示意插畫 | R2、圖像生成服務帳號 | 程式完成（2026-12-09）；待擁有者在 `/admin/illustrations` 試產兩家、設定 `ILLUSTRATION_PROVIDER` |
| 6 | T24 里程碑二驗收 | T17 至 T22 | 待擁有者與家人實際操作（`docs/milestone-2.md` 驗收清單） |
| 7 | 里程碑三 T25 至 T32 | 見 `docs/milestone-3.md` | 已拆解（2026-12-09）；擁有者同意六項建議（記錄改用獨立資料表、離線只記錄等）。T25 記錄的資料與核心邏輯完成（#39，2026-12-09，含第十五個遷移 `0014_item_record`）；T26 打卡與短文完成（#40，2026-12-09）；T27 照片完成（#41，2026-12-09，沒有新的遷移）；T28 離線記錄完成（#42，2026-12-09，沒有新的遷移）；T29 計畫與實際對照完成（#43，2026-12-09，沒有新的遷移）；T30 用量上限與管理頁完成（#45，2026-12-09，第十六個遷移 `0015_quota_weather`）；T31 出發前檢查程式完成（#47，2026-12-09，沒有新的遷移），清單待出發前一週內做完（見「出發前檢查紀錄」）；T32 程式端已無待辦，演練腳本與驗收紀錄在 `docs/milestone-3.md`，待擁有者 1 月下旬演練 |

T16 里程碑一驗收：擁有者 2026-12-08 表示驗收完畢。里程碑二目標 2027-01-10、底線 01-20，已拆解於 `docs/milestone-2.md`；里程碑三（目標 2027-01-24）已於 2026-12-09 拆解於 `docs/milestone-3.md`，六項待決定事項擁有者全部照建議。擁有者 2026-12-09 決定：插畫不延後（在里程碑二做）；離線只做唯讀（T18 已依此實作）；Cloudflare R2 已申請。

Google Cloud 已設定完成（2026-11-30）；Claude API 已申請並設定 `ANTHROPIC_API_KEY`（2026-12-01）；`CRON_SECRET` 已在 Vercel 正式環境設定（擁有者 2026-12-08 確認）。Cloudflare R2 擁有者 2026-12-09 告知已申請，金鑰尚未設定到 Vercel。圖像生成服務尚未選定。

### 出發前檢查紀錄（T31）

擁有者出發前一週內（座標更新要在 2027-01-31 之後）打開葡萄牙行程的「出發前檢查」逐項做完，結果記在這裡。行程頁的人工確認只列這趟出門前的準備；各服務試過、飛航模式打卡測試、預算警示屬於系統驗收，只記在這張表（#62）。

| 項目 | 結果 | 日期 |
|---|---|---|
| AI（Claude）提案一次 | 待做 | |
| 地點查詢（貼一個地圖連結） | 待做 | |
| 天氣（出發前 7 天內按「更新天氣」） | 待做 | |
| 照片上傳一張再刪掉（R2） | 待做 | |
| 示意圖（可略過） | 待做 | |
| Vercel Cron Jobs 兩個排程都成功 | 待做 | |
| 更新座標，顯示全部撐得到回家那天 | 待做 | |
| 下載備份並存到手機以外 | 待做 | |
| 備份匯回測試資料庫一次（`npm run db:import-trip`） | 待做 | |
| 家人手機加入主畫面並登入 | 待做 | |
| 家人手機飛航模式開過閱覽頁 | 待做 | |
| 飛航模式打卡後自動送出 | 待做 | |
| 各服務後台的每月預算警示 | 待做 | |
| 分享連結以無痕視窗試過密碼 | 待做 | |

## 重要設計決策與理由

### 產品

| 決策 | 理由 |
|---|---|
| 自建 Web App，不沿用對話加產檔 | 實測數趟後，行程散落在對話與專案之間，介面不夠親切 |
| 行程表為主、AI 在側邊以變更提案協助 | 對話不該是資料的存放處；提案採用前看得到差異，避免 AI 改壞行程 |
| 規劃分兩階段：先排城市段與晚數，再排每日 | 擁有者的規劃習慣 |
| 建立行程的第一步是 AI 草案（期間、城市、推薦景點），卡片呈現、一句話修改、留版本 | 擁有者 12/01 要求；草案以卡片呈現、對話只下指示，避免行程埋在訊息裡 |
| 草案的景點建立後放進未排入 | 擁有者選擇；每天排什麼之後再決定 |
| 卡片的 AI 諮詢：天數不變只改一項，天數改變才通盤調整 | 擁有者要求；避免一個小修改牽動整趟行程 |
| 一鍵排整趟每日行程：依城市段逐段呼叫 AI、每段一份提案逐段審閱；依序排並附前段提案摘要；瀏覽器推動、資料庫記進度；中斷後詢問才繼續；每段計一次並預檢 | 擁有者 12/02 決定。一次呼叫排 30 天會超過回答長度與函式時間上限、錯一天要整批重試；不用 Vercel 專屬佇列以維持可搬遷 |
| 建立行程前先填已確定的安排、回答提問，再請 AI 擬草案；安排一律不可更動，AI 依確定時刻寫銜接方式 | 擁有者 12/08 要求；手上已有機票飯店時，AI 不該另外編日期 |
| 確認信可多選（最多 5 份），但逐份上傳、逐份解析，原始檔不保存，解析結果待核對 | 擁有者 12/08 選擇；Vercel 函式請求上限約 4.5 MB、Server Action 1 MB；失敗只重試一份；確認信含個資，且 R2 尚未接上 |
| 提問每輪一題、可多選，每十題問要不要再問十題；用 Sonnet、不計入每日次數 | 擁有者 12/08 選擇；提問只需判斷該問什麼，Opus 會佔掉每日 50 次 |
| 第一次的 AI 提案直接採用，其餘仍逐項勾選；採用後跳到第一個有變動的日子並標示 | 擁有者 12/08 要求：第一次排時使用者幾乎都是全選，勾選是多餘的一步；會改到既有內容時仍要看差異。直接採用仍經權限與核心邏輯，可整批還原 |
| 每日 AI 次數上限 50 次 | 擁有者選擇；草案與卡片諮詢會用得比較多 |
| AI 費用只顯示美元 | 擁有者選擇；與官方帳單一致 |
| 日期以離家日與回到家日為準，跨日由 AI 依航程判斷 | 擁有者要求；長途航班常隔天抵達，機票日期才是使用者手上確定的日期 |
| 出發地依連線位置預設，台灣為桃園 | 擁有者要求；位置只在當下推定，不保存 |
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
- 合併後清除預覽部署（`.github/workflows/cleanup-preview.yml`）需由擁有者在 GitHub 加入 `VERCEL_TOKEN`、`VERCEL_ORG_ID`、`VERCEL_PROJECT_ID` 三個 Secrets（見 `docs/setup-guide.md` 第 2 節），尚未實際執行過。
- 已存在的種子資料與先前建立的城市都是未驗證；目前沒有「補查」既有地點的操作。
- 地點的國家代碼沒有寫入（地圖服務回傳的內容不保存）。
- 願望清單的地點查詢沒有每位使用者的次數上限（規格的 `user_daily_ai` 是 AI 用；地點查詢的個人上限尚未訂）。
- 願望條目目前只能在建立行程時帶入；既有行程「從願望清單加入」的操作還沒做。
- 實際呼叫 Claude API 只能在正式環境驗證（開發環境沒有金鑰）。一次骨架提案約需半分鐘；若超過 Vercel 函式的執行時間上限會中斷，需在正式環境觀察。 擁有者 2026-12-08 表示已在正式環境測試過 AI 呼叫；逐項結果與一鍵排長段落是否超時未記錄。
- 每日畫面還沒有「請 AI 安排這一天」的入口，待 T14。
- 天氣預報（T20）的實際呼叫只能在正式環境驗證（開發環境連不到 Open-Meteo）；測試以替身代替。驗證方式：出發前七天內的行程，在每日畫面按「取得天氣預報」，或等每日排程（UTC 04:23）執行後看閱覽頁。目前沒有出發前七天內的行程時，可建立一趟明天出發的測試行程。
- 還原會帶回每天的天氣欄位（天氣在 `trip_day` 上、包含在快照內），下次取得就更新，影響小。里程碑三的記錄因同一原因不放在項目的 `actual` 欄位，見 `docs/milestone-3.md`。
- React hydration 錯誤 #418（文字不一致）已修正（12/09）：原因是 `toLocaleString("zh-TW")` 在 Node（ICU 78）於日期與「上午」之間輸出細空格 U+2009、Chromium 輸出一般空格，加上伺服器時區（UTC）與手機不同。閱覽頁、分享頁（#44）與每日畫面天氣取得時間、AI 提案時間一律改用 `src/app/trips/format.ts` 的 `zoned*` 函式，以行程時區顯示並標「當地時間」；分享連結的暫停時間（擁有者的行程頁與訪客端訊息）用 `zonedTime` 以台灣時間顯示並標「台灣時間」（擁有者 12/09 決定，出發前多半在台灣）。client component 不要再用 `toLocale*String` 顯示時間點。`e2e/hydration.ts` 的 `expectCleanLoad` 以台北時區手機打開頁面並檢查沒有 pageerror。景點卡與住宿建議的日期（`toLocaleDateString(..., { timeZone: "Asia/Taipei" })`）兩邊輸出都只有數字與斜線，保留。`e2e/photos.spec.ts` 選檔前仍先等 `networkidle`。
- 刪除整趟行程時，R2 上的旅途照片檔案不會一併刪除（資料列會刪），只佔空間。
- 提案的操作不含新增訂位；景點卡、行程資訊的操作採用後不能還原。
- 每日畫面可拖到同一天的其他時段；拖到別天仍用「編輯 → 排在哪一天」。拖到別的時段時原本的鐘點會清除。
- 第一次直接採用的判斷：目標日子沒有自己排的項目（訂位項目不算）才算空白。草案帶入的景點在未排入，不影響判斷。直接採用失敗（例如規則衝突）時，提案留在「AI 提案」分頁待勾選。
- 採用後的標示存在瀏覽器分頁的 sessionStorage，換裝置或關分頁就沒有；不寫入資料庫。
- 景點卡的「實景照片」按鈕已拿掉（#86，擁有者選擇只留「地圖」連結）；原本的 `maps/place/?q=place_id:` 網址在 iPad 的 Google 地圖 App 開不到正確地點。日後若要在 App 內看照片，可用 Maps Embed API 或地點照片服務（需另設金鑰與網域限制），尚未實作。
- 住宿建議「加入行程」只加第一天的入住項目，不建立訂位、不加退房項目；同一城市段可加入多家（例如中途換飯店），同一家不重複。
- 卡片的問 AI 一律在原頁面勾選確認，不直接採用（它是修改既有內容）。
- 已確定的安排：行程上的訂位不在還原範圍內；修改或刪除安排時對應項目會重建或移除。行程頁加了安排不會自動改其他行程，日期衝突只列出提示。HEIC 照片瀏覽器可能讀不了（截圖為 PNG 沒問題），待實機確認。PDF 與截圖的解析品質、Sonnet 提問的品質都需在正式環境實測。
- 行程上只有擁有者能匯入確認信（使用 AI 的權限）；同行編輯者可以自己填、核對與修改。
- 一鍵排整趟行程：超過 7 天的城市段平均拆成幾批（每批一份提案、計一次 AI）。拆批前擁有者實測：25 天行程（各段 12 晚以下）成功；12 晚以上的一段成功但約 77 項、5 分鐘，貼近一份提案 80 項與 300 秒（`maxDuration`）上限，因此改為拆批。拆批上線後擁有者實測：「AI 提案」分頁的一鍵排行程有分批；每日畫面「請 AI 排行程」排整個城市段原本不分批，已改為超過 7 天時也走分批（只排這一段），擁有者 2026-12-08 在正式環境實測可行。進度只在發起的分頁自動更新。拆成的幾批彼此只看得到摘要，相鄰兩批偶爾可能重複。
- 時區判斷：有地圖服務時以城市座標判斷；查不到座標才用常見城市對照表或請使用者選。
- 季節配色以北半球月份為準、南半球依時區反轉；熱帶地區（如曼谷）沒有四季之分，仍依月份配色。
- 每次登入都會多查一次邀請名單（工作階段建立前），用量小，可接受。
- 登入失敗時，登入頁只顯示「可能不在邀請名單內」，不區分其他原因（例如使用者在 Google 頁面取消）。
- 交通路線、行程資訊、景點卡、訂位、天氣的修改不寫入修改紀錄、不能還原。行程資訊已有修改、刪除與排序（T21）；交通路線仍只有新增。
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
