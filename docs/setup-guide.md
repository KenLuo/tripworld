# TripWorld 帳號申請與設定指南

- 更新日期：2026-11-30
- 對象：擁有者本人操作。各服務的帳號與付款方式由本人持有
- 說明：各家後台的選單位置與用詞會改版，以下寫的是「要完成什麼、要取得什麼」，實際按鈕名稱以畫面為準

## 目前狀態

| 順序 | 服務 | 用途 | 狀態 |
|---|---|---|---|
| 1 | GitHub | 程式庫 | 完成 |
| 2 | Vercel | 應用託管 | 完成 |
| 3 | Neon | 資料庫 | 完成，已與 Vercel 連結 |
| 4 | Google Cloud | Google 登入、地點驗證 | 完成（2026-11-30）；變數套用在正式與開發環境 |
| 5 | Claude API | AI 模型與搜尋 | 完成（2026-12-01）；`ANTHROPIC_API_KEY` 已加入正式環境 |
| 6 | Cloudflare | 照片與插畫儲存 | 已申請，R2 變數已設定到 Vercel（2026-12-09） |
| 6b | OpenAI、Google Gemini | 示意插畫（T23） | 金鑰已設定到 Vercel（2026-12-09）；試產後選定一家 |
| 7 | Open-Meteo | 天氣 | 免註冊 |

## 金鑰處理原則

1. 金鑰只放兩個地方：本機的 `.env.local` 檔（不進版本控管），以及 Vercel 專案的環境變數設定。
2. 不要把金鑰貼進與 AI 的對話、文件、截圖或程式庫。
3. 每把金鑰都設定用途限制與支出上限，見各節。
4. 懷疑外洩時立刻到該服務後台作廢重發。

## 1. GitHub

- 網址：https://github.com
- 私有程式庫 `tripworld`，帳號開啟兩步驟驗證。
- 若要讓 AI 開發工具直接提交，需在其 GitHub 連接設定中把這個程式庫納入允許清單；新建的私有程式庫不會自動加入。

### 1.1 畫面回饋（docs/feedback-pipeline.md）

- 建立一把 fine-grained personal access token：Repository access 只選 `tripworld`，Permissions 只開 Issues「Read and write」，設定到期日。
- 放進 Vercel 環境變數，只放正式環境（預覽環境沒有登入，用不到）。

| 環境變數 | 內容 |
|---|---|
| `GITHUB_FEEDBACK_TOKEN` | 上述權杖 |
| `GITHUB_FEEDBACK_REPO` | 選填，`owner/repo`；沒有設定時用 Vercel 提供的 repo 資訊 |

- 只有正式環境送出的回饋會加上 `ai:ready` 標籤、交給 AI 開發；本機開發時送出的只建立 issue。

### 1.2 AI 自動開發（docs/feedback-pipeline.md）

- 在自己的電腦執行 `claude setup-token`，把結果存成 GitHub repo secret `CLAUDE_CODE_OAUTH_TOKEN`（Settings → Secrets and variables → Actions）。
- Claude GitHub App 已安裝在本 repo（AI 推送與開 PR 用它的身分）。
- Settings → General 開啟「Allow auto-merge」。
- `main` 的規則集：必須通過 `check`（含 AI 修改範圍檢查）、必須有 1 個核准。
- 標籤：`feedback`、`type:bug`、`type:improvement`、`type:feature`、`env:production`、`env:development`、`env:preview`、`ai:ready`、`ai:queued`、`ai:working`、`ai:needs-owner`、`ai:failed`、`ai:pr`。

## 2. Vercel

- 網址：https://vercel.com
- 以 GitHub 帳號註冊，選 Hobby 方案，匯入 `tripworld` 程式庫。推送到分支會自動建立預覽部署，但 `main` 與 `claude/**` 已在 `vercel.json` 關閉自動部署，正式環境改為定時部署（見下方）。
- **區域**：註冊與匯入流程都不會詢問區域，新專案的運算預設在美國東岸。本專案已在 `vercel.json` 指定新加坡，不需在後台設定。
- **框架**：若在程式庫還空著時匯入，框架設定會落在 Other，部署後整站 404。本專案已在 `vercel.json` 指定 Next.js，不依賴後台選項。
- 注意：Hobby 方案限個人非商業用途。轉為公司展示作品時要升級 Pro。
- **合併後清除預覽部署**：`.github/workflows/cleanup-preview.yml` 在合併請求合併後，以 Vercel API 刪除該分支的預覽部署（正式部署不動；也可在 GitHub Actions 手動執行並指定分支）。2026-12-10 起不用 Vercel CLI：權杖範圍只限團隊時，CLI 查不到個人帳號而失敗，API 則正常。需在 GitHub 程式庫的 Settings → Secrets and variables → Actions 新增三個 Secrets：
  - `VERCEL_TOKEN`：Vercel 後台 Account Settings → Tokens 建立，範圍選本專案所在的帳號或團隊，建議設到期日。
  - `VERCEL_ORG_ID`、`VERCEL_PROJECT_ID`：本機執行 `vercel link` 後，在 `.vercel/project.json` 的 `orgId`、`projectId`；或在 Vercel 專案的 Settings → General 查到 Project ID，帳號的 Settings 查到 Team／User ID。
  - 未設定時這個工作會失敗並標示缺少哪一個，不影響 CI 與部署。
  - 2026-12-09 查到這個工作每次都回報 `Project not found`：三個值至少有一個不對，或權杖範圍不含本專案所在的帳號或團隊。2026-12-10 仍失敗，訊息改為 `Could not retrieve Project Settings`，自 12-02 起沒有成功過。
- **刪除已合併的分支**：`.github/workflows/delete-merged-branches.yml`，不需要 Secrets。Neon 整合在 Git 分支刪除後才清除對應的預覽資料庫分支（依 Neon 後台「自動刪除過時分支」設定），AI 自動合併的 `ai/*` 分支不會被 GitHub 自動刪除，所以由這個工作每小時清除；也可在 GitHub Actions 手動執行。
- **正式環境定時部署**（2026-12-10 起）：`.github/workflows/deploy-production.yml` 每天台灣時間 12:00、18:00、23:00 呼叫 Deploy Hook；`main` 自上次部署後沒有新 commit 就略過。設定方式：
  1. Vercel 專案 Settings → Git → Deploy Hooks，名稱填 `scheduled-production`，分支填 `main`，建立後複製網址。
  2. GitHub 程式庫 Settings → Secrets and variables → Actions 新增 `VERCEL_DEPLOY_HOOK_URL`，值為上述網址。網址等同部署權限，不要貼到對話、issue 或文件。
  3. 到 GitHub Actions 手動執行「定時部署正式環境」一次，確認 Vercel 出現一筆 Production 部署（見下方「待驗證」）。
  - 「上次部署」以 GitHub 的部署紀錄（環境 `production-deploy-hook`）判斷，記的是「已呼叫 Hook」，不是建置成功。Vercel 建置失敗、或只改了 Vercel 環境變數時，手動執行並勾選「強制部署」。
  - **待驗證**：`git.deploymentEnabled` 關閉 `main` 後，Deploy Hook 是否仍會觸發部署。Vercel 文件只寫明舊設定 `github.enabled: false` 會讓 Deploy Hook 失效，沒有說明新設定的行為。若手動執行後 Vercel 沒有出現部署，改法是把 `vercel.json` 的 `"main": false` 拿掉，改在 Vercel 後台以 Ignored Build Step 判斷（但社群回報該設定也會套用到 Hook 部署，需另行驗證），或改用 Vercel CLI 部署。
  - GitHub 會在程式庫 60 天沒有活動時停用排程工作，屆時到 Actions 頁面重新啟用。
  - 建議在 Vercel 專案設定部署保留期限，讓舊的預覽部署自動到期刪除；函式儲存空間依保留的部署累計。

## 3. Neon

- 網址：https://neon.com
- 專案 `tripworld`，區域新加坡，預設分支名稱為 `production`。
- **與 Vercel 連結**：從 Neon 後台的整合頁面連結既有專案到 Vercel 專案（由 Neon 管理的整合），正式環境對應 `production` 分支，並開啟自動刪除過時分支。不要改用 Vercel 市集那一種整合，兩者不能並存。
- 連結後由整合自動寫入 Vercel，不需手動複製：

| 環境變數 | 內容 |
|---|---|
| `DATABASE_URL` | 有連線池的連線字串，應用程式查詢使用 |
| `DATABASE_URL_UNPOOLED` | 直連的連線字串，僅供資料庫遷移使用 |

- 每個程式分支的預覽部署會自動得到獨立的資料庫分支，命名為 `preview/<git 分支名稱>`，不會動到正式資料。
- 本機開發：登入 Neon CLI 後以 `neon env pull` 取得上述變數，寫入 `.env.local`。
- 驗證：開啟部署網址加上 `/api/health/db`，回傳 `"ok":true` 即為連通。
- 注意：免費方案儲存上限 1 GB，滿了會寫入失敗而不是收費；分支數量也有上限。

## 4. Google Cloud

- 網址：https://console.cloud.google.com
- 這一項同時提供 Google 登入與地點驗證，步驟較多。

### 4.1 建立專案與帳單

- 建立一個專案，名稱 `tripworld`。
- 綁定帳單帳戶（需要信用卡）。
- **立刻設定預算警示**：每月預算建議先設 $10，在 50%、90%、100% 發通知。預算警示只會通知，不會自動停止服務，真正的上限靠下面的配額設定。

### 4.2 地點驗證

- 啟用「Places API (New)」。只啟用這一項，不要啟用舊版 Places API 或其他地圖服務。
- 建立一把 API 金鑰，並設定兩種限制：
  - 這把金鑰只在伺服器端使用，不放進前端程式。
  - API 限制：只允許 Places API (New)。
- 到配額設定頁，把 Places API (New) 的每日請求上限調低，建議先設每日 500 次。

| 環境變數 | 內容 |
|---|---|
| `GOOGLE_MAPS_API_KEY` | 上述 API 金鑰 |
| `CRON_SECRET` | 每日清除逾期座標的排程用，隨機字串（32 字元以上），只放正式環境 |

- `CRON_SECRET` 由 Vercel 的排程自動帶入請求，不需要另外設定排程；沒有設定時，排程端點一律拒絕，座標就不會被清除（違反 30 天限制），所以必須設定。

### 4.3 Google 登入

- 設定 OAuth 同意畫面：使用者類型選外部，發布狀態維持測試中，並把自己與同行者的 Google 信箱加入測試使用者。這剛好形成第一層邀請名單。
- 建立 OAuth 用戶端，類型選網頁應用程式，授權的重新導向網址填入：
  - 本機開發：`http://localhost:3000/api/auth/callback/google`
  - 正式網址：`https://<正式網域>/api/auth/callback/google`
- 預覽部署的網址每次不同，無法逐一登記為重新導向網址；預覽網址的登入改經正式網站代轉，見下方「預覽網址登入」。

| 環境變數 | 內容 |
|---|---|
| `GOOGLE_CLIENT_ID` | OAuth 用戶端編號 |
| `GOOGLE_CLIENT_SECRET` | OAuth 用戶端密鑰 |
| `BETTER_AUTH_SECRET` | 32 位元組以上的隨機字串，正式與開發環境各一組 |
| `BETTER_AUTH_URL` | 網站網址，本機為 `http://localhost:3000` |
| `ADMIN_EMAILS` | 管理者的 Google 信箱，多個以逗號分隔。不是金鑰，但同樣只放環境變數 |
| `OAUTH_PROXY_SECRET` | 預覽網址登入代轉用的隨機字串（32 字元以上），正式與預覽環境填**同一組** |

- 重新導向網址的路徑已在 T4 實測確認為 `/api/auth/callback/google`（Better Auth 1.7）。
- 第一次登入：用 `ADMIN_EMAILS` 裡的信箱登入，即成為管理者；首頁出現「邀請名單」連結，在那裡加入家人的信箱。

#### 預覽網址登入

預覽網址按 Google 登入時，Google 先回到正式網站，正式網站再把加密過的登入資料轉回預覽網址，由預覽環境在自己的資料庫分支建立工作階段（Better Auth 的 `oAuthProxy`，`src/auth/auth.ts`）。邀請名單的檢查照常在預覽環境進行。Google 後台不需要改。

在 Vercel 的 Settings → Environment Variables 設定：

| 環境變數 | Production | Preview |
|---|---|---|
| `OAUTH_PROXY_SECRET` | 新增，隨機字串 | 新增，與 Production **相同** |
| `BETTER_AUTH_URL` | 正式網址 | 也填**正式網址**（預覽的網站網址由程式依 `VERCEL_BRANCH_URL` 自動決定） |
| `BETTER_AUTH_SECRET` | 原本那組 | 建議改成**另一組**：預覽環境執行 AI 寫的程式，不要與正式環境共用 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`ADMIN_EMAILS` | 原本 | 與正式相同 |

- 需要 Vercel 的「Automatically expose System Environment Variables」維持開啟（預設開啟），程式才讀得到 `VERCEL_ENV`、`VERCEL_BRANCH_URL`、`VERCEL_URL`。
- 改完環境變數要重新部署才生效：正式環境 Redeploy 一次；預覽環境在下一次推送時生效（或對該預覽部署 Redeploy）。
- 預覽部署建議開啟 Vercel 的 Deployment Protection（Settings → Deployment Protection → Vercel Authentication），只有登入 Vercel 的人打得開預覽網址。
- 沒有設定 `OAUTH_PROXY_SECRET` 時與原本相同：預覽網址按登入會出現「Invalid origin」。

**預覽網址登入後回到登入頁，顯示「登入流程沒有完成」（錯誤代碼 `state_mismatch`）**：正式網站解不開預覽網址送來的登入資料。依序檢查：

0. 正式網址與預覽網址各開 `/api/health/auth`：`oauthProxy` 都要是 `true`，`proxySecretFingerprint`（密碼指紋，不是密碼本身）兩邊要相同，預覽的 `problem` 要是 `null`。預覽環境缺設定時，在預覽網址按登入會直接顯示缺了什麼。
1. Production 環境確實有 `OAUTH_PROXY_SECRET`，且加入後正式環境已重新部署。檢查方式：瀏覽器開 `https://<正式網址>/api/auth/callback/google/oauth-proxy?callbackURL=/`，轉到登入頁且錯誤代碼為 `missing_profile` 表示代轉已啟用；出現 404 表示正式環境沒有啟用。
2. Production 與 Preview 的 `OAUTH_PROXY_SECRET` 完全相同（前後空白程式會去掉，其餘須一字不差），改了任一邊都要重新部署該環境。

（修正前這個情況會轉到正式網站首頁，已在正式網站登入的人接著被轉到行程列表，看起來像登入到正式網站。）

## 5. Claude API

- 網址：https://platform.claude.com （文件在 https://docs.claude.com ）
- 註冊並建立組織，購買預付額度，建議先儲值 $20。
- 關閉自動儲值，或設定每月支出上限，建議先設 $30。
- 建立兩把金鑰：一把給開發，一把給正式環境，方便分開追蹤用量與個別作廢。

| 環境變數 | 內容 |
|---|---|
| `ANTHROPIC_API_KEY` | API 金鑰，正式與開發環境分開 |

- 注意：這是按用量計費的 API 帳戶，與聊天介面的訂閱方案是兩回事，費用分開計算。

## 6. Cloudflare R2

- 網址：https://dash.cloudflare.com
- 註冊後啟用 R2（需要填付款方式，10 GB 內不收費）。
- 建立兩個儲存桶：`tripworld-prod`、`tripworld-dev`，都維持不公開。
- 建立 R2 的 API 權杖，權限限定為這兩個儲存桶的讀寫。

| 環境變數 | 內容 |
|---|---|
| `R2_ACCOUNT_ID` | 帳戶編號 |
| `R2_ACCESS_KEY_ID` | 權杖的存取金鑰編號 |
| `R2_SECRET_ACCESS_KEY` | 權杖的密鑰 |
| `R2_BUCKET` | 儲存桶名稱，正式與開發環境分開 |

- 儲存桶不公開，照片與示意插畫一律透過程式產生的限時網址存取。程式以路徑式網址存取（`https://<帳戶編號>.r2.cloudflarestorage.com/<儲存桶>/…`），不需要設定 CORS。

## 6b. 圖像生成服務（示意插畫）

| 環境變數 | 內容 |
|---|---|
| `OPENAI_API_KEY` | OpenAI 的 API 金鑰 |
| `GEMINI_API_KEY` | Google AI Studio（Gemini API）的 API 金鑰 |
| `ILLUSTRATION_PROVIDER` | 採用哪一家：`openai` 或 `gemini`。未設定時用第一個有金鑰的（OpenAI 優先） |
| `OPENAI_IMAGE_MODEL`、`GEMINI_IMAGE_MODEL` | 選用；服務改版時覆寫模型名稱（預設 `gpt-image-2`、`gemini-3.1-flash-image`） |

- 試產：以管理者帳號開 `/admin/illustrations`，選一趟行程，兩家各畫幾個景點並排比較，再設定 `ILLUSTRATION_PROVIDER` 並重新部署。
- 兩家都建議在主控台設每月用量上限。

## 7. Open-Meteo

- 網址：https://open-meteo.com
- 免註冊、免金鑰，自用階段直接呼叫即可。
- 兩項義務：閱覽頁的天氣區塊標示資料來源；轉為公司展示作品前改訂商業方案。

## 8. 之後才需要的

| 服務 | 時點 | 說明 |
|---|---|---|
| 自訂網域 | 展示階段 | 自用階段使用 Vercel 提供的網址即可 |
| Vercel Pro、Open-Meteo 商業方案 | 展示階段 | 轉為公司對外展示時升級 |

## 完成檢查表

- [x] GitHub 私有程式庫已建立
- [x] Vercel 專案已連結程式庫並可部署
- [x] Neon 已與 Vercel 連結，`/api/health/db` 回傳正常
- [x] Google Cloud 已設預算警示與 Places 每日配額
- [x] Places 金鑰已限制為只能呼叫 Places API (New)
- [x] OAuth 同意畫面維持測試中，測試使用者已加入
- [x] `ADMIN_EMAILS` 已加入 Vercel（正式與開發環境）
- [ ] `CRON_SECRET` 已加入 Vercel（正式環境）
- [ ] `GITHUB_FEEDBACK_TOKEN` 已加入 Vercel（正式環境），權杖只開 `tripworld` 的 Issues 讀寫
- [ ] `OAUTH_PROXY_SECRET` 已加入 Vercel 正式與預覽環境（同一組），預覽環境的 `BETTER_AUTH_SECRET` 已改為另一組
- [ ] `CLAUDE_CODE_OAUTH_TOKEN` 已加入 GitHub Actions Secrets，已開啟 auto-merge
- [x] R2 四個變數已加入 Vercel
- [x] `OPENAI_API_KEY`、`GEMINI_API_KEY` 已加入 Vercel
- [ ] 示意插畫試產後設定 `ILLUSTRATION_PROVIDER`
- [ ] `VERCEL_TOKEN`、`VERCEL_ORG_ID`、`VERCEL_PROJECT_ID` 已加入 GitHub Actions Secrets（合併後清除預覽部署）
- [ ] Vercel Deploy Hook（`main`）已建立，`VERCEL_DEPLOY_HOOK_URL` 已加入 GitHub Actions Secrets，手動執行一次確認有部署
- [ ] Claude API 已設每月支出上限，開發與正式金鑰分開
- [ ] R2 儲存桶皆為不公開，權杖權限限定兩個桶
- [ ] 所有金鑰只存在 `.env.local` 與 Vercel 環境變數，未出現在程式庫或對話中
