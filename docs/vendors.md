# TripWorld 供應商決策紀錄（任務 T1）

- 查證日期：2026-11-27
- 狀態：決策紀錄。總表全數採用，2026-11-27 確認
- 價格皆為美元標價，取自各家官方頁面或文中註明的第三方整理；會隨時間變動，引用前請重新核對
- 已定事項：景點示意插畫採 **B 線稿淡彩** 風格

## 1. 總表

| 項目 | 採用 | 自用階段月費 | 展示階段的變化 |
|---|---|---|---|
| 應用託管 | Vercel | Hobby 方案 $0 | 公司對外展示屬商業用途，須升級 Pro，每席每月 $20 |
| 資料庫 | Neon（PostgreSQL） | Free 方案 $0 | 超出免費額度後改 Launch，按用量計費、無月費下限 |
| 物件儲存 | Cloudflare R2 | 10 GB 內 $0 | 每 GB 每月 $0.015，流出流量免費 |
| 登入 | Better Auth 加 Google 登入 | $0（函式庫，資料存自己的資料庫） | 不變 |
| AI 模型 | Claude API：Sonnet 5.5 負責提案，Haiku 5.5 負責解析與整理 | 按用量，估每趟行程約 $4 | 隨使用人數等比增加 |
| 網路搜尋 | Claude API 內建搜尋工具 | 每 1,000 次 $10 | 不變 |
| 地點驗證 | Google Places API（新版） | 預期落在免費額度內 | 視用量，見第 3 節 |
| 天氣 | Open-Meteo | $0（限非商業用途） | 商業用途須訂閱，官網未列金額，需洽詢 |
| 插畫生成 | 里程碑二試產後決定，候選為 GPT Image 2、Gemini 3.1 Flash Image | 每張約 $0.01 至 $0.10 | 不變 |

**自用階段固定月費為 $0**，支出只有 AI 與插畫的用量費。以一趟行程估算：AI 約 $4、插畫約 $1 至 $2，合計每趟約 $5 至 $6。這是依假設算出的估計值（一趟約 100 次 AI 呼叫、50 次搜尋、15 張插畫），實際數字待里程碑一實測。

## 2. 各項理由與替代方案

### 應用託管：Vercel

- **理由**：框架原廠平台，部署 Next.js 最不需要額外設定；每次推送自動產生預覽網址。
- **限制**：Hobby 方案限個人、非商業用途。自用階段符合；轉為崴浤展示作品時必須改 Pro。
- **區域**：新專案的運算預設在美國東岸。本專案以 `vercel.json` 指定新加坡，與資料庫同區。
- **替代**：Cloudflare Workers。費用更低，但 Next.js 需經轉接層，設定較多。
- **可搬遷性**：程式本身是標準 Next.js，日後可改以容器部署到自管主機。

### 資料庫：Neon

- **理由**：標準 PostgreSQL；免費方案每個專案每月 100 CU 小時、1 GB 儲存，閒置後自動休眠、連線時喚醒，適合一年只密集使用幾次的旅行工具。可為每個程式分支開獨立資料庫分支，適合 AI Agent 平行開發與測試。
- **替代**：Supabase。功能更全（內含登入與儲存），但免費專案閒置一週會被暫停，付費方案每月 $25 起，對間歇使用的自用工具不划算。
- **注意**：免費方案儲存滿 1 GB 時寫入會失敗而不是加收費用。照片不進資料庫，1 GB 對行程資料相當充裕。

### 物件儲存：Cloudflare R2

- **理由**：S3 相容，符合可搬遷要求；流出流量免費，照片與插畫被反覆瀏覽不會產生流量費；每月 10 GB 免費。
- **估算**：照片壓縮後每張約 0.3 MB，一趟 300 張約 90 MB，10 GB 可容納約一百趟。
- **替代**：託管平台自家的檔案儲存，整合較省事，但綁定平台。

### 登入：Better Auth

- **理由**：過去的主流函式庫是 Auth.js，其團隊已於 2025 年 9 月併入 Better Auth，新專案建議改用後者，Auth.js 僅維持安全性更新。Better Auth 為開源函式庫，使用者資料存在自己的 PostgreSQL，沒有按人頭計費。
- **替代**：Clerk 等託管登入服務，設定最快，但使用者資料在外部服務，且邀請名單與行程角色仍須自己實作。

### AI 模型：Claude API

- **揭露**：這項建議由 Anthropic 的模型提出，有立場上的偏向。其他主要供應商的同級模型同樣能勝任；程式把模型呼叫包在單一模組內，更換供應商不需改動其他部分。
- **分工**：
  - Sonnet 5.5（每百萬 token 輸入 $2、輸出 $10）：城市分配、每日提案、景點卡撰寫，需要推理與結構化輸出。
  - Haiku 5.5（十萬 token 以內的提示，每百萬 token 輸入 $0.10、輸出 $0.50）：確認信解析、願望清單整理、天氣建議，量大而單純。
- **搜尋**：使用 API 內建搜尋工具，每 1,000 次 $10，不必另外串接搜尋服務。
- **成本控制**：固定不變的系統提示與行程內容使用提示快取；規格中的每日次數上限直接對應這筆費用。

### 天氣：Open-Meteo

- **理由**：免費層不需金鑰，每日 10,000 次，遠超需求；提供未來數日預報。
- **限制**：免費層僅限非商業用途，須標示資料來源。展示階段需訂閱商業方案。
- **影響**：閱覽頁的天氣區塊需加上來源標示。
- **接入（2026-12-09，T20）**：位置用 Open-Meteo 自己的地名查詢（geocoding-api.open-meteo.com），不把 Google Places 的座標拿來查天氣；每趟每天最多 20 次呼叫。來源標示為「Open-Meteo.com」。

### 插畫生成：試產後決定

- **做法**：以 B 風格，用同一組提示詞在兩個候選服務各生成廣島的六個景點，比較線條穩定度與跨景點一致性，再定案。
- **費用量級**：各家計價單位不同（按張、按像素、按 token），換算後每張約 $0.01 至 $0.10。每個地點只生成一次並共用，一趟行程新增約 15 張，費用在 $2 以內。
- **排程**：屬里程碑二。
- **接入（2026-12-09，T23）**：兩家都接上，同一個介面，以環境變數 `ILLUSTRATION_PROVIDER` 切換；管理者在 `/admin/illustrations` 並排試產比較。OpenAI 用 1536×1024、品質 medium；Gemini 用長寬比 3:2。第三方整理的價格（未以官方頁面核對）：OpenAI gpt-image-2 medium 每張約 $0.04 至 $0.05；Gemini 3.1 Flash Image 1K 每張約 $0.067。另有第三方資料說 gpt-image-2 將於 2027-02 由新版取代，未核對；模型名稱可用環境變數覆寫。

## 3. 地圖服務條款對設計的影響

查閱 Google Maps Platform 服務條款後，有三點反映在資料結構（`data-model.md` 第 3 節）：

| 條款內容 | 對設計的影響 |
|---|---|
| 地點識別碼（place_id）可以保存 | `Place.providerPlaceId` 長期保存，作為地點的主要對應鍵 |
| 經緯度只能暫存 30 天，逾期須刪除 | 座標視為快取，記錄取得時間，逾 30 天自動清除並在需要時重新查詢；手機離線資料中的座標同樣受此限制 |
| Places 內容不得搭配非 Google 的地圖顯示 | 地圖檢視必須使用 Google 地圖，或以連結跳轉到 Google 地圖 App |

條款對名稱、營業時間、照片的保存沒有明文許可，因此：

- **名稱**：保存 AI 或使用者撰寫的名稱，不保存 Places 回傳的名稱欄位。Places 只用來確認「這個地方存在」並取得識別碼。
- **營業時間與門票**：由 AI 依網路搜尋撰寫在景點卡上並標示取得日期，不取自 Places。
- **照片**：只提供連結。

**計費方式的選擇**：

- 以文字搜尋且只要求回傳識別碼：屬於 Essentials（IDs Only）等級，不計費。
- 再以識別碼查詢基本資料（座標、地址）：Place Details Essentials，每月 10,000 次免費，之後每 1,000 次 $5。
- 應避免的用法：文字搜尋直接要求完整欄位，屬 Pro 等級，每月 5,000 次免費，之後每 1,000 次 $32。

以上是對條款文字的理解，不是法律意見。轉為公司對外展示之前，應由負責合約的人再讀一次原文。

**替代方案**：以開放街圖（OpenStreetMap）資料為基礎的地點服務，資料可長期保存、可搭配任何圖資；代價是亞洲地區的店家資料完整度通常不如 Google。若 30 天座標限制在實作離線閱覽時造成困擾，再評估改用或併用。

## 4. 評估過但不採用：全面改用 Firebase

2026-11-27 評估，結論為維持原方案。

- 資料高度關聯，Firestore 的文件模型會讓晚數平移、提案還原等操作變複雜；改用 SQL Connect 則試用期後每月 $9.37 起，且失去離線同步的好處。
- 資料庫與 AI 換成專屬服務，違反「元件維持標準、可搬遷」的原則。
- 離線需求以讀取為主，用手機端快取加待送出佇列即可處理。
- 全用 Firebase 的好處是單一帳單、登入省事、沒有非商業用途限制；若日後重視這幾點可再評估。

## 5. 資料來源

- Vercel：https://vercel.com/docs/plans/hobby 、https://vercel.com/pricing 、https://vercel.com/docs/functions/configuring-functions/region
- Neon：https://neon.com/pricing 、https://neon.com/faqs/free-plan-limits-and-quotas
- Supabase：https://supabase.com/pricing
- Cloudflare R2：https://developers.cloudflare.com/r2/pricing
- Better Auth 與 Auth.js：https://github.com/nextauthjs/next-auth/discussions/13252
- Claude API：https://platform.claude.com/docs/en/about-claude/pricing
- Google Maps Platform 價格：https://developers.google.com/maps/billing-and-pricing/pricing
- Google Maps Platform 服務條款：https://cloud.google.com/maps-platform/terms/maps-service-terms
- Open-Meteo：https://open-meteo.com/en/pricing
- Firebase：https://firebase.google.com/pricing 、https://firebase.google.com/docs/app-hosting/costs
- 圖像生成價格（第三方整理）：https://www.cometapi.com/ai-image-api-pricing/ 、https://invideo.io/blog/ai-image-model-pricing/
