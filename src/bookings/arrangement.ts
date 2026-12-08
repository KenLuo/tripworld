import { z } from "zod";

// 已確定的安排：機票、住宿、門票、交通票。
// 建立行程前存在草案裡（trip_draft.arrangements），建立行程後成為訂位（booking）。
// AI 規劃時把它們當成不可更動的條件；日期與時間是使用者手上確定的資料，不是 AI 編的。
// 時間一律是當地時間（HH:MM），不換算時區。

export const arrangementKinds = ["flight", "lodging", "ticket", "transport"] as const;
export type ArrangementKind = (typeof arrangementKinds)[number];

export const ARRANGEMENT_KIND_LABEL: Record<ArrangementKind, string> = {
  flight: "機票",
  lodging: "住宿",
  ticket: "門票",
  transport: "交通票",
};

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時間格式是 HH:MM");
const optionalText = (max: number) => z.string().trim().max(max).optional();

/** 一筆已確定的安排（畫面、草案與解析共用）。 */
export const arrangementFieldsSchema = z.object({
  kind: z.enum(arrangementKinds),
  /** 顯示名稱，例如「TP 1234 里斯本 → 波多」「Hotel Avenida」「辛特拉佩納宮」。 */
  title: z.string().trim().min(1, "請填寫名稱").max(120),
  /** 航班與交通票：出發日；住宿：入住日；門票：使用日。 */
  startDate: z.iso.date("請填寫日期"),
  startTime: clock.optional(),
  /** 航班與交通票：抵達日；住宿：退房日。 */
  endDate: z.iso.date().optional(),
  endTime: clock.optional(),
  /** 出發地與目的地（機場含代碼、車站），航班與交通票使用。 */
  from: optionalText(80),
  to: optionalText(80),
  /** 所在城市（住宿與門票），用來對應城市段。 */
  city: optionalText(60),
  address: optionalText(200),
  /** 航空公司或營運者、班次。 */
  carrier: optionalText(60),
  number: optionalText(30),
  /** 敏感欄位：分享時預設隱藏。 */
  confirmationCode: optionalText(40),
  costAmount: z.string().regex(/^\d+(\.\d{1,2})?$/, "金額格式不正確").optional(),
  costCurrency: z.string().trim().length(3, "幣別是三個英文字母，例如 EUR").optional(),
  note: optionalText(500),
});

const refineArrangement = <T extends z.ZodType<z.infer<typeof arrangementFieldsSchema>>>(schema: T) =>
  schema
    .refine((a) => !a.endDate || a.endDate >= a.startDate, { message: "結束日期不可早於開始日期" })
    .refine((a) => a.kind !== "lodging" || (!!a.endDate && a.endDate > a.startDate), { message: "住宿要填入住日與退房日" })
    .refine((a) => !a.costAmount || !!a.costCurrency, { message: "有金額就必須有幣別" });

export const arrangementSchema = refineArrangement(arrangementFieldsSchema);
export type Arrangement = z.infer<typeof arrangementSchema>;
export type ArrangementInput = z.input<typeof arrangementSchema>;

/** 草案裡的安排：加上識別碼、來源與是否已核對。 */
export const draftArrangementSchema = refineArrangement(
  arrangementFieldsSchema.extend({
    id: z.uuid(),
    source: z.enum(["user", "parsed"]),
    reviewed: z.boolean(),
  }),
);
export type DraftArrangement = z.infer<typeof draftArrangementSchema>;

/** 讀取資料庫裡的安排清單；格式不對的略過（不讓一筆壞資料擋住整份草案）。 */
export function parseArrangementList(value: unknown): DraftArrangement[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const parsed = draftArrangementSchema.safeParse(v);
    return parsed.success ? [parsed.data] : [];
  });
}

/** 把空字串欄位拿掉（表單送來的空白欄位）。 */
export function cleanArrangement(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== "" && v !== null && v !== undefined));
}

const md = (date: string) => {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}`;
};

/** 一行文字描述（給 AI 與畫面摘要使用）。不含訂位代號與費用。 */
export function describeArrangement(a: Arrangement): string {
  const at = (date: string | undefined, time: string | undefined) => (date ? `${md(date)}${time ? ` ${time}` : ""}` : "");
  const route = a.from || a.to ? `${a.from ?? "?"} → ${a.to ?? "?"}` : "";
  const label = ARRANGEMENT_KIND_LABEL[a.kind];
  const who = [a.carrier, a.number].filter(Boolean).join(" ");
  switch (a.kind) {
    case "flight":
    case "transport":
      return [
        `${label}：${a.title}`,
        who && who !== a.title ? who : "",
        route,
        `${at(a.startDate, a.startTime)} 出發`,
        a.endDate || a.endTime ? `${at(a.endDate ?? a.startDate, a.endTime)} 抵達` : "",
      ]
        .filter(Boolean)
        .join("，");
    case "lodging":
      return [
        `${label}：${a.title}`,
        a.city ?? "",
        `${at(a.startDate, a.startTime)} 入住`,
        a.endDate ? `${at(a.endDate, a.endTime)} 退房` : "",
        a.endDate ? `${nightsBetween(a.startDate, a.endDate)} 晚` : "",
      ]
        .filter(Boolean)
        .join("，");
    case "ticket":
      return [`${label}：${a.title}`, a.city ?? "", `${at(a.startDate, a.startTime)}`].filter(Boolean).join("，");
  }
}

export function nightsBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 依日期排序（同一天依時間）。 */
export function sortArrangements<T extends Arrangement>(list: T[]): T[] {
  return [...list].sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.startTime ?? "99").localeCompare(b.startTime ?? "99"));
}

/** 城市段的日期範圍：start 是第一晚，end 是離開那天（下一段的第一晚）。 */
export type StayRange = { name: string; start: string; end: string };

/**
 * 比對已確定的安排與行程（或草案）的日期，回傳可以直接顯示的問題清單。
 * - 安排落在旅程期間（離家日到回到家日）之外；
 * - 住宿的入住到退房跨了兩個城市段，或不在任何城市段裡。
 */
export function arrangementConflicts(
  list: Arrangement[],
  trip: { departDate: string; homeDate: string; stays: StayRange[] },
): string[] {
  const problems: string[] = [];
  for (const a of list) {
    const end = a.endDate ?? a.startDate;
    if (a.startDate < trip.departDate || end > trip.homeDate) {
      problems.push(`「${a.title}」（${md(a.startDate)}${end !== a.startDate ? `–${md(end)}` : ""}）不在旅程期間 ${md(trip.departDate)}–${md(trip.homeDate)} 內`);
      continue;
    }
    if (a.kind === "lodging" && a.endDate) {
      const stay = trip.stays.find((s) => a.startDate >= s.start && a.endDate! <= s.end);
      if (!stay) problems.push(`住宿「${a.title}」${md(a.startDate)} 入住、${md(a.endDate)} 退房，沒有落在同一個城市段的日期內`);
      else if (a.city && !sameCity(a.city, stay.name)) {
        problems.push(`住宿「${a.title}」在${a.city}，但那幾晚排的是${stay.name}`);
      }
    }
  }
  return problems;
}

// 城市名稱比對只做寬鬆的包含判斷（中文名、英文名可能不同，所以不同時只在確定不同時才回報）。
function sameCity(a: string, b: string) {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (!x || !y) return true;
  // 一邊是中文、一邊是英文時無法比對，視為相同（避免誤報）。
  const cjk = (s: string) => /[一-鿿]/.test(s);
  if (cjk(x) !== cjk(y)) return true;
  return x.includes(y) || y.includes(x);
}

/** 由城市段（依順序的晚數）與第一晚日期推算各段的日期範圍。 */
export function staysOf(startDate: string, segments: { name: string; nights: number }[]): StayRange[] {
  let cursor = startDate;
  return segments.map((s) => {
    const range = { name: s.name, start: cursor, end: addDays(cursor, s.nights) };
    cursor = range.end;
    return range;
  });
}
