import type { ItemTime, PlaceCardSection, TipItem, WeatherSnapshot } from "@/db/json-types";
import type { bookingStatus, itemKind, lodgingAction, placeKind, transitMode, tripStatus } from "@/db/schema";

// 種子資料的格式：以「代號」互相引用（地點、路線、訂位），載入時才換成資料庫的識別碼。
// 這樣資料檔可以直接對照舊行程閱讀，不必處理識別碼。

type Enum<T extends { enumValues: readonly string[] }> = T["enumValues"][number];

export type PlaceSeed = {
  kind: Enum<typeof placeKind>;
  name: string;
  localName?: string;
  addressNote?: string;
  countryCode: string;
  /** 舊行程用來開地圖的搜尋字串。不寫入資料庫，留給地點服務（T7）驗證地點時使用。 */
  query?: string;
};

export type LegSeed = {
  mode: Enum<typeof transitMode>;
  /** 交通路線的代號，對應 TripSeed.lines。 */
  line?: string;
  from?: string;
  to?: string;
};

export type ArrivalSeed = { legs: LegSeed[]; note?: string };

export type ItemSeed = {
  kind: Enum<typeof itemKind>;
  title: string;
  description?: string;
  time: ItemTime;
  isKey?: boolean;
  place?: string;
  /** 擇一選項的地點代號，至少兩個。 */
  choices?: string[];
  booking?: string;
  lodgingAction?: Enum<typeof lodgingAction>;
  arrival?: ArrivalSeed;
};

export type VariantSeed = {
  label?: string;
  title?: string;
  localTitle?: string;
  summary?: string;
  condition?: string;
  items: ItemSeed[];
};

export type DaySeed = {
  primary: VariantSeed;
  alternatives?: (VariantSeed & { label: string })[];
  weather?: WeatherSnapshot;
};

export type SegmentSeed = {
  city: string;
  nights: number;
  arrival?: ArrivalSeed;
  note?: string;
  /** 依日期順序；最後一段要多一天（離開當天）。 */
  days: DaySeed[];
};

export type BookingSeed = {
  kind: "flight" | "lodging";
  status: Enum<typeof bookingStatus>;
  note?: string;
  airline?: string;
  flightNumber?: string;
  departAirport?: string;
  arriveAirport?: string;
  departAt?: string;
  arriveAt?: string;
  /** 住宿所屬城市段，以城市段的順序（從 0 起算）表示。 */
  segment?: number;
  place?: string;
};

export type CardSeed = {
  place: string;
  area?: string;
  isMustSee?: boolean;
  isOptional?: boolean;
  blurb?: string;
  sections: PlaceCardSection[];
  tips: string[];
  ticketInfo?: string;
  hoursInfo?: string;
  infoFetchedAt?: string;
};

export type TipSeed = { title: string; localTitle?: string; lead?: string; items: TipItem[] };

export type TripSeed = {
  key: string;
  trip: {
    title: string;
    subtitle?: string;
    theme?: string;
    startDate: string;
    timezone: string;
    status: Enum<typeof tripStatus>;
  };
  places: Record<string, PlaceSeed>;
  lines?: Record<string, { name: string; mode: Enum<typeof transitMode>; color?: string }>;
  bookings?: Record<string, BookingSeed>;
  segments: SegmentSeed[];
  cards?: CardSeed[];
  tips?: TipSeed[];
};

export const clock = (start: string): ItemTime => ({ type: "clock", start });
export const slot = (value: Extract<ItemTime, { type: "slot" }>["slot"]): ItemTime => ({
  type: "slot",
  slot: value,
});
