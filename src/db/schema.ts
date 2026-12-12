import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type {
  Actual,
  Arrival,
  ItemTime,
  PlaceCardSection,
  SensitiveField,
  TipItem,
  WeatherSnapshot,
} from "./json-types";
import { transitModes } from "./json-types";

// 設計意圖與規則見 docs/data-model.md。
// 結構變更一律以 `npm run db:generate` 產生遷移檔，不手動改資料庫。

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

// ---------- 列舉 ----------

export const tripRole = pgEnum("trip_role", ["owner", "editor"]);
export const placeKind = pgEnum("place_kind", [
  "city",
  "area",
  "sight",
  "restaurant",
  "cafe",
  "shop",
  "market",
  "hotel",
  "station",
  "airport",
  "activity",
  "other",
]);
export const placeVerification = pgEnum("place_verification", [
  "verified",
  "unverified",
]);
export const wishStatus = pgEnum("wish_status", ["open", "scheduled", "done"]);
export const tripStatus = pgEnum("trip_status", [
  "skeleton",
  "planning",
  "planned",
  "ongoing",
  "completed",
]);
export const transitMode = pgEnum("transit_mode", transitModes);
export const itemKind = pgEnum("item_kind", [
  "flight",
  "lodging",
  "meal",
  "sight",
  "shopping",
  "transit",
  "activity",
  "free",
  "note",
]);
export const lodgingAction = pgEnum("lodging_action", ["check_in", "check_out"]);
export const contentSource = pgEnum("content_source", ["user", "ai", "parsed"]);
// 旅途記錄的狀態（里程碑三 T25）。unplanned 只用在補記計畫外項目時的第一筆記錄。
export const recordStatus = pgEnum("record_status", ["as_planned", "changed", "skipped", "unplanned"]);
export const bookingKind = pgEnum("booking_kind", ["flight", "lodging", "ticket", "transport"]);
export const bookingStatus = pgEnum("booking_status", ["candidate", "booked"]);
export const proposalScope = pgEnum("proposal_scope", [
  "trip",
  "segment",
  "day",
  "item",
]);
export const proposalStatus = pgEnum("proposal_status", [
  "pending",
  "accepted",
  "partially_accepted",
  "rejected",
]);
export const dailyBatchStatus = pgEnum("daily_batch_status", ["active", "finished"]);
export const dailyBatchSegmentStatus = pgEnum("daily_batch_segment_status", [
  "pending",
  "running",
  "done",
  "failed",
  "skipped",
]);
export const changeEntity = pgEnum("change_entity", [
  "trip",
  "segment",
  "day",
  "variant",
  "item",
  "trip_place",
  "booking",
]);
export const usageKind = pgEnum("usage_kind", [
  "ai",
  "search",
  "places",
  "weather",
  "image",
  "upload",
]);
export const quotaScope = pgEnum("quota_scope", [
  "user_daily_ai",
  "trip_search",
  "trip_places",
  "trip_images",
  "trip_storage",
  // 每趟每天的天氣查詢次數（T30 起由上限表設定，原本寫死 20）
  "trip_daily_weather",
]);

// ---------- 帳號 ----------

// 欄位對齊 Better Auth 的使用者資料表（id 為文字）。isAdmin 是本系統加上的欄位，
// 只在建立帳號時依 ADMIN_EMAILS 設定，不接受使用者輸入。
export const users = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  isAdmin: boolean().notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// 以下三張表的欄位依 Better Auth 1.7 的核心結構（getAuthTables）建立，升級時需核對。
export const sessions = pgTable(
  "session",
  {
    id: text().primaryKey(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text(),
    userAgent: text(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

// 登入方式。只用 Google 登入，不保存密碼；password 欄位為對齊結構而保留，一律為空。
export const accounts = pgTable(
  "account",
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("account_user_idx").on(t.userId),
    uniqueIndex("account_provider_account_unique").on(t.providerId, t.accountId),
  ],
);

export const verifications = pgTable(
  "verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

// 只有名單內的信箱可以建立帳號。信箱一律以小寫保存。
export const invites = pgTable(
  "invite",
  {
    email: text().primaryKey(),
    invitedBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [check("invite_email_lowercase", sql`${t.email} = lower(${t.email})`)],
);

// 一次性邀請連結：管理者產生後交給家人，對方點開以 Google 登入，信箱自動加入邀請名單，
// 有指定行程時同時成為同行編輯者。只保存代碼的雜湊；用過一次或逾期即失效。
export const inviteLinks = pgTable(
  "invite_link",
  {
    id: id(),
    tokenHash: text().notNull().unique(),
    /** 給誰（管理者自己看的備註）。 */
    label: text(),
    tripId: uuid().references(() => trips.id, { onDelete: "cascade" }),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    usedBy: text().references(() => users.id, { onDelete: "set null" }),
    usedEmail: text(),
    createdAt: createdAt(),
  },
);

// ---------- 地點 ----------

export const places = pgTable(
  "place",
  {
    id: id(),
    kind: placeKind().notNull(),
    // 名稱與位置說明由 AI 或使用者撰寫，不取自地圖服務。
    name: text().notNull(),
    localName: text(),
    englishName: text(),
    addressNote: text(),
    countryCode: text(),
    cityPlaceId: uuid(),
    verification: placeVerification().notNull().default("unverified"),
    provider: text(),
    providerPlaceId: text(),
    verifiedAt: timestamp({ withTimezone: true }),
    // 座標是有期限的快取：取得後 30 天必須清除。
    geoLat: doublePrecision(),
    geoLng: doublePrecision(),
    geoFetchedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("place_provider_id_unique")
      .on(t.provider, t.providerPlaceId)
      .where(sql`${t.providerPlaceId} is not null`),
    index("place_geo_fetched_at_idx").on(t.geoFetchedAt),
    check(
      "place_geo_all_or_none",
      sql`(${t.geoLat} is null and ${t.geoLng} is null and ${t.geoFetchedAt} is null)
        or (${t.geoLat} is not null and ${t.geoLng} is not null and ${t.geoFetchedAt} is not null)`,
    ),
    check(
      "place_provider_pair",
      sql`(${t.provider} is null) = (${t.providerPlaceId} is null)`,
    ),
    check(
      "place_verified_has_provider_id",
      sql`${t.verification} = 'unverified' or ${t.providerPlaceId} is not null`,
    ),
  ],
);

// 地點查詢的快取：同一段查詢文字只呼叫外部服務一次。查不到的結果也記下（providerPlaceId 為空）。
// 只保存地圖服務允許長期保存的識別碼，不保存其回傳的名稱或其他內容。
export const placeLookups = pgTable(
  "place_lookup",
  {
    id: id(),
    provider: text().notNull(),
    query: text().notNull(),
    providerPlaceId: text(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("place_lookup_provider_query_unique").on(t.provider, t.query)],
);

export const placeIllustrations = pgTable(
  "place_illustration",
  {
    id: id(),
    placeId: uuid()
      .notNull()
      .references(() => places.id, { onDelete: "cascade" }),
    storageKey: text().notNull(),
    thumbKey: text().notNull(),
    styleVersion: text().notNull(),
    generatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("place_illustration_place_style_unique").on(
      t.placeId,
      t.styleVersion,
    ),
  ],
);

// ---------- 願望清單 ----------

export const wishItems = pgTable(
  "wish_item",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    placeId: uuid().references(() => places.id, { onDelete: "set null" }),
    rawInput: text().notNull(),
    note: text(),
    tags: text().array().notNull().default(sql`'{}'::text[]`),
    status: wishStatus().notNull().default("open"),
    createdAt: createdAt(),
  },
  (t) => [index("wish_item_user_idx").on(t.userId)],
);

// ---------- 行程草案（建立行程前的 AI 規劃） ----------

// 建立行程前，AI 依使用者的條件提出草案（旅遊期間、城市與晚數、推薦景點）。
// 草案本身是結構化資料，使用者可以勾選、增減，或請 AI 依指示修改；確定後才建立行程。
export const tripDrafts = pgTable(
  "trip_draft",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // 使用者給的條件（目的地、日期、天數、同行者、偏好），格式見 src/ai/draft.ts。
    input: jsonb().$type<unknown>().notNull(),
    // 目前的草案內容，格式見 src/ai/draft-model.ts。AI 還沒擬第一版（準備中）時為空。
    content: jsonb().$type<unknown>(),
    // 已確定的安排（機票、住宿、門票、交通票），格式見 src/bookings/arrangement.ts。
    // AI 擬草案時當作不可更動的條件；建立行程時轉成訂位。
    arrangements: jsonb().$type<unknown>().notNull().default(sql`'[]'::jsonb`),
    // 擬草案前的提問與回答，格式見 src/ai/interview.ts。
    interview: jsonb().$type<unknown>().notNull().default(sql`'[]'::jsonb`),
    tripId: uuid().references(() => trips.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("trip_draft_user_idx").on(t.userId)],
);

// AI 每產生一次草案就留一個版本，可以回到先前的版本。
export const tripDraftVersions = pgTable(
  "trip_draft_version",
  {
    id: id(),
    draftId: uuid()
      .notNull()
      .references(() => tripDrafts.id, { onDelete: "cascade" }),
    version: integer().notNull(),
    // 這一版是依什麼指示產生的（第一版為空）。
    instruction: text(),
    content: jsonb().$type<unknown>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("trip_draft_version_unique").on(t.draftId, t.version)],
);

// ---------- 行程 ----------

export const trips = pgTable(
  "trip",
  {
    id: id(),
    title: text().notNull(),
    subtitle: text(),
    theme: text(),
    startDate: date({ mode: "string" }).notNull(),
    totalNights: integer().notNull(),
    timezone: text().notNull(),
    status: tripStatus().notNull().default("skeleton"),
    // 出發地機場（IATA 代碼）與往返的移動天數：離家日 = startDate − arriveOffsetDays；
    // 回到家日 = 最後一晚的隔天 + homeOffsetDays。長途航班常要隔天才抵達。
    originAirport: text(),
    arriveOffsetDays: integer().notNull().default(0),
    homeOffsetDays: integer().notNull().default(0),
    outboundNote: text(),
    returnNote: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("trip_total_nights_positive", sql`${t.totalNights} >= 1`),
    check("trip_travel_offsets", sql`${t.arriveOffsetDays} between 0 and 3 and ${t.homeOffsetDays} between 0 and 3`),
  ],
);

export const tripMembers = pgTable(
  "trip_member",
  {
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: tripRole().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.tripId, t.userId] }),
    index("trip_member_user_idx").on(t.userId),
  ],
);

// 城市段：有換住宿才算一段。各段晚數總和須等於 trip.total_nights，
// 這條規則跨多列，由行程核心邏輯檢查（見 src/db/rules.ts）。
export const tripSegments = pgTable(
  "trip_segment",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    order: integer().notNull(),
    cityPlaceId: uuid()
      .notNull()
      .references(() => places.id, { onDelete: "restrict" }),
    nights: integer().notNull(),
    suggestedNightsMin: integer(),
    suggestedNightsMax: integer(),
    suggestionReason: text(),
    arrival: jsonb().$type<Arrival>(),
    note: text(),
  },
  (t) => [
    index("trip_segment_trip_order_idx").on(t.tripId, t.order),
    check("trip_segment_nights_positive", sql`${t.nights} >= 1`),
    check(
      "trip_segment_suggested_range",
      sql`${t.suggestedNightsMin} is null or ${t.suggestedNightsMax} is null
        or ${t.suggestedNightsMin} <= ${t.suggestedNightsMax}`,
    ),
  ],
);

export const transitLines = pgTable(
  "transit_line",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text().notNull(),
    mode: transitMode().notNull(),
    color: text(),
  },
  (t) => [index("transit_line_trip_idx").on(t.tripId)],
);

export const tipSections = pgTable(
  "tip_section",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    order: integer().notNull(),
    title: text().notNull(),
    // 當地語言的標題：潮の満ち引き
    localTitle: text(),
    lead: text(),
    items: jsonb().$type<TipItem[]>().notNull().default([]),
  },
  (t) => [index("tip_section_trip_order_idx").on(t.tripId, t.order)],
);

// ---------- 每日與備案 ----------

// 每日以「城市段內第幾天」定位，日期由此推算，不另存日期。
export const tripDays = pgTable(
  "trip_day",
  {
    id: id(),
    segmentId: uuid()
      .notNull()
      .references(() => tripSegments.id, { onDelete: "cascade" }),
    dayIndex: integer().notNull(),
    weather: jsonb().$type<WeatherSnapshot>(),
  },
  (t) => [
    uniqueIndex("trip_day_segment_index_unique").on(t.segmentId, t.dayIndex),
    check("trip_day_index_non_negative", sql`${t.dayIndex} >= 0`),
  ],
);

export const dayVariants = pgTable(
  "day_variant",
  {
    id: id(),
    dayId: uuid()
      .notNull()
      .references(() => tripDays.id, { onDelete: "cascade" }),
    isPrimary: boolean().notNull().default(false),
    label: text().notNull(),
    title: text(),
    // 當地語言的當日標題：宮島へ
    localTitle: text(),
    summary: text(),
    condition: text(),
  },
  (t) => [
    index("day_variant_day_idx").on(t.dayId),
    // 每天最多一個主版本；「至少一個」由行程核心邏輯保證。
    uniqueIndex("day_variant_one_primary_per_day")
      .on(t.dayId)
      .where(sql`${t.isPrimary}`),
  ],
);

// ---------- 訂位 ----------

export const bookings = pgTable(
  "booking",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    kind: bookingKind().notNull(),
    status: bookingStatus().notNull().default("candidate"),
    source: contentSource().notNull(),
    // 敏感欄位：分享時預設隱藏。
    confirmationCode: text(),
    costAmount: numeric({ precision: 12, scale: 2 }),
    costCurrency: text(),
    note: text(),
    // 航班
    airline: text(),
    flightNumber: text(),
    departAirportPlaceId: uuid().references(() => places.id, {
      onDelete: "set null",
    }),
    arriveAirportPlaceId: uuid().references(() => places.id, {
      onDelete: "set null",
    }),
    departAt: timestamp({ withTimezone: true }),
    arriveAt: timestamp({ withTimezone: true }),
    terminal: text(),
    seat: text(),
    // 顯示名稱與當地日期時間（確認信解析或使用者輸入；航班為起飛與抵達，住宿為入住與退房，
    // 門票為入場，交通票為出發與抵達）。時間是 HH:MM 的當地時間，不換算時區。
    title: text(),
    startDate: date({ mode: "string" }),
    startTime: text(),
    endDate: date({ mode: "string" }),
    endTime: text(),
    fromName: text(),
    toName: text(),
    // 確認信解析出來、使用者還沒核對的為 false；核對前不用於規劃，也不產生行程項目。
    reviewed: boolean().notNull().default(true),
    // 住宿
    segmentId: uuid().references(() => tripSegments.id, {
      onDelete: "set null",
    }),
    placeId: uuid().references(() => places.id, { onDelete: "restrict" }),
    roomNumber: text(),
    recommendReason: text(),
    priceBand: text(),
    bookingUrl: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("booking_trip_idx").on(t.tripId),
    check(
      "booking_lodging_has_place",
      sql`${t.kind} <> 'lodging' or ${t.placeId} is not null`,
    ),
    check(
      "booking_cost_has_currency",
      sql`${t.costAmount} is null or ${t.costCurrency} is not null`,
    ),
  ],
);

// ---------- 行程項目 ----------

export const items = pgTable(
  "item",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    // 空值代表「未排入」。版本被移除時項目保留並回到未排入。
    variantId: uuid().references(() => dayVariants.id, {
      onDelete: "set null",
    }),
    order: integer().notNull().default(0),
    kind: itemKind().notNull(),
    isKey: boolean().notNull().default(false),
    time: jsonb().$type<ItemTime>(),
    title: text().notNull(),
    description: text(),
    placeId: uuid().references(() => places.id, { onDelete: "set null" }),
    choicePlaceIds: uuid().array(),
    bookingId: uuid().references(() => bookings.id, { onDelete: "set null" }),
    lodgingAction: lodgingAction(),
    wishItemId: uuid().references(() => wishItems.id, { onDelete: "set null" }),
    arrival: jsonb().$type<Arrival>(),
    source: contentSource().notNull(),
    // 不再使用：旅途記錄改存在 item_record（里程碑三 T25），因為項目在還原快照內，
    // 放在這裡會被還原蓋掉，多人記錄也會互相覆蓋。欄位保留，不寫入。
    actual: jsonb().$type<Actual>(),
    updatedAt: updatedAt(),
    updatedBy: text().references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    index("item_trip_idx").on(t.tripId),
    index("item_variant_order_idx").on(t.variantId, t.order),
    check(
      "item_lodging_action_only_for_lodging",
      sql`${t.lodgingAction} is null or ${t.kind} = 'lodging'`,
    ),
  ],
);

// ---------- 旅途記錄（里程碑三 T25） ----------

// 一筆是一個人在一個項目上的一次記錄：打卡狀態、擇一的實際選擇、短文。
// 只新增；本人可修改或刪除自己的，不覆蓋別人的。不在還原快照內、不寫修改紀錄。
// 有記錄的項目不能被刪除（含還原造成的刪除）：item_id 用預設的 no action，資料庫也會擋。
// id 可由手機端產生，離線記錄重送時不會重複（T28）。
export const itemRecords = pgTable(
  "item_record",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    itemId: uuid()
      .notNull()
      .references(() => items.id),
    status: recordStatus(),
    chosenPlaceId: uuid().references(() => places.id, { onDelete: "set null" }),
    note: text(),
    recordedBy: text().references(() => users.id, { onDelete: "set null" }),
    // 使用者記錄的時刻（離線時是手機上的時間）；createdAt 是伺服器收到的時刻。
    recordedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("item_record_trip_idx").on(t.tripId),
    index("item_record_item_idx").on(t.itemId, t.recordedAt),
  ],
);

// ---------- 景點介紹卡 ----------

export const tripPlaces = pgTable(
  "trip_place",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    placeId: uuid()
      .notNull()
      .references(() => places.id, { onDelete: "restrict" }),
    area: text(),
    isMustSee: boolean().notNull().default(false),
    isOptional: boolean().notNull().default(false),
    blurb: text(),
    sections: jsonb().$type<PlaceCardSection[]>().notNull().default([]),
    tips: text().array().notNull().default(sql`'{}'::text[]`),
    // 門票與開放時間由 AI 依搜尋撰寫，必須附取得日期。
    ticketInfo: text(),
    hoursInfo: text(),
    infoFetchedAt: timestamp({ withTimezone: true }),
    // 官方網站：由 AI 搜尋或使用者填寫（不取自地圖服務）。
    website: text(),
    coverPhotoId: uuid(),
    source: contentSource().notNull(),
  },
  (t) => [
    uniqueIndex("trip_place_trip_place_unique").on(t.tripId, t.placeId),
    check(
      "trip_place_info_has_date",
      sql`(${t.ticketInfo} is null and ${t.hoursInfo} is null)
        or ${t.infoFetchedAt} is not null`,
    ),
  ],
);

// ---------- 分享與照片 ----------

export const shareLinks = pgTable("share_link", {
  id: id(),
  tripId: uuid()
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  slug: text().notNull().unique(),
  // 擁有者自己看的名稱，例如「給爸媽」。
  label: text().notNull().default(""),
  // 只存雜湊，不存密碼本身。
  passwordHash: text().notNull(),
  enabled: boolean().notNull().default(true),
  revealFields: jsonb().$type<SensitiveField[]>().notNull().default([]),
  failedAttempts: integer().notNull().default(0),
  lockedUntil: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

export const photos = pgTable(
  "photo",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    itemId: uuid().references(() => items.id, { onDelete: "set null" }),
    // 照片屬於哪一筆旅途記錄（T27 起使用）；記錄刪除時照片仍掛在項目上。
    recordId: uuid().references(() => itemRecords.id, { onDelete: "set null" }),
    uploaderId: text().references(() => users.id, { onDelete: "set null" }),
    storageKey: text().notNull(),
    thumbKey: text().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    bytes: integer().notNull(),
    takenAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("photo_trip_idx").on(t.tripId)],
);

// ---------- 提案、修改紀錄、用量 ----------

export const proposals = pgTable(
  "proposal",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    requestedBy: text().references(() => users.id, { onDelete: "set null" }),
    scope: proposalScope().notNull(),
    prompt: text().notNull(),
    summary: text().notNull(),
    // 操作清單的格式由提案引擎（任務 T12）驗證後才寫入。
    operations: jsonb().$type<unknown[]>().notNull(),
    status: proposalStatus().notNull().default("pending"),
    // 採用時記錄採用了第幾項操作（從 0 起算）、誰在何時決定；整批還原後記下時間。
    acceptedOperations: integer().array(),
    decidedBy: text().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    undoneAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("proposal_trip_idx").on(t.tripId)],
);

export const changeLogs = pgTable(
  "change_log",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    actorId: text().references(() => users.id, { onDelete: "set null" }),
    proposalId: uuid().references(() => proposals.id, { onDelete: "set null" }),
    entity: changeEntity().notNull(),
    entityId: uuid().notNull(),
    before: jsonb(),
    after: jsonb(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("change_log_trip_at_idx").on(t.tripId, t.at)],
);

export const usageEvents = pgTable(
  "usage_event",
  {
    id: id(),
    userId: text().references(() => users.id, { onDelete: "set null" }),
    tripId: uuid().references(() => trips.id, { onDelete: "set null" }),
    kind: usageKind().notNull(),
    units: integer().notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("usage_event_user_kind_at_idx").on(t.userId, t.kind, t.at),
    index("usage_event_trip_kind_idx").on(t.tripId, t.kind),
    check("usage_event_units_non_negative", sql`${t.units} >= 0`),
  ],
);

// AI 的住宿建議（T15）：依城市段建議住宿區域與候選飯店。只是參考資料，不是行程內容；
// 每次請 AI 重新建議就新增一筆，畫面顯示最新的一筆。候選飯店的地點經地點服務對應（只存識別碼）。
export const lodgingAdvice = pgTable(
  "lodging_advice",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    segmentId: uuid()
      .notNull()
      .references(() => tripSegments.id, { onDelete: "cascade" }),
    content: jsonb().$type<unknown>().notNull(),
    requestedBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("lodging_advice_segment_idx").on(t.segmentId, t.createdAt)],
);

// 每一次 AI 呼叫的用量與預估費用（美元）。草案階段沒有行程，建立行程後補上 tripId。
export const aiCalls = pgTable(
  "ai_call",
  {
    id: id(),
    userId: text().references(() => users.id, { onDelete: "set null" }),
    tripId: uuid().references(() => trips.id, { onDelete: "set null" }),
    draftId: uuid().references(() => tripDrafts.id, { onDelete: "set null" }),
    draftVersion: integer(),
    proposalId: uuid().references(() => proposals.id, { onDelete: "set null" }),
    feature: text().$type<"draft" | "draft_revise" | "skeleton" | "consult" | "daily" | "cards" | "lodging" | "interview" | "import" | "intake" | "record_assist">().notNull(),
    model: text().notNull(),
    inputTokens: integer().notNull(),
    outputTokens: integer().notNull(),
    cacheWriteTokens: integer().notNull().default(0),
    cacheReadTokens: integer().notNull().default(0),
    webSearches: integer().notNull().default(0),
    costUsd: doublePrecision().notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_call_trip_idx").on(t.tripId), index("ai_call_draft_idx").on(t.draftId), index("ai_call_proposal_idx").on(t.proposalId)],
);

// 一鍵排整趟每日行程的批次：依城市段順序，由瀏覽器逐段請 AI 排，每段一份提案。
// 只是進度紀錄，不是行程內容。每趟行程同時只有一個 active 的批次。
export const dailyBatches = pgTable(
  "daily_batch",
  {
    id: id(),
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    requestedBy: text().references(() => users.id, { onDelete: "set null" }),
    preferences: text().notNull().default(""),
    status: dailyBatchStatus().notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("daily_batch_one_active_per_trip").on(t.tripId).where(sql`${t.status} = 'active'`)],
);

export const dailyBatchSegments = pgTable(
  "daily_batch_segment",
  {
    batchId: uuid()
      .notNull()
      .references(() => dailyBatches.id, { onDelete: "cascade" }),
    segmentId: uuid()
      .notNull()
      .references(() => tripSegments.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    // 長的城市段拆成幾批排：從這一段的第幾天（0 起算）開始、排幾天；排幾天為空表示排到這一段最後一天。
    dayFrom: integer().notNull().default(0),
    dayCount: integer(),
    status: dailyBatchSegmentStatus().notNull().default("pending"),
    proposalId: uuid().references(() => proposals.id, { onDelete: "set null" }),
    error: text(),
    startedAt: timestamp({ withTimezone: true }),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.batchId, t.position] })],
);

// 各種上限的預設值。數值待里程碑一實測後訂定。
export const quotas = pgTable("quota", {
  scope: quotaScope().primaryKey(),
  limit: integer().notNull(),
});

// ---------- 天氣（T20） ----------

// 每趟行程每天呼叫天氣服務的次數，用來限制用量（每趟每天上限見 src/weather/service.ts）。
export const weatherUsage = pgTable(
  "weather_usage",
  {
    tripId: uuid()
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    usedOn: date({ mode: "string" }).notNull(),
    calls: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.usedOn] })],
);
