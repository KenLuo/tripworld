# TripWorld

旅程規劃與記錄的 Web App：以行程表為核心，AI 以「變更提案」協助，規劃、旅途中查看、事後記錄都在同一份資料上完成。

目前狀態：里程碑一進行中，任務 T2（程式庫與部署骨架）完成。

## 技術

| 層面 | 採用 |
|---|---|
| 框架 | Next.js（App Router）、React、TypeScript |
| 樣式 | Tailwind CSS |
| 資料庫 | PostgreSQL（Neon），以 `pg` 連線池存取 |
| 部署 | Vercel，運算區域新加坡（`vercel.json`） |

## 開發

```bash
npm install
npm run dev      # http://localhost:3000
npm run check    # 程式碼檢查、型別檢查、測試
npm run build
npm run test:e2e # 端對端測試（需先 build，需要 TEST_DATABASE_URL）
```

變更走分支與合併請求；每次推送由 GitHub Actions 執行上述檢查，Vercel 產生預覽網址，Neon 為該分支建立獨立的資料庫分支。

## 環境變數

放在 `.env.local`（不進版本控管）與 Vercel 專案的環境變數設定，不要寫進程式庫。

| 變數 | 用途 |
|---|---|
| `DATABASE_URL` | 有連線池的連線字串，應用程式查詢使用 |
| `DATABASE_URL_UNPOOLED` | 直連的連線字串，僅供資料庫遷移使用 |
| `BETTER_AUTH_SECRET` | 登入用的隨機字串，正式與開發環境各一組 |
| `BETTER_AUTH_URL` | 網站網址，本機為 `http://localhost:3000` |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | Google 登入的 OAuth 用戶端 |
| `ADMIN_EMAILS` | 管理者信箱，逗號分隔；不必在邀請名單內，建立帳號時成為管理者 |
| `GOOGLE_MAPS_API_KEY` | 地點驗證（T7 起使用） |

登入用的變數缺任何一個時，網站視為未登入，登入端點回 503「這個環境尚未設定登入」，不會整頁出錯（目前預覽環境即是如此）。

Neon 專案已以 `neon.ts` 連結。登入 Neon CLI 後可用 `neon env pull` 取得上述變數。

## 資料庫

- 資料表定義在 `src/db/schema.ts`，輸入驗證規則在 `src/db/validation.ts`，兩者出自同一份定義。
- 改動結構：修改 `schema.ts` 後執行 `npm run db:generate` 產生遷移檔，連同程式一起提交。
- 種子資料：`npm run db:seed` 載入廣島與曼谷兩趟舊行程（寫入 `DATABASE_URL`，可重複執行），說明見 `docs/seed-data.md`。
- 套用遷移：`npm run db:migrate`（使用 `DATABASE_URL_UNPOOLED`）。Vercel 每次建置前會自動執行，預覽部署套用在該分支自己的資料庫分支上。
- 遷移測試需要 `TEST_DATABASE_URL` 指向一個可建立資料庫的 PostgreSQL；未設定時該組測試略過，CI 會提供。

## 檢查

- `GET /api/health/db`：資料庫連得上回 200 與伺服器時間，連不上或未設定回 503。不回傳任何連線資訊。

## 文件

`docs/` 是文件的唯一正本。

| 文件 | 內容 |
|---|---|
| `docs/product-spec.md` | 產品規格：定位、範圍、設計決策、技術架構、里程碑 |
| `docs/data-model.md` | 資料結構與規則 |
| `docs/milestone-1.md` | 里程碑一的任務拆解與驗收條件 |
| `docs/vendors.md` | 供應商決策紀錄、價格、地圖服務條款的影響 |
| `docs/setup-guide.md` | 各服務的帳號申請與設定 |
| `docs/claude-code-edition.md` | 另一套不架站的做法，對照用 |

## 給開發 Agent

開工前先讀 `AGENTS.md` 的工作守則。這個版本的 Next.js 啟用了 Cache Components，與舊版慣例不同，寫程式前先查 `node_modules/next/dist/docs/`。
