# TripWorld 資料結構 v0.3.15

- 日期：2026-12-09
- 依據：`product-spec.md`、`vendors.md`，以及曼谷、廣島兩趟舊行程的實際欄位
- 狀態：資料表以 `src/db/schema.ts` 與遷移檔為準；本文件說明設計意圖與規則，兩者有出入時應修正其中之一並在版本紀錄註明
- 表示法：TypeScript 型別。`?` 代表可省略
- 實作環境：PostgreSQL（Neon）、Better Auth、S3 相容儲存（Cloudflare R2）

## 版本紀錄

| 版本 | 變更 |
|---|---|
| v0.3.16 | 2026-12-12（#122）：造訪紀錄不另外存，由 `ItemRecord` 推算（見第 7 節）；`AiCall.feature` 新增 `record_assist`（補記的 AI 整理）；補記的計畫外項目可帶 `placeId` 與 `description`。不需遷移 |
| v0.3.15 | 2026-12-09：`Quota.scope` 新增 `trip_daily_weather`（每趟每天天氣查詢次數，原本寫死 20）；各項預設值集中在 `src/usage/quotas.ts`；`trip_search` 開始檢查（以 `ai_call.webSearches` 累計）；遷移檔 `0015_quota_weather` |
| v0.3.14 | 2026-12-09：分享的隱藏欄位加上 `recordNotes`（旅途短文與打卡）與 `photos`（旅途照片），訪客預設看不到；`TripPlace.coverPhotoId` 只能是在該地點拍的照片，照片刪除時清空；不需遷移 |
| v0.3.13 | 2026-12-09：照片的規則（一律屬於一筆記錄、只有照片的記錄、容量上限 `trip_storage` 以 MB 計、預設 2048）；不需遷移 |
| v0.3.12 | 2026-12-09：旅途記錄改存新的 `ItemRecord`（一人一筆、不在還原快照內），`Item.actual` 停用；`Photo` 新增 `recordId`；權限新增 `trip.record`；有記錄的項目不能刪除（含還原造成的刪除）。擁有者 2026-12-09 同意；遷移檔 `0014_item_record` |
| v0.3.11 | 2026-12-09：新增 `WeatherUsage`（每趟行程每天呼叫天氣服務的次數，上限 20）；遷移檔 `0013_weather_usage` |
| v0.3.10 | 2026-12-09：`ShareLink` 新增 `label`（擁有者自己看的名稱）；說明密碼雜湊、暫停與訪客憑證；遷移檔 `0012_share_link_label` |
| v0.3.9 | 2026-12-08：`DailyBatchSegment` 新增 `dayFrom`、`dayCount`，超過 7 天的城市段拆成幾列分批排；主鍵由批次加城市段改為批次加 `position`；遷移檔 `0011_daily_batch_parts` |
| v0.3.8 | 2026-12-08：`AiCall.feature` 新增 `intake`（未排入貼地圖連結由 AI 填寫）；`PlaceLookup.query` 在連結帶座標時加上位置；文件的 feature 清單補上先前新增的 `interview`、`import`。不需遷移（文字欄位） |
| v0.3.7 | 2026-12-08：`TripPlace` 新增 `website`（官方網站）；`upsert_trip_place` 的景點卡可含 `website`；遷移檔 `0010_trip_place_website` |
| v0.3.6 | 2026-12-08：`Booking` 新增 `ticket`、`transport` 兩種，新增顯示名稱與當地日期時間（`title`、`startDate`、`startTime`、`endDate`、`endTime`、`fromName`、`toName`）與 `reviewed`（確認信解析出來、尚未核對為 false）；`TripDraft.content` 可為空（準備中），新增 `arrangements`（已確定的安排）與 `interview`（規劃前的提問）；`AiCall.feature` 新增 `interview`、`import`；遷移檔 `0009_arrangements_interview` |
| v0.3.5 | 2026-12-02：新增 `DailyBatch` 與 `DailyBatchSegment`（一鍵排整趟每日行程的批次與各段進度）；遷移檔 `0008_daily_batch` |
| v0.3.4 | 2026-12-01：新增 `LodgingAdvice`（AI 住宿建議）；`AiCall` 新增 `webSearches`（網路搜尋次數）；遷移檔 `0007_lodging_search` |
| v0.3.3 | 2026-12-01：`Trip` 新增出發地機場與往返所需天數（`originAirport`、`arriveOffsetDays`、`homeOffsetDays`、去回程備註）；`Place` 新增 `englishName`；新增 `AiCall`（每次 AI 呼叫的 token 與預估費用）；遷移檔 `0006_ai_usage_travel` |
| v0.3.2 | 2026-12-01：新增 `TripDraft` 與 `TripDraftVersion`（建立行程前的 AI 草案，遷移檔 `0005_trip_draft`）；卡片的 AI 諮詢提案使用 `item`、`segment` 範圍 |
| v0.3.1 | 2026-11-30：`DayVariant` 與 `TipSection` 新增 `localTitle`（當地語言標題），保留舊行程的日文副標（遷移檔 `0001_local_title`） |
| v0.3 | 依地圖服務條款調整 `Place`：座標改為 30 天期限的快取、名稱不取自地圖服務、連結由識別碼組成；登入相關資料表改由 Better Auth 管理 |
| v0.2 | 新增 `TripSegment`（城市段）、`TripPlace`（景點介紹卡）、`PlaceIllustration`（示意插畫）、`TipSection`；`TripDay` 改以城市段內序號定位；`Item` 新增提醒類型、住宿動作、擇一選項、未排入狀態；時段新增全天；提案操作新增城市段與景點卡 |
| v0.1 | 初版 |

## 1. 總覽

```
User ─┬─ WishItem ──────────────────────────────→ Place ─ PlaceIllustration
      └─ TripMember ─→ Trip ─┬─ TripSegment ─ TripDay ─ DayVariant ─ Item ─→ Place
                             ├─ TripPlace（景點介紹卡）────────────────────→ Place
                             ├─ Booking（航班、住宿）──────────────────────→ Place
                             ├─ TransitLine（交通路線圖例）
                             ├─ TipSection（行程資訊）
                             ├─ ShareLink
                             ├─ Photo
                             ├─ Proposal（AI 變更提案）
                             └─ ChangeLog
```

設計要點：

- **Place 是共用資料**：跨行程共用；只保存可長期持有的內容。
- **TripPlace 是這趟旅行對某地點的介紹**：簡介、撇步、門票屬於行程，不放進共用的 `Place`。
- **TripSegment 是城市段**：有換住宿才算一段；每日歸屬於某一段，以段內序號定位。
- **Item 屬於 DayVariant**：一天可有多個版本（主行程與備案）。
- **Booking 屬於行程**：住宿掛在城市段上，航班獨立。
- **計畫與實際並存**：`Item` 內同時有計畫欄位與 `actual`。

## 2. 帳號與權限

```ts
type User = {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;          // 可管理邀請名單與額度
  createdAt: Date;
};

type Invite = {
  email: string;             // 只有名單內的信箱可登入
  invitedBy: string;         // User.id
  createdAt: Date;
};

// 一次性邀請連結：不必先知道對方信箱。對方憑連結以 Google 登入後，信箱加入邀請名單，
// 有指定行程時同時成為同行編輯者。
type InviteLink = {
  id: string;
  tokenHash: string;         // 連結代碼的 SHA-256，代碼本身不保存
  label?: string;            // 給誰（管理者的備註）
  tripId?: string;           // 登入後加入的行程（角色固定為同行編輯者）
  createdBy: string;         // User.id，須為管理者，指定行程時須為該行程擁有者
  expiresAt: Date;           // 產生後 7 天
  usedAt?: Date;             // 只能使用一次
  usedBy?: string;
  usedEmail?: string;
  createdAt: Date;
};

type TripMember = {
  tripId: string;
  userId: string;
  role: "owner" | "editor";  // 訪客不建帳號，走 ShareLink
};
```

說明：

- 使用者、登入方式、工作階段等資料表（`user`、`account`、`session`、`verification`）依 Better Auth 1.7 的結構建立，由它管理；上方 `User` 只列出本系統會用到與額外加上的欄位。
- 邀請名單在登入流程中檢查兩次：建立帳號前（名單外拒絕建立）與每次登入前（被移出名單者無法再登入）。
- 一次性邀請連結：開始登入時瀏覽器送出代碼，伺服器確認可用後放進 OAuth 狀態中伺服器專用的區塊（Better Auth 的 `serverContext`，瀏覽器改不了），名單外的信箱因此能建立帳號；建立工作階段前標示連結已使用（同一時間只有一人用得到）、信箱加入邀請名單、有指定行程時經行程核心邏輯加為同行編輯者。預覽網址經正式網站代轉時，帳號在預覽環境建立，同樣適用。
- `isAdmin` 只在建立帳號時依環境變數 `ADMIN_EMAILS` 設定，使用者無法自行修改；管理者信箱不必在邀請名單內。管理者身分不會讓人看到別人的行程。

## 3. 地點與示意插畫

```ts
type PlaceKind =
  | "city" | "area" | "sight" | "restaurant" | "cafe" | "shop" | "market"
  | "hotel" | "station" | "airport" | "activity" | "other";

type Place = {
  id: string;
  kind: PlaceKind;
  name: string;              // 顯示名稱，由 AI 或使用者撰寫
  localName?: string;        // 當地語言名稱，由 AI 或使用者撰寫：厳島神社
  addressNote?: string;      // 地址或位置說明，由 AI 或使用者撰寫
  countryCode?: string;
  cityPlaceId?: string;      // 所屬城市，指向 kind 為 city 的 Place
  verification: "verified" | "unverified";
  provider?: "google";
  providerPlaceId?: string;  // 地圖服務的地點識別碼，可長期保存
  verifiedAt?: Date;         // 最近一次確認識別碼有效的時間
  geo?: PlaceGeoCache;       // 有期限的座標快取
};

type PlaceGeoCache = {
  lat: number;
  lng: number;
  fetchedAt: Date;           // 逾 30 天必須刪除，需要時重新查詢
};

type PlaceIllustration = {   // 每個地點生成一次，跨行程共用
  id: string;
  placeId: string;
  storageKey: string;
  thumbKey: string;
  styleVersion: string;      // 插畫風格版本（B 線稿淡彩），改版時可批次重產
  generatedAt: Date;
};
```

```ts
type PlaceLookup = {         // 查詢快取：同一段查詢文字只呼叫地圖服務一次
  provider: "google";
  query: string;             // 正規化後的查詢文字；地圖連結帶座標時加上「 @緯度,經度」（取到小數第三位），同名連鎖店依位置分開快取
  providerPlaceId?: string;  // 查不到時為空，同樣快取
};
```

規則（來自地圖服務條款，詳見 `vendors.md` 第 3 節）：

- 地圖服務只用來確認地點存在並取得識別碼；其回傳的名稱、營業時間、評價、照片一律不寫入資料庫。
- `geo` 是快取：排程每日清除 `fetchedAt` 超過 30 天者。手機離線資料中的座標同樣在 30 天後失效。
- 地點頁連結不保存，顯示時由 `providerPlaceId` 組成，一律導向該地圖服務。
- 座標只能顯示在該地圖服務的地圖上，不可畫在其他圖資上。
- 未驗證的地點沒有 `providerPlaceId` 與 `geo`，連結改以名稱搜尋。
- 查詢方式：先以文字搜尋只取識別碼，再以識別碼查基本資料，避免使用計費較高的完整欄位搜尋。

## 4. 願望清單

```ts
type WishItem = {
  id: string;
  userId: string;
  placeId?: string;          // AI 整理後對應的地點
  rawInput: string;          // 使用者原始輸入：一句話或連結
  note?: string;
  tags: string[];
  status: "open" | "scheduled" | "done";  // 排入行程、實際去過後自動更新
  createdAt: Date;
};
```

## 5. 行程與城市段

```ts
type Trip = {
  id: string;
  title: string;             // 廣島散步
  subtitle?: string;         // 當地語言副標：ひろしま さんぽ
  theme?: string;            // 主題句：歷史 · 海景 · 小島 · 慢生活
  startDate: string;         // YYYY-MM-DD
  totalNights: number;
  timezone: string;          // 目的地時區，所有鐘點以此解讀
  status: "skeleton" | "planning" | "planned" | "ongoing" | "completed";
  createdAt: Date;
  updatedAt: Date;
};

type TripSegment = {
  id: string;
  tripId: string;
  order: number;             // 城市順序
  cityPlaceId: string;       // 指向 kind 為 city 或 area 的 Place
  nights: number;            // 起訖日期由 Trip.startDate 與前面各段晚數推算
  suggestedNightsMin?: number;
  suggestedNightsMax?: number;
  suggestionReason?: string; // AI 的建議理由
  arrival?: Arrival;         // 從上一個城市段如何抵達
  note?: string;
};

type TransitLine = {         // 交通路線圖例
  id: string;
  tripId: string;
  name: string;              // BTS Sukhumvit 線
  mode: TransitMode;
  color?: string;
};

type TransitMode =
  | "walk" | "metro" | "train" | "bus" | "tram" | "taxi" | "rideshare"
  | "car" | "ferry" | "ropeway" | "flight" | "other";

type TipSection = {          // 行程資訊：交通建議、潮汐專題、小提醒
  id: string;
  tripId: string;
  order: number;
  title: string;
  localTitle?: string;       // 當地語言標題：潮の満ち引き
  lead?: string;             // 引言
  items: { label?: string; text: string }[];
};
```

規則：

- 各段 `nights` 總和必須等於 `Trip.totalNights`。
- 城市段判斷標準是有沒有換住宿；當日來回的地方不建段，以 `TripPlace.area` 區分。

## 6. 每日與備案

```ts
type TripDay = {
  id: string;
  segmentId: string;
  dayIndex: number;          // 段內第幾天，從 0 起算；日期由此推算
  weather?: WeatherSnapshot;
};

type DayVariant = {
  id: string;
  dayId: string;
  isPrimary: boolean;        // 每天恰有一個主版本
  label: string;             // 主行程、備案：兔子島
  title?: string;            // 當日標題：尾道文青小旅行
  localTitle?: string;       // 當地語言標題：尾道さんぽ
  summary?: string;          // 當日說明
  condition?: string;        // 備案適用條件
  // 備案可以沒有任何 Item，只靠 summary 說明
};

type WeatherSnapshot = {
  highC: number;
  lowC: number;
  rainProbability: number;   // 0 到 100
  advice?: string;
  provider: string;          // 閱覽頁必須標示資料來源
  fetchedAt: Date;           // 閱覽頁必須顯示取得時間
};
```

規則：

- 移動日歸屬於抵達的城市段，為該段的第 0 天。
- 城市段晚數減少時，多出的 `TripDay` 被移除，其下所有 `Item` 的 `variantId` 清空，進入未排入狀態。

## 7. 行程項目

```ts
type ItemKind =
  | "flight" | "lodging" | "meal" | "sight" | "shopping"
  | "transit" | "activity" | "free" | "note";

type ItemTime =
  | { type: "clock"; start: string; end?: string }   // "17:30"
  | { type: "slot"; slot: TimeSlot };                // 不確定時一律用時段

type TimeSlot =
  | "morning" | "noon" | "afternoon" | "evening" | "night" | "all_day"
  | "breakfast" | "lunch" | "dinner";

type Item = {
  id: string;
  tripId: string;
  variantId?: string;        // 空值代表未排入
  order: number;
  kind: ItemKind;
  isKey: boolean;            // 當日重點
  time?: ItemTime;
  title: string;
  description?: string;
  placeId?: string;
  choicePlaceIds?: string[]; // 擇一選項：廣島城、縮景園
  bookingId?: string;
  lodgingAction?: "check_in" | "check_out";
  wishItemId?: string;
  arrival?: Arrival;
  source: "user" | "ai" | "parsed";
  actual?: Actual;           // 停用（v0.3.12）：旅途記錄改存 ItemRecord
  updatedAt: Date;
  updatedBy: string;         // User.id
};

type Arrival = {
  legs: ArrivalLeg[];        // 可多段轉乘
  durationMinutes?: number;
  note?: string;
};

type ArrivalLeg = {
  mode: TransitMode;
  lineId?: string;           // TransitLine.id
  fromStation?: string;
  toStation?: string;
};

// 停用（v0.3.12）。項目在還原快照內，記錄放在項目上會被還原蓋掉、多人會互相覆蓋。
type Actual = {
  status: "as_planned" | "changed" | "skipped" | "unplanned";
  chosenPlaceId?: string;
  checkedInAt?: Date;
  note?: string;
  photoIds: string[];
  recordedBy: string;
};

// 旅途記錄（v0.3.12，里程碑三 T25）：一筆是一個人在一個項目上的一次記錄。
type ItemRecord = {
  id: string;                // 可由手機端產生，離線重送時不重複
  tripId: string;
  itemId: string;
  status?: "as_planned" | "changed" | "skipped" | "unplanned";
  chosenPlaceId?: string;    // 擇一選項實際去了哪個，必須是項目的候選地點
  note?: string;             // 短文，最多 2000 字
  recordedBy: string;        // User.id
  recordedAt: Date;          // 使用者記錄的時刻（離線時是手機上的時間）
  createdAt: Date;
  updatedAt: Date;
};
```

說明：

- `note` 類型用於純提醒（建議事先查潮汐表），不對應地點，也不打卡。
- 畫面以時段分組；有鐘點的項目依鐘點歸入對應時段。
- `unplanned` 用於旅途中臨時加入的項目：補記時建立項目（一般的修改，可還原）並寫入狀態為 `unplanned` 的第一筆記錄，之後不能改狀態。
- 旅途記錄（`ItemRecord`）的規則：
  - 只新增；本人可修改自己的，本人或擁有者可刪除。權限 `trip.record`（擁有者與同行編輯者）。
  - 至少要有狀態、實際選擇或短文其中一項（T27 起照片也算）。
  - 項目的狀態以最後一筆有狀態的記錄為準（依 `recordedAt`）；只有短文的記錄不改變狀態。
  - 不在還原快照內、不寫修改紀錄；還原規劃不影響記錄。
  - 有記錄的項目不能刪除：直接刪除、提案的刪除、還原造成的刪除都會被擋下並說明原因。資料庫的外鍵也會擋（`item_id` 不串聯刪除）；刪除整趟行程時一併刪除。
  - 訪客預設看不到記錄；之後由分享設定決定（T29）。
- 造訪紀錄（#122，2026-12-12 擁有者定案）：不另外存資料表，一律由旅途記錄推算（`src/trip/visits.ts`）。
  - 一個項目「去了」：最後一筆有狀態的記錄是 `as_planned`、`changed` 或 `unplanned`；`skipped` 不算。只算景點、餐廳、購物、活動。
  - 地點：擇一項目以記錄的 `chosenPlaceId` 為準，否則用項目的 `placeId`。未驗證地點依「類型＋名稱」共用同一筆，所以以地點識別碼比對即可。
  - 次數以不同的行程計，同一趟去兩次仍是一次；某趟裡的第幾訪 = 1 ＋ 比這趟早出發的其他行程中去過的趟數。
  - 算誰的：使用者參加的行程中，任何成員記了「去了」就算這趟所有成員都去過；只看本人參加過的行程。
  - 用在：景點卡與手機閱覽頁的「二訪」「三訪」標記、旅途回顧（這趟去了的項目）、AI 排每日行程的背景（預設不重複排，再訪時說明寫「二訪：」）、沒有景點卡時可沿用以前行程寫過的卡（門票與時間不沿用）。分享頁的訪客一律沒有。
- 補記的 AI 整理（#122）：AI 只產出草稿（地點、補充說明、景點卡的一句話簡介、區域、官網）；使用者確認後，說明寫入項目（已有說明時接在後面）、地點只在項目沒有地點時設定，景點卡只補空白欄位、不覆蓋已寫好的內容。使用者的短文不由 AI 改寫。權限 `trip.useAi` 與 `trip.edit`。

## 8. 景點介紹卡

```ts
type TripPlace = {
  id: string;
  tripId: string;
  placeId: string;
  area?: string;             // 區域標籤：宮島、廣島市區、尾道
  isMustSee: boolean;
  isOptional: boolean;       // 屬於備案或擇一
  blurb?: string;            // 一句話簡介
  sections: { label: string; body: string }[];
  tips: string[];
  ticketInfo?: string;       // 成人 ¥300
  hoursInfo?: string;        // 6:30 起開放
  infoFetchedAt?: Date;      // 門票與時間的取得日期，閱覽頁顯示
  website?: string;          // 官方網站（http 或 https）；AI 搜尋或使用者填寫，不取自地圖服務
  coverPhotoId?: string;     // 使用者實拍；有值時取代示意插畫。只能是在這個地點拍的照片（項目的地點或記錄中實際去的地點），照片刪除時清空
  source: "user" | "ai";
};
```

- 門票與開放時間由 AI 依網路搜尋撰寫，不取自地圖服務。官方網站同樣由 AI 搜尋或使用者填寫（第十一個遷移 `0010_trip_place_website`）。
- 封面顯示順序：`coverPhotoId` 實拍、`PlaceIllustration` 示意插畫（標示示意圖）、分類圖示。訪客要分享設定開放 `photos` 才看得到實拍封面。
- 只設了封面、沒有其他內容的 `TripPlace` 不算景點卡（畫面不顯示空卡）。
- 使用者手動修改門票或時間時，取得日期記為修改當天；AI 寫的卡以產生提案的時間為取得日期。

### 住宿建議（AI，參考資料）

```ts
type LodgingAdvice = {
  id: string; tripId: string; segmentId: string;  // 城市段刪除時一併刪除
  content: {
    summary: string;
    areas: { name: string; why: string; caveat: string }[];
    hotels: { placeId: string; name: string; area: string; why: string;
              priceBand: "budget" | "mid" | "upscale" | "luxury"; distanceNote: string }[];
  };
  requestedBy?: string; createdAt: Date;
};
```

- 不是行程內容，不經提案；每次請 AI 建議新增一筆，畫面顯示每個城市段最新的一筆。
- 飯店名稱由 AI 撰寫；地點經地點服務對應（只存識別碼）。不保存價格，只有價位帶。

## 9. 訂位

```ts
type Booking = FlightBooking | LodgingBooking | TicketBooking | TransportBooking;

type BookingBase = {
  id: string;
  tripId: string;
  status: "candidate" | "booked";
  source: "user" | "ai" | "parsed";
  confirmationCode?: string;        // 敏感欄位
  costAmount?: number;
  costCurrency?: string;
  note?: string;
  // v0.3.6：使用者手上的確定資料，一律是當地日期與時間（HH:MM），不換算時區
  title?: string;
  startDate?: string;               // 航班與交通：出發；住宿：入住；門票：使用日
  startTime?: string;
  endDate?: string;                 // 航班與交通：抵達；住宿：退房
  endTime?: string;
  fromName?: string; toName?: string;
  reviewed: boolean;                // 確認信解析出來、尚未核對為 false；核對後才產生項目、交給 AI
};

type TicketBooking = BookingBase & { kind: "ticket"; placeId?: string };
type TransportBooking = BookingBase & { kind: "transport"; airline?: string; flightNumber?: string };

type FlightBooking = BookingBase & {
  kind: "flight";
  airline?: string;
  flightNumber?: string;            // CI112
  departAirportPlaceId?: string;
  arriveAirportPlaceId?: string;
  departAt?: string;                // 當地時間加時區
  arriveAt?: string;
  terminal?: string;
  seat?: string;                    // 敏感欄位
};

type LodgingBooking = BookingBase & {
  kind: "lodging";
  segmentId: string;                // 所屬城市段
  placeId: string;
  roomNumber?: string;              // 敏感欄位
  recommendReason?: string;
  priceBand?: string;               // 大致價位帶，非即時價格
  bookingUrl?: string;
};
```

- 已核對的訂位在對應日期的主版本產生項目（`item.bookingId` 連回）：航班與交通在出發日（不在行程日期內時放抵達日），住宿為入住與退房，門票在使用日。日期不在行程內的不產生。刪除訂位時一併移除這些項目；修改時依新內容重建。
- 每日提案不得把連到訂位的項目移到別天。
- 住宿依入住到退房所在的城市段填 `segmentId`；跨兩段或不在任何一段內時列為衝突。

## 10. 分享

```ts
type ShareLink = {
  id: string;
  tripId: string;
  slug: string;              // 128 位元隨機值（base64url）
  label: string;             // 擁有者自己看的名稱，例如「給爸媽」
  passwordHash: string;      // 只存雜湊（scrypt，各自的鹽）
  enabled: boolean;
  revealFields: SensitiveField[];   // 預設為空，擁有者逐項開啟
  failedAttempts: number;    // 連續輸錯次數；達 5 次時歸零並設定 lockedUntil
  lockedUntil?: Date;        // 暫停到這個時間（15 分鐘），期間連正確的密碼也不接受
  createdAt: Date;
};

type SensitiveField =
  | "confirmationCode" | "seat" | "roomNumber" | "cost" | "memberNames"
  | "recordNotes"    // 旅途記錄的狀態、實際去的地點與短文（v0.3.14）
  | "photos";        // 旅途照片與景點卡的實拍封面（v0.3.14）
```

## 11. 照片

```ts
type Photo = {
  id: string;
  tripId: string;
  itemId?: string;
  recordId?: string;         // 屬於哪一筆旅途記錄（v0.3.12）
  uploaderId: string;
  storageKey: string;        // 壓縮後的瀏覽尺寸
  thumbKey: string;
  width: number;
  height: number;
  bytes: number;
  takenAt?: Date;
  createdAt: Date;
};
```

- 系統不保存原始檔。伺服器重新壓縮成 WebP 大圖（長邊 1600）與縮圖（長邊 480），不含任何中繼資料（含 GPS）；`takenAt` 由手機端讀出的拍攝時間依行程時區換算。
- 儲存桶不公開，一律以限時簽章網址存取。
- 照片一律屬於一筆記錄（`recordId`，v0.3.13 起必填於程式中）；只有照片的記錄允許沒有狀態與短文。刪掉最後一張照片時，什麼都沒有的記錄一併刪除；刪除記錄時連照片一起刪。
- `bytes` 是大圖加縮圖；每趟總和不得超過 `trip_storage`（單位 MB，預設 2048）。

## 12. AI 變更提案

```ts
type Proposal = {
  id: string;
  tripId: string;
  requestedBy: string;       // User.id
  scope: "trip" | "segment" | "day" | "item";
  prompt: string;
  summary: string;
  operations: Operation[];
  status: "pending" | "accepted" | "partially_accepted" | "rejected";
  createdAt: Date;
};

type Operation =
  | { op: "add_segment"; segment: Partial<TripSegment> }
  | { op: "update_segment"; segmentId: string; changes: Partial<TripSegment> }
  | { op: "remove_segment"; segmentId: string }
  | { op: "add_item"; variantId: string; item: Partial<Item> }
  | { op: "update_item"; itemId: string; changes: Partial<Item> }
  | { op: "remove_item"; itemId: string }
  | { op: "move_item"; itemId: string; toVariantId: string; order: number }
  | { op: "add_variant"; dayId: string; variant: Partial<DayVariant> }
  | { op: "update_variant"; variantId: string; changes: Partial<DayVariant> }
  | { op: "upsert_trip_place"; placeId: string; card: Partial<TripPlace> }
  | { op: "upsert_tip_section"; section: Partial<TipSection> }
  | { op: "add_booking"; booking: Partial<Booking> }
  | { op: "update_trip"; changes: Partial<Trip> };
```

規則：

- AI 的輸出必須符合 `Operation` 格式，驗證失敗的提案不顯示。
- 骨架階段的提案只能包含城市段操作；骨架確定前不產生每日項目。
- 提案中引用的地點必須先建立 `Place`，未驗證者帶 `unverified` 標示。
- 使用者可逐項採用。
- 提案範圍：`trip` 為骨架（只含城市段操作）；卡片的 AI 諮詢在天數不變時用 `item`，需要調整晚數時用 `segment`（城市段與項目操作並存）。

### 行程草案（建立行程前）

```ts
type TripDraft = {
  id: string;
  userId: string;          // 只屬於建立者
  input: DraftInput;       // 目的地、日期（固定或彈性）、同行者、興趣、是否參考願望清單
  content?: DraftContent;  // 目前內容：title、summary、period{startDate,nights,reason}、cities[{city,nights,reason,arrival,sights[{name,why,selected,addedBy}]}]、arrangementPlans[{arrangementId,plan}]；AI 還沒擬第一版（準備中）時為空
  arrangements: DraftArrangement[];  // 已確定的安排（格式見 src/bookings/arrangement.ts）：kind、title、當地日期時間、from/to、city、carrier/number、訂位代號、費用、note，加 id、source（user|parsed）、reviewed
  interview: InterviewRound[];       // 規劃前的提問：question、why、options、answer{chosen[],other,skipped}（未回答為 null）
  tripId?: string;         // 建立行程後記下
  createdAt: Date; updatedAt: Date;
};
type TripDraftVersion = { id: string; draftId: string; version: number; instruction?: string; content: DraftContent; createdAt: Date };
```

- 草案不是行程，不經行程核心邏輯；確定後才以 `createTrip` 等核心函式建立行程，勾選的景點放進未排入。
- 每次 AI 產生內容（第一版與每次修改）新增一個版本；使用者自己的修改只更新 `content`。
- 景點名稱由 AI 或使用者撰寫，不保存地圖服務回傳的名稱；建立行程時才經地點服務對應。
- 只有 `reviewed` 的安排交給 AI 與用於檢查；建立行程時全部轉成 `Booking`（保留 `reviewed`）。
- 確認信的原始檔不保存，只保存解析後的欄位。
- 草案的 `period.startDate` 是抵達第一個城市（第一晚）的日期；`arriveOffset`、`homeOffset` 記錄去程與回程各需幾天，離家日與回到家日由此推算。

### 往返日期與出發地

```ts
// Trip 的欄位（節錄）
originAirport?: string;    // IATA 代碼，例如 TPE
arriveOffsetDays: number;  // 0–3：離家日 = startDate − arriveOffsetDays
homeOffsetDays: number;    // 0–3：回到家日 = startDate + totalNights + homeOffsetDays
outboundNote?: string; returnNote?: string;
```

- 以相差天數記錄，城市段的晚數改變時，回到家日自動跟著移動。
- 出發地預設依連線位置推定（部署平台提供的國家與座標標頭），台灣一律桃園；位置只在當下推定，不保存。

### 一鍵排每日行程的批次

```ts
type DailyBatch = {
  id: string;
  tripId: string;
  requestedBy?: string;      // User.id
  preferences: string;       // 使用者的偏好，每段的請求都附上
  status: "active" | "finished";
  createdAt: Date; updatedAt: Date;
};
type DailyBatchSegment = {
  batchId: string;
  position: number;          // 依建立批次時的城市段順序；與 batchId 合為主鍵
  segmentId: string;         // 城市段刪除時一併刪除；拆批時同一城市段有好幾列
  dayFrom: number;           // 從城市段內第幾天排起（0 起算）
  dayCount?: number;         // 排幾天；空值表示排到城市段最後一天
  status: "pending" | "running" | "done" | "failed" | "skipped";
  proposalId?: string;       // 這一段產生的提案（scope 為 segment）
  error?: string;            // 失敗原因，可直接顯示
  startedAt?: Date; finishedAt?: Date;
};
```

- 每趟行程同時只有一個 `active` 的批次（部分唯一索引）。沒有 `pending`、`running`、`failed` 的段落時，批次改為 `finished`；使用者結束批次時，剩下的段落標為 `skipped`。
- 由瀏覽器逐段推動：每次請求只排一段。以條件更新把段落從 `pending` 改為 `running`，同一段不會被兩個分頁重複排；`running` 超過 10 分鐘視為中斷，可再認領。
- 批次只是進度紀錄，不是行程內容；行程的修改仍然只經由提案。
- 超過 7 天的城市段在建立批次時平均拆成幾列（例如 12 天拆成 6、6），每列一次 AI、一份提案。最後一列的 `dayCount` 為空，之後城市段增減晚數也排到最後一天。

### AI 用量

```ts
type AiCall = {
  id: string; userId?: string; tripId?: string; draftId?: string; draftVersion?: number; proposalId?: string;
  feature: "draft" | "draft_revise" | "skeleton" | "consult" | "daily" | "cards" | "lodging" | "interview" | "import" | "intake" | "record_assist";
  model: string;            // 實際回答的模型（伺服器端改用其他模型時以此計價）
  inputTokens: number; outputTokens: number; cacheWriteTokens: number; cacheReadTokens: number;
  costUsd: number;          // 依公開價格估算
  at: Date;
};
```

- 呼叫失敗但已計費（拒答、截斷、格式錯誤）也照記。草案建立成行程時，草案的呼叫補上 `tripId`。
- `usage_event` 仍用於每日次數上限；`ai_call` 只記用量與費用。

### 天氣用量

```ts
type WeatherUsage = {
  tripId: string;
  usedOn: string;            // YYYY-MM-DD（行程時區的今天）
  calls: number;             // 地名查詢與預報各算一次；每趟每天上限 quota.trip_daily_weather（預設 20）
};                           // 主鍵：tripId + usedOn
```

- 天氣本身存在 `TripDay.weather`（`WeatherSnapshot`：高低溫、降雨機率、來源、取得時間），只取今天起七天內的日子。

## 13. 修改紀錄與用量

```ts
type ChangeLog = {
  id: string;
  tripId: string;
  actorId: string;
  proposalId?: string;
  entity: "trip" | "segment" | "day" | "variant" | "item" | "trip_place" | "booking";
  entityId: string;
  before: unknown;
  after: unknown;
  at: Date;
};

type UsageEvent = {
  id: string;
  userId: string;
  tripId?: string;
  kind: "ai" | "search" | "places" | "weather" | "image" | "upload";
  units: number;
  at: Date;
};

type Quota = {
  scope:
    | "user_daily_ai" | "trip_search" | "trip_places"
    | "trip_images" | "trip_storage"     // trip_storage 的單位是 MB
    | "trip_daily_weather";              // v0.3.15
  limit: number;             // 沒有這一列時用預設值（src/usage/quotas.ts）；管理者在 /admin/usage 調整
};
```

實作說明：第一版的 `ChangeLog` 一律以整趟行程為單位（`entity` 為 `trip`），`before` 存修改前的行程快照，`after` 存動作說明。逐實體的差異紀錄留待需要時再做。

## 14. 舊行程對照

### 廣島（6/4 至 6/9）

| 舊行程內容 | 對應 |
|---|---|
| 廣島散步／ひろしま さんぽ／主題句 | `Trip.title`／`subtitle`／`theme` |
| 每日與行程資訊的日文副標（宮島へ、潮の満ち引き） | `DayVariant.localTitle`、`TipSection.localTitle` |
| 宮島住一晚、廣島市區住四晚 | 兩個 `TripSegment`，各有一筆 `LodgingBooking` |
| 尾道當日來回 | 屬於廣島段，`TripPlace.area` 為尾道 |
| CI112、CI113 | 兩筆 `FlightBooking` |
| 12 個景點的簡介、分段介紹、撇步、門票、時間 | `TripPlace` |
| 必訪星號、替代行程標記 | `TripPlace.isMustSee`、`isOptional` |
| 嚴島神社排在 6/4 與 6/5 | 兩個 `Item` 指向同一 `Place` |
| 上午、下午、傍晚、全天分組 | `ItemTime` 時段型，含 `all_day` |
| 建議事先查宮島潮汐表 | `Item.kind` 為 `note` |
| Check-in、Check-out | `Item.kind` 為 `lodging` 加 `lodgingAction` |
| 廣島城與縮景園二擇一 | `Item.choicePlaceIds` |
| 6/8 可改去兔子島（只有一句說明） | 第二個 `DayVariant`，無 `Item`，靠 `summary` |
| 潮汐專題、交通建議、小提醒 | 三個 `TipSection` |
| 景點圖片 | `PlaceIllustration`，去過後以 `TripPlace.coverPhotoId` 取代 |
| 手繪地圖上的景點位置 | 第一版不做；連線時以地圖服務的地圖顯示 |

### 曼谷（10/11 至 10/15）

| 舊行程內容 | 對應 |
|---|---|
| 沿著 BTS 走 | `Trip.theme` |
| 單一飯店住四晚 | 一個 `TripSegment` |
| BTS、MRT、ARL 路線圖例與顏色 | `TransitLine` |
| Day 3 備案 Bang Pho 木頭街（完整排程） | 第二個 `DayVariant`，含 `Item` |
| 時間「晚餐」「上午」 | `ItemTime` 時段型 |
| 重點停靠點 | `Item.isKey` |
| E4 Asok 轉 MRT Thailand Cultural Centre | `Arrival.legs` 兩段 |
| 看實景照片 | 不另設連結；從地圖連結（由 `Place.providerPlaceId` 組成）前往地圖服務 |
| 每日高低溫與降雨機率 | `WeatherSnapshot` |
| 出發前提醒 | `TipSection` |

## 15. 待確認

- 行程超過 30 天前建立時，出發前需重新取得座標；排程的觸發時點待任務 T7 實作時決定。
- 示意插畫的 `styleVersion` 為「風格版本-服務」，目前 `b1-openai`、`b1-gemini`（B 線稿淡彩第一版；改提示詞時遞增為 `b2-…`）。每個地點同一風格版本只要有一張就不再生成；兩家並存只發生在管理者試產比較。
- 多人同行時，願望清單是否需要共用；目前為個人所有。
