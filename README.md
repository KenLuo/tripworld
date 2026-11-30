# TripWorld

旅程規劃與記錄的 Web App：以行程表為核心，AI 以「變更提案」協助，規劃、旅途中查看、事後記錄都在同一份資料上完成。

目前狀態：部署骨架（里程碑一任務 T2 前半）。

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
npm run build
npm run lint
```

## 環境變數

放在 `.env.local`（不進版本控管）與 Vercel 專案的環境變數設定，不要寫進程式庫。

| 變數 | 用途 |
|---|---|
| `DATABASE_URL` | 有連線池的連線字串，應用程式查詢使用 |
| `DATABASE_URL_UNPOOLED` | 直連的連線字串，僅供資料庫遷移使用 |

Neon 專案已以 `neon.ts` 連結。登入 Neon CLI 後可用 `neon env pull` 取得上述變數。

## 檢查

- `GET /api/health/db`：資料庫連得上回 200 與伺服器時間，連不上或未設定回 503。不回傳任何連線資訊。

## 給開發 Agent

開工前先讀 `AGENTS.md`。這個版本的 Next.js 啟用了 Cache Components，與舊版慣例不同，寫程式前先查 `node_modules/next/dist/docs/`。
