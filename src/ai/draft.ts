import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places, tripDrafts, tripDraftVersions, wishItems } from "@/db/schema";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace, timezoneAt } from "@/places/service";
import { guessTripTimezone, isValidTimezone } from "@/places/timezones";
import { addItem, createTrip, getTripView, TripRuleError, updateSegment } from "@/trip/core";

import { type DraftContent, draftContentSchema, type DraftModel, type DraftOutput } from "./draft-model";
import { chargeAi } from "./quota";
import { AiUnavailableError } from "./skeleton-model";

// 行程草案：建立行程前，AI 依條件提出旅遊期間、城市與晚數、推薦景點；
// 使用者可以勾選、增減，或用一句話請 AI 修改（每次修改留一個版本，可以回到先前的版本）。
// 草案確定後建立行程：城市成為城市段，勾選的景點放進「未排入」。

export const DRAFT_INSTRUCTIONS = `你是一位資深的自助旅行規劃顧問，替一個喜歡慢步調、深度旅行的台灣家庭擬定旅行草案。

草案包含：
- 建議的旅遊期間（出發日與總晚數）與理由（季節、天氣、節慶、人潮）。使用者給了固定日期就照用；給了可出發的期間就在期間內挑最好的一段。
- 依旅行順序的城市與晚數。城市段的定義是「換住宿」，可當日來回的地方寫進所屬城市。各城市晚數加總必須等於總晚數。除非使用者要求，一個城市至少住兩晚，避免頻繁換住宿。
- 每個城市的理由（兩三句），以及從上一個城市過來的交通方式與大約時間（不要編造班次或精確時刻；第一個城市為 null）。
- 每個城市推薦 6 到 10 個地方（景點、餐廳、市場、體驗、可當日來回的周邊），各附一句推薦理由。

所有文字用繁體中文（台灣用語），地名用台灣常見譯名，必要時括號附當地名稱。

修改草案時：
- 依使用者的指示修改，其餘部分盡量維持不變。
- 使用者自己加的景點要保留；使用者取消勾選的景點，除非指示要求，否則不要再推薦。
- 回傳修改後完整的草案。`;

const isoDate = z.iso.date();

export const draftInputSchema = z.object({
  destination: z.string().trim().min(1, "請輸入想去的地方").max(200),
  dates: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("fixed"), startDate: isoDate, nights: z.number().int().min(1).max(90) }),
    z
      .object({
        mode: z.literal("flexible"),
        from: isoDate,
        to: isoDate,
        nightsMin: z.number().int().min(1).max(90),
        nightsMax: z.number().int().min(1).max(90),
      })
      .refine((d) => d.from <= d.to && d.nightsMin <= d.nightsMax, { message: "日期或天數範圍不正確" }),
  ]),
  travelers: z.string().trim().max(200).optional(),
  preferences: z.string().trim().max(1000).optional(),
  useWishes: z.boolean().optional(),
});
export type DraftInput = z.infer<typeof draftInputSchema>;

export type DraftDeps = { model: DraftModel | null; places: PlacesProvider | null; now?: () => Date };

type User = Extract<Actor, { kind: "user" }>;

function requireUser(actor: Actor): User {
  if (actor.kind !== "user") throw new PermissionError("請先登入");
  return actor;
}

const addDays = (date: string, days: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** 檢查 AI 的草案是否符合條件；回傳問題清單。 */
export function checkDraft(output: DraftOutput, input: DraftInput) {
  const problems: string[] = [];
  const cities = output.cities;
  if (cities.length === 0) problems.push("至少要有一個城市");
  if (cities.length > 12) problems.push("城市太多（最多 12 個）");
  const names = cities.map((c) => c.city.trim());
  if (names.some((n) => !n)) problems.push("城市名稱不可為空");
  if (new Set(names).size !== names.length) problems.push("同一個城市不可出現兩次，請合併");
  for (const c of cities) {
    if (!Number.isInteger(c.nights) || c.nights < 1) problems.push(`${c.city} 的晚數必須是 1 以上的整數`);
    if (!c.reason.trim()) problems.push(`${c.city} 缺少理由`);
    if (c.sights.length > 15) problems.push(`${c.city} 推薦的地方太多（最多 15 個）`);
  }
  const sum = cities.reduce((acc, c) => acc + c.nights, 0);
  if (output.period.nights !== sum) problems.push(`總晚數 ${output.period.nights} 與各城市加總 ${sum} 不符`);
  if (!isoDate.safeParse(output.period.startDate).success) problems.push("出發日格式必須是 YYYY-MM-DD");
  else if (input.dates.mode === "fixed") {
    if (output.period.startDate !== input.dates.startDate) problems.push(`出發日必須是 ${input.dates.startDate}`);
    if (sum !== input.dates.nights) problems.push(`總晚數必須是 ${input.dates.nights}`);
  } else {
    const { from, to, nightsMin, nightsMax } = input.dates;
    if (output.period.startDate < from) problems.push(`出發日不可早於 ${from}`);
    if (addDays(output.period.startDate, sum) > to) problems.push(`回程不可晚於 ${to}`);
    if (sum < nightsMin || sum > nightsMax) problems.push(`總晚數必須在 ${nightsMin} 到 ${nightsMax} 晚之間`);
  }
  if (!output.period.reason.trim()) problems.push("缺少旅遊期間的理由");
  return problems;
}

function describeInput(input: DraftInput, wishes: string[]) {
  const lines = [`想去的地方：${input.destination}`];
  if (input.dates.mode === "fixed") {
    lines.push(`日期固定：${input.dates.startDate} 出發，共 ${input.dates.nights} 晚（出發日與總晚數不可改）`);
  } else {
    lines.push(
      `可出發期間：${input.dates.from} 到 ${input.dates.to}（回程不可晚於 ${input.dates.to}），總晚數 ${input.dates.nightsMin} 到 ${input.dates.nightsMax} 晚`,
    );
  }
  if (input.travelers) lines.push(`同行者：${input.travelers}`);
  if (input.preferences) lines.push(`偏好與限制：${input.preferences}`);
  if (wishes.length) lines.push(`願望清單裡想去的地方（相關的請納入）：${wishes.join("、")}`);
  return lines.join("\n");
}

/** 把 AI 的草案轉成存檔格式；先前取消勾選的景點維持取消，使用者自己加的景點保留。 */
export function toContent(output: DraftOutput, previous?: DraftContent): DraftContent {
  const prevCity = (name: string) => previous?.cities.find((c) => c.city === name);
  return {
    title: output.title.trim(),
    summary: output.summary.trim(),
    period: { startDate: output.period.startDate, nights: output.period.nights, reason: output.period.reason.trim() },
    cities: output.cities.map((c) => {
      const before = prevCity(c.city.trim());
      const sights: DraftContent["cities"][number]["sights"] = c.sights
        .filter((s) => s.name.trim())
        .map((s) => {
          const old = before?.sights.find((o) => o.name === s.name.trim());
          return { name: s.name.trim(), why: s.why.trim(), selected: old ? old.selected : true, addedBy: old?.addedBy ?? "ai" };
        });
      for (const mine of before?.sights.filter((s) => s.addedBy === "user") ?? []) {
        if (!sights.some((s) => s.name === mine.name)) sights.push(mine);
      }
      return {
        city: c.city.trim(),
        nights: c.nights,
        reason: c.reason.trim(),
        arrival: c.arrival ? { mode: c.arrival.mode, note: c.arrival.note.trim() } : null,
        sights,
      };
    }),
  };
}

async function askModel(db: Db, deps: DraftDeps, user: User, input: DraftInput, request: string) {
  if (!deps.model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());
  await chargeAi(db, user.userId, null, now());
  let output = await deps.model.propose({ instructions: DRAFT_INSTRUCTIONS, request });
  let problems = checkDraft(output, input);
  if (problems.length) {
    await chargeAi(db, user.userId, null, now());
    output = await deps.model.propose({
      instructions: DRAFT_INSTRUCTIONS,
      request: `${request}\n\n上一次的草案有這些問題，請修正後重新給一次完整的草案：\n${problems.map((p) => `- ${p}`).join("\n")}`,
    });
    problems = checkDraft(output, input);
    if (problems.length) throw new AiUnavailableError(`AI 的草案仍不符合條件（${problems[0]}），請再試一次`);
  }
  return output;
}

async function draftOf(db: Db, actor: Actor, draftId: string) {
  const user = requireUser(actor);
  if (!z.uuid().safeParse(draftId).success) throw new PermissionError("找不到這份草案");
  const [row] = await db.select().from(tripDrafts).where(eq(tripDrafts.id, draftId));
  // 不存在與不是自己的草案回應相同，不透露草案是否存在。
  if (!row || row.userId !== user.userId) throw new PermissionError("找不到這份草案");
  return { user, row, input: draftInputSchema.parse(row.input), content: draftContentSchema.parse(row.content) };
}

/** 依條件請 AI 擬第一版草案。 */
export async function startDraft(db: Db, deps: DraftDeps, actor: Actor, rawInput: unknown) {
  const user = requireUser(actor);
  const parsed = draftInputSchema.safeParse(rawInput);
  if (!parsed.success) throw new TripRuleError(parsed.error.issues[0]?.message ?? "條件格式不正確");
  const input = parsed.data;
  const wishes = input.useWishes
    ? (
        await db
          .select({ rawInput: wishItems.rawInput, placeName: places.name })
          .from(wishItems)
          .leftJoin(places, eq(places.id, wishItems.placeId))
          .where(and(eq(wishItems.userId, user.userId), eq(wishItems.status, "open")))
          .limit(30)
      ).map((w) => w.placeName ?? w.rawInput)
    : [];
  const output = await askModel(db, deps, user, input, describeInput(input, wishes));
  const content = toContent(output);
  const [row] = await db.insert(tripDrafts).values({ userId: user.userId, input, content }).returning({ id: tripDrafts.id });
  await db.insert(tripDraftVersions).values({ draftId: row.id, version: 1, content });
  return row.id;
}

/** 用一句話請 AI 修改草案；修改後的內容成為新版本。 */
export async function reviseDraft(db: Db, deps: DraftDeps, actor: Actor, draftId: string, instruction: string) {
  const { user, row, input, content } = await draftOf(db, actor, draftId);
  if (row.tripId) throw new TripRuleError("這份草案已經建立行程了");
  const text = instruction.trim().slice(0, 1000);
  if (!text) throw new TripRuleError("請說明想怎麼改");
  const request = `${describeInput(input, [])}\n\n目前的草案（JSON；selected 為 false 的景點是使用者取消勾選的，addedBy 為 user 的是使用者自己加的）：\n${JSON.stringify(content)}\n\n使用者想這樣修改：${text}`;
  const output = await askModel(db, deps, user, input, request);
  const next = toContent(output, content);
  const [latest] = await db
    .select({ version: tripDraftVersions.version })
    .from(tripDraftVersions)
    .where(eq(tripDraftVersions.draftId, draftId))
    .orderBy(desc(tripDraftVersions.version))
    .limit(1);
  await db.insert(tripDraftVersions).values({ draftId, version: (latest?.version ?? 0) + 1, instruction: text, content: next });
  await db.update(tripDrafts).set({ content: next, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
}

/** 使用者自己修改草案（勾選、增減景點與城市、調整晚數與出發日）；總晚數依城市晚數重算。 */
export async function editDraft(db: Db, actor: Actor, draftId: string, rawContent: unknown) {
  const { row } = await draftOf(db, actor, draftId);
  if (row.tripId) throw new TripRuleError("這份草案已經建立行程了");
  const parsed = draftContentSchema.safeParse(rawContent);
  if (!parsed.success) throw new TripRuleError("草案內容格式不正確");
  const content = parsed.data;
  if (content.cities.length === 0) throw new TripRuleError("至少要有一個城市");
  content.period.nights = content.cities.reduce((acc, c) => acc + c.nights, 0);
  await db.update(tripDrafts).set({ content, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
}

/** 回到先前某個 AI 版本。 */
export async function revertDraft(db: Db, actor: Actor, draftId: string, version: number) {
  const { row } = await draftOf(db, actor, draftId);
  if (row.tripId) throw new TripRuleError("這份草案已經建立行程了");
  const [target] = await db
    .select()
    .from(tripDraftVersions)
    .where(and(eq(tripDraftVersions.draftId, draftId), eq(tripDraftVersions.version, version)));
  if (!target) throw new TripRuleError("找不到這個版本");
  await db.update(tripDrafts).set({ content: target.content, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
}

export async function getDraft(db: Db, actor: Actor, draftId: string) {
  const { row, input, content } = await draftOf(db, actor, draftId);
  const versions = await db
    .select({ version: tripDraftVersions.version, instruction: tripDraftVersions.instruction, createdAt: tripDraftVersions.createdAt })
    .from(tripDraftVersions)
    .where(eq(tripDraftVersions.draftId, draftId))
    .orderBy(asc(tripDraftVersions.version));
  return { id: row.id, tripId: row.tripId, input, content, versions };
}

export type DraftView = Awaited<ReturnType<typeof getDraft>>;

/**
 * 依草案建立行程：城市經地點服務對應並成為城市段（附理由與交通），
 * 勾選的景點經地點服務對應後放進「未排入」。回傳行程識別碼。
 */
export async function createTripFromDraft(db: Db, deps: Pick<DraftDeps, "places">, actor: Actor, draftId: string) {
  const { user, row, content } = await draftOf(db, actor, draftId);
  if (row.tripId) return row.tripId;
  if (content.cities.length === 0) throw new TripRuleError("至少要有一個城市");

  const cities = [];
  for (const city of content.cities) {
    const result = await resolvePlace(db, { provider: deps.places }, { input: city.city, name: city.city, kind: "city", tripId: null, userId: user.userId });
    cities.push({ ...city, placeId: result.placeId, location: result.location });
  }
  const fromCoordinates = cities.find((c) => c.location)?.location;
  const timezone = (fromCoordinates && timezoneAt(fromCoordinates)) ?? guessTripTimezone(cities.map((c) => c.city))?.timezone;
  if (!timezone || !isValidTimezone(timezone)) throw new TripRuleError("無法判斷目的地時區，請改用一般方式建立行程");

  const tripId = await createTrip(db, user.userId, {
    title: content.title || "新的旅程",
    subtitle: undefined,
    theme: content.summary.slice(0, 200) || undefined,
    startDate: content.period.startDate,
    timezone,
    segments: cities.map((c) => ({ cityPlaceId: c.placeId, nights: c.nights })),
  });
  // 先記下行程，避免後續步驟失敗時重送又建一趟。
  await db.update(tripDrafts).set({ tripId, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
  const view = await getTripView(db, tripId);
  for (const [index, city] of cities.entries()) {
    await updateSegment(db, tripId, user.userId, view.segments[index].id, {
      suggestionReason: city.reason || null,
      arrival: index > 0 && city.arrival ? { legs: [{ mode: city.arrival.mode }], ...(city.arrival.note ? { note: city.arrival.note } : {}) } : null,
    });
    for (const sight of city.sights.filter((s) => s.selected)) {
      const place = await resolvePlace(
        db,
        { provider: deps.places },
        { input: `${sight.name} ${city.city}`, name: sight.name, kind: "sight", tripId, userId: user.userId, near: city.location },
      );
      await addItem(db, tripId, user.userId, {
        kind: "sight",
        title: sight.name,
        description: [`${city.city}`, sight.why].filter(Boolean).join("・") || undefined,
        placeId: place.placeId,
        source: sight.addedBy === "user" ? "user" : "ai",
      });
    }
  }
  return tripId;
}

/** 自己尚未建立行程的草案（最近的在前）。 */
export async function listOpenDrafts(db: Db, actor: Actor) {
  const user = requireUser(actor);
  const rows = await db
    .select({ id: tripDrafts.id, content: tripDrafts.content, updatedAt: tripDrafts.updatedAt })
    .from(tripDrafts)
    .where(and(eq(tripDrafts.userId, user.userId), isNull(tripDrafts.tripId)))
    .orderBy(desc(tripDrafts.updatedAt))
    .limit(10);
  return rows.flatMap((row) => {
    const parsed = draftContentSchema.safeParse(row.content);
    return parsed.success ? [{ id: row.id, title: parsed.data.title, period: parsed.data.period, cities: parsed.data.cities.map((c) => c.city), updatedAt: row.updatedAt }] : [];
  });
}
