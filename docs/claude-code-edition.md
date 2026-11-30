# TripWorld Claude Code 版說明

- 日期：2026-11-27
- 依據：`product-spec.md`、`data-model.md`
- 定位：與自建 Web App 並行的另一套做法。不架站，行程存在本機資料夾，以 Claude Code 的 agents 與 skills 操作，產出行程網頁與旅程紀錄網頁。
- 設計稿：https://claude.ai/artifact/6YD8drfw5WY7YoFrzUQqyW （旅程規劃頁、旅程紀錄頁）
- 交付物：`tripworld-marketplace.zip`（Claude Code 外掛市集資料夾，內含外掛 `tripworld`）。**這個壓縮檔不在本程式庫內**，本文件僅作為兩套做法的對照紀錄。

## 安裝

需要 Claude Code 與 Node.js 18 以上。解壓縮後，在 `tripworld-marketplace` 的上一層啟動 Claude Code：

```
/plugin marketplace add ./tripworld-marketplace
/plugin install tripworld@tripworld-marketplace
```

## 組成

| 類型 | 名稱 | 用途 |
|---|---|---|
| 技能 | wishlist | 願望清單 |
| 技能 | plan | 兩階段規劃（城市段與晚數、每日細節）、調整、備案、擇一、飯店推薦、檢查 |
| 技能 | import-booking | 確認信與訂位截圖解析 |
| 技能 | build-plan-site | 行程網頁（完整版、分享版、密碼保護） |
| 技能 | record | 打卡、短文、照片、計畫與實際對照 |
| 技能 | build-journal | 旅程紀錄網頁（私人版、公開版） |
| Agent | trip-architect | 行程骨架 |
| Agent | day-planner | 每日項目、如何抵達、擇一與備案 |
| Agent | place-researcher | 地點查證、景點介紹卡、飯店推薦、天氣 |
| Agent | booking-parser | 訂位解析 |
| Agent | journal-writer | 記錄整理、照片登錄、公開前個資檢查 |
| Agent | trip-reviewer | 行程檢查，只讀不寫 |
| 腳本 | init-trip、apply-proposal、validate、build-plan、build-record | Node.js，無外部相依 |

## 沿用規格的設計

- `trip.json` 是唯一資料來源，欄位名稱與資料結構 v0.3 一致，日後可匯入 Web App。
- AI 只能輸出變更提案；提案先通過格式與規則驗證，使用者可逐項採用，採用後可還原。
- 骨架階段的提案只能包含城市段操作。
- 每日以「城市段內第幾天」定位；減少晚數時被擠掉的項目進入未排入。
- 時間以時段為主；航班與已訂住宿不由 AI 查詢；門票與開放時間必附取得日期。
- 分享版預設隱藏訂位代號、座位、房號、費用、成員姓名。

## 與 Web App 版的差異

| 項目 | Web App 版 | Claude Code 版 |
|---|---|---|
| 地點驗證 | Google Places | 網路搜尋比對可信來源，記錄來源網址；地圖連結以名稱搜尋組成 |
| 示意插畫 | 圖像生成 | 不生成；可自行放入 `illustrations/` |
| 分享密碼 | 伺服器端驗證、限制次數 | 整頁 AES-256-GCM 加密、瀏覽器端解密；無法限制嘗試次數，需用長密碼 |
| 帳號與權限 | 邀請制、三種角色 | 無 |
| 離線 | PWA | 單一 HTML 檔 |
| 用量上限 | 系統內建 | 無 |

## 已驗證與未驗證

- 已驗證：腳本以廣島示範資料跑過完整流程（建立、骨架提案、每日提案、驗證、兩種網頁、密碼加解密、減少晚數後項目進入未排入、還原）；兩份 manifest 通過 `claude plugin validate`。
- 未驗證：尚未在 Claude Code 內實際安裝後讓 agents 跑一趟真實規劃；agents 的提示詞需以葡萄牙行程實測後調整。
- 示範資料的年份、每日內容為假設，不是實際的廣島行程。
