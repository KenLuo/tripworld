import { randomUUID } from "node:crypto";

import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { aiCalls, places, tripDrafts, tripDraftVersions, wishItems } from "@/db/schema";
import { airportLabel, DEFAULT_AIRPORT } from "@/places/airports";
import { fillCityNames } from "@/places/cities";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace, timezoneAt } from "@/places/service";
import { englishCityName, guessTripTimezone, isValidTimezone } from "@/places/timezones";
import { addItem, createTrip, getTripView, TripRuleError, updateSegment } from "@/trip/core";
import {
  type Arrangement,
  arrangementConflicts,
  arrangementSchema,
  cleanArrangement,
  describeArrangement,
  type DraftArrangement,
  parseArrangementList,
  sortArrangements,
  staysOf,
} from "@/bookings/arrangement";
import { recordArrangement } from "@/bookings/bookings";

import { type DraftContent, draftContentSchema, type DraftModel, type DraftOutput } from "./draft-model";
import { AiUnavailableError } from "./claude";
import { draftDates } from "./draft-dates";
import { applyAnswer, askNext, describeInterview, type InterviewAnswer, type InterviewDeps, type InterviewRound, interviewState, parseInterview } from "./interview";
import { chargeAi } from "./quota";
import { attachCalls, type CallContext, runModel, usageByDraft } from "./usage";

export { draftDates };

// 行程草案：建立行程前，AI 依條件提出往返日期、城市與晚數、推薦景點；
// 使用者可以勾選、增減，或用一句話請 AI 修改（每次修改留一個版本，可以回到先前的版本）。
// 草案確定後建立行程：城市成為城市段，勾選的景點放進「未排入」。

export const DRAFT_INSTRUCTIONS = `你是一位資深的自助旅行規劃顧問，替一個喜歡慢步調、深度旅行的台灣家庭擬定旅行草案。

草案包含：
- 往返日期：從出發地機場出發的日期、抵達第一個城市的日期、搭回程的日期、回到出發地的日期。長途航班常要隔天才抵達（例如台灣飛歐洲多半隔天早上到），回程也常隔天才回到家；請依實際的航程判斷，並寫出去程與回程的大致方式與時間（例如「經伊斯坦堡轉機，約 17 小時」）。不要編造航班號碼或精確時刻。
- 旅遊期間的理由（季節、天氣、節慶、人潮）。使用者給了固定的出發日與回到家日就照用；給了可以出發的期間就在期間內挑最好的一段。
- 依旅行順序的城市與晚數。第一晚是抵達日，最後一晚的隔天是搭回程的日子，所以總晚數等於搭回程日減抵達日。城市段的定義是「換住宿」，可當日來回的地方寫進所屬城市。除非使用者要求，一個城市至少住兩晚，避免頻繁換住宿。
- 每個城市的中文名稱、當地文字名稱、英文名稱、理由（兩三句），以及從上一個城市過來的交通方式與大約時間（第一個城市為 null）。
- 每個城市推薦 6 到 10 個地方（景點、餐廳、市場、體驗、可當日來回的周邊），各附一句推薦理由。

所有文字用繁體中文（台灣用語），地名用台灣常見譯名，必要時括號附當地名稱。

已確定的安排（機票、住宿、門票、交通票）是使用者已經訂好的，一律不可更動：
- 有去程與回程航班時，出發日、抵達日、搭回程日、回到家日以航班為準，優先於其他日期條件；去程與回程的說明依航班寫。
- 住宿的入住到退房必須落在同一個城市的日期內，那個城市就是住宿所在的城市；城市順序與晚數要配合。
- 門票與交通票的日期，必須在對應的城市（或移動當天）。
- 每一筆安排都要在 arrangementPlans 寫出當天怎麼銜接：依確定的時刻，航班抵達後怎麼到市區、要幾點出發去機場或車站、交通方式與大約時間。這些時間是由確定的時刻推算的，可以寫鐘點；其他地方不要編造精確時刻。
- 使用者回答過的提問代表他們的決定，請照著安排。

修改草案時：
- 依使用者的指示修改，其餘部分盡量維持不變。
- 使用者自己加的景點要保留；使用者取消勾選的景點，除非指示要求，否則不要再推薦。
- 回傳修改後完整的草案。`;

const isoDate = z.iso.date();

// 早期的草案條件是「抵達日＋晚數」，讀取時換成「離家日＋回到家日」。
const legacyDates = (value: unknown) => {
  if (!value || typeof value !== "object") return value;
  const d = value as Record<string, unknown>;
  if (d.mode === "fixed" && typeof d.startDate === "string" && typeof d.nights === "number") {
    return { mode: "fixed", departDate: d.startDate, homeDate: addDays(d.startDate, d.nights) };
  }
  if (d.mode === "flexible" && typeof d.nightsMin === "number" && typeof d.nightsMax === "number") {
    return { mode: "flexible", from: d.from, to: d.to, daysMin: d.nightsMin + 1, daysMax: d.nightsMax + 1 };
  }
  return value;
};

export const draftInputSchema = z.object({
  destination: z.string().trim().min(1, "請輸入想去的地方").max(200),
  originAirport: z.string().trim().regex(/^[A-Za-z]{3}$/, "請選擇出發地機場").transform((v) => v.toUpperCase()).default(DEFAULT_AIRPORT),
  dates: z.preprocess(
    legacyDates,
    z.discriminatedUnion("mode", [
      z
        .object({ mode: z.literal("fixed"), departDate: isoDate, homeDate: isoDate })
        .refine((d) => d.departDate < d.homeDate && daysBetween(d.departDate, d.homeDate) <= 120, { message: "回到家的日期要晚於出發日" }),
      z
        .object({
          mode: z.literal("flexible"),
          from: isoDate,
          to: isoDate,
          daysMin: z.number().int().min(2).max(120),
          daysMax: z.number().int().min(2).max(120),
        })
        .refine((d) => d.from < d.to && d.daysMin <= d.daysMax, { message: "日期或天數範圍不正確" }),
    ]),
  ),
  travelers: z.string().trim().max(200).optional(),
  preferences: z.string().trim().max(1000).optional(),
  useWishes: z.boolean().optional(),
});
export type DraftInput = z.infer<typeof draftInputSchema>;
export type DraftInputValues = z.input<typeof draftInputSchema>;

export type DraftDeps = { model: DraftModel | null; places: PlacesProvider | null; now?: () => Date };

type User = Extract<Actor, { kind: "user" }>;

function requireUser(actor: Actor): User {
  if (actor.kind !== "user") throw new PermissionError("請先登入");
  return actor;
}

function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** 檢查 AI 的草案是否符合條件；回傳問題清單。 */
export function checkDraft(output: DraftOutput, input: DraftInput, arrangements: Arrangement[] = []) {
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
    if (!c.englishName.trim()) problems.push(`${c.city} 缺少英文名稱`);
    if (c.sights.length > 15) problems.push(`${c.city} 推薦的地方太多（最多 15 個）`);
  }
  const sum = cities.reduce((acc, c) => acc + c.nights, 0);
  const p = output.period;
  if (p.nights !== sum) problems.push(`總晚數 ${p.nights} 與各城市加總 ${sum} 不符`);
  const dates = [p.departDate, p.arriveDate, p.returnDate, p.homeDate];
  if (dates.some((d) => !isoDate.safeParse(d).success)) {
    problems.push("日期格式必須是 YYYY-MM-DD");
    return problems;
  }
  const outbound = daysBetween(p.departDate, p.arriveDate);
  const inbound = daysBetween(p.returnDate, p.homeDate);
  if (outbound < 0 || outbound > 3) problems.push("抵達日必須在出發日當天到 3 天內");
  if (inbound < 0 || inbound > 3) problems.push("回到家日必須在搭回程當天到 3 天內");
  if (daysBetween(p.arriveDate, p.returnDate) !== sum) problems.push(`搭回程日減抵達日必須等於總晚數 ${sum}`);
  if (arrangements.length) {
    const stays = staysOf(p.arriveDate, cities.map((c) => ({ name: c.city, nights: c.nights })));
    problems.push(...arrangementConflicts(arrangements, { departDate: p.departDate, homeDate: p.homeDate, stays }));
    const planned = new Set(output.arrangementPlans.map((a) => a.index));
    const missing = arrangements.map((_, i) => i).filter((i) => !planned.has(i));
    if (missing.length) problems.push(`arrangementPlans 缺少已確定安排 ${missing.map((i) => `#${i}`).join("、")} 的銜接方式`);
  }
  const hasFlights = arrangements.some((a) => a.kind === "flight");
  if (input.dates.mode === "fixed" && !hasFlights) {
    if (p.departDate !== input.dates.departDate) problems.push(`出發日必須是 ${input.dates.departDate}`);
    if (p.homeDate !== input.dates.homeDate) problems.push(`回到家日必須是 ${input.dates.homeDate}`);
  } else if (input.dates.mode === "flexible" && !hasFlights) {
    const { from, to, daysMin, daysMax } = input.dates;
    const days = daysBetween(p.departDate, p.homeDate) + 1;
    if (p.departDate < from) problems.push(`出發日不可早於 ${from}`);
    if (p.homeDate > to) problems.push(`回到家日不可晚於 ${to}`);
    if (days < daysMin || days > daysMax) problems.push(`從出發到回到家要在 ${daysMin} 到 ${daysMax} 天之間`);
  }
  if (!p.reason.trim()) problems.push("缺少旅遊期間的理由");
  return problems;
}

type Background = { wishes: string[]; arrangements: Arrangement[]; interview: InterviewRound[] };

function describeInput(input: DraftInput, background: Background) {
  const { wishes } = background;
  const lines = [`想去的地方：${input.destination}`, `出發地：${airportLabel(input.originAirport)}，往返都經這個機場`];
  if (input.dates.mode === "fixed") {
    lines.push(`日期固定：${input.dates.departDate} 從出發地出發，${input.dates.homeDate} 回到出發地（這兩個日期不可改）`);
  } else {
    lines.push(
      `可以出發的期間：${input.dates.from} 之後出發，${input.dates.to} 之前回到出發地；從出發到回到家共 ${input.dates.daysMin} 到 ${input.dates.daysMax} 天`,
    );
  }
  if (input.travelers) lines.push(`同行者：${input.travelers}`);
  if (input.preferences) lines.push(`偏好與限制：${input.preferences}`);
  if (wishes.length) lines.push(`願望清單裡想去的地方（相關的請納入）：${wishes.join("、")}`);
  if (background.arrangements.length) {
    lines.push("", "已確定的安排（不可更動；#編號用於 arrangementPlans 的 index）：");
    background.arrangements.forEach((a, i) => lines.push(`#${i} ${describeArrangement(a)}${a.note ? `（備註：${a.note}）` : ""}`));
  }
  const answers = describeInterview(background.interview);
  if (answers) lines.push("", "規劃前的提問與使用者的回答：", answers);
  return lines.join("\n");
}

/** 把 AI 的草案轉成存檔格式；先前取消勾選的景點維持取消，使用者自己加的景點保留。 */
export function toContent(output: DraftOutput, previous?: DraftContent | null, arrangements: { id: string }[] = []): DraftContent {
  const prevCity = (name: string) => previous?.cities.find((c) => c.city === name);
  const p = output.period;
  return {
    title: output.title.trim(),
    summary: output.summary.trim(),
    period: {
      startDate: p.arriveDate,
      nights: p.nights,
      reason: p.reason.trim(),
      arriveOffset: Math.min(3, Math.max(0, daysBetween(p.departDate, p.arriveDate))),
      homeOffset: Math.min(3, Math.max(0, daysBetween(p.returnDate, p.homeDate))),
      outboundNote: p.outboundNote.trim(),
      returnNote: p.returnNote.trim(),
    },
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
        localName: c.localName.trim(),
        englishName: c.englishName.trim(),
        nights: c.nights,
        reason: c.reason.trim(),
        arrival: c.arrival ? { mode: c.arrival.mode, note: c.arrival.note.trim() } : null,
        sights,
      };
    }),
    arrangementPlans: output.arrangementPlans.flatMap((a) => {
      const target = arrangements[a.index];
      return target && a.plan.trim() ? [{ arrangementId: target.id, plan: a.plan.trim() }] : [];
    }),
  };
}

async function askModel(db: Db, deps: DraftDeps, context: CallContext, input: DraftInput, request: string, arrangements: Arrangement[]) {
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());
  const callIds: (string | null)[] = [];
  await chargeAi(db, context.userId, null, now());
  let result = await runModel(db, context, () => model.propose({ instructions: DRAFT_INSTRUCTIONS, request }));
  callIds.push(result.callId);
  let problems = checkDraft(result.output, input, arrangements);
  if (problems.length) {
    await chargeAi(db, context.userId, null, now());
    result = await runModel(db, context, () =>
      model.propose({
        instructions: DRAFT_INSTRUCTIONS,
        request: `${request}\n\n上一次的草案有這些問題，請修正後重新給一次完整的草案：\n${problems.map((p) => `- ${p}`).join("\n")}`,
      }),
    );
    callIds.push(result.callId);
    problems = checkDraft(result.output, input, arrangements);
    if (problems.length) throw new AiUnavailableError(`AI 的草案仍不符合條件（${problems[0]}），請再試一次`);
  }
  return { output: result.output, callIds };
}

async function draftOf(db: Db, actor: Actor, draftId: string) {
  const user = requireUser(actor);
  if (!z.uuid().safeParse(draftId).success) throw new PermissionError("找不到這份草案");
  const [row] = await db.select().from(tripDrafts).where(eq(tripDrafts.id, draftId));
  // 不存在與不是自己的草案回應相同，不透露草案是否存在。
  if (!row || row.userId !== user.userId) throw new PermissionError("找不到這份草案");
  return {
    user,
    row,
    input: draftInputSchema.parse(row.input),
    content: row.content == null ? null : draftContentSchema.parse(row.content),
    arrangements: parseArrangementList(row.arrangements),
    interview: parseInterview(row.interview),
  };
}

/** 規劃用的安排：只用使用者核對過的，依日期排序。 */
function reviewedArrangements(list: DraftArrangement[]) {
  return sortArrangements(list.filter((a) => a.reviewed));
}

async function wishesFor(db: Db, userId: string, input: DraftInput) {
  if (!input.useWishes) return [];
  const rows = await db
    .select({ rawInput: wishItems.rawInput, placeName: places.name })
    .from(wishItems)
    .leftJoin(places, eq(places.id, wishItems.placeId))
    .where(and(eq(wishItems.userId, userId), eq(wishItems.status, "open")))
    .limit(30);
  return rows.map((w) => w.placeName ?? w.rawInput);
}

/** 建立一份準備中的草案（還沒請 AI 擬）：接著可以填已確定的安排、回答提問，再請 AI 擬第一版。 */
export async function createDraftShell(db: Db, actor: Actor, rawInput: unknown) {
  const user = requireUser(actor);
  const parsed = draftInputSchema.safeParse(rawInput);
  if (!parsed.success) throw new TripRuleError(parsed.error.issues[0]?.message ?? "條件格式不正確");
  const [row] = await db.insert(tripDrafts).values({ userId: user.userId, input: parsed.data, content: null }).returning({ id: tripDrafts.id });
  return row.id;
}

/** 修改準備中草案的條件（目的地、日期、同行者、偏好）。 */
export async function updateDraftInput(db: Db, actor: Actor, draftId: string, rawInput: unknown) {
  const { row } = await draftOf(db, actor, draftId);
  if (row.tripId) throw new TripRuleError("這份草案已經建立行程了");
  const parsed = draftInputSchema.safeParse(rawInput);
  if (!parsed.success) throw new TripRuleError(parsed.error.issues[0]?.message ?? "條件格式不正確");
  await db.update(tripDrafts).set({ input: parsed.data, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
}

/** 依條件、已確定的安排與提問的回答，請 AI 擬第一版草案。 */
export async function generateDraft(db: Db, deps: DraftDeps, actor: Actor, draftId: string) {
  const { user, row, input, content, arrangements, interview } = await draftOf(db, actor, draftId);
  if (row.tripId) throw new TripRuleError("這份草案已經建立行程了");
  if (content) throw new TripRuleError("草案已經擬好了，請用一句話請 AI 修改");
  const fixed = reviewedArrangements(arrangements);
  const background = { wishes: await wishesFor(db, user.userId, input), arrangements: fixed, interview };
  const { output, callIds } = await askModel(db, deps, { userId: user.userId, tripId: null, draftId, feature: "draft" }, input, describeInput(input, background), fixed);
  const next = toContent(output, null, fixed);
  await db.insert(tripDraftVersions).values({ draftId, version: 1, content: next });
  await attachCalls(db, callIds, { draftId, draftVersion: 1 });
  await db.update(tripDrafts).set({ content: next, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
}

/** 依條件直接請 AI 擬第一版草案（不填已確定的安排、不經提問）。 */
export async function startDraft(db: Db, deps: DraftDeps, actor: Actor, rawInput: unknown) {
  const draftId = await createDraftShell(db, actor, rawInput);
  await generateDraft(db, deps, actor, draftId);
  return draftId;
}

/** 用一句話請 AI 修改草案；修改後的內容成為新版本。 */
export async function reviseDraft(db: Db, deps: DraftDeps, actor: Actor, draftId: string, instruction: string) {
  const { user, row, input, content, arrangements, interview } = await draftOf(db, actor, draftId);
  if (row.tripId) throw new TripRuleError("這份草案已經建立行程了");
  if (!content) throw new TripRuleError("請先請 AI 擬第一版草案");
  const text = instruction.trim().slice(0, 1000);
  if (!text) throw new TripRuleError("請說明想怎麼改");
  const dates = draftDates(content.period);
  const fixed = reviewedArrangements(arrangements);
  const request = `${describeInput(input, { wishes: [], arrangements: fixed, interview })}\n\n目前的草案（JSON；selected 為 false 的景點是使用者取消勾選的，addedBy 為 user 的是使用者自己加的）：\n${JSON.stringify({ ...content, dates })}\n\n使用者想這樣修改：${text}`;
  const { output, callIds } = await askModel(db, deps, { userId: user.userId, tripId: null, draftId, feature: "draft_revise" }, input, request, fixed);
  const next = toContent(output, content, fixed);
  const [latest] = await db
    .select({ version: tripDraftVersions.version })
    .from(tripDraftVersions)
    .where(eq(tripDraftVersions.draftId, draftId))
    .orderBy(desc(tripDraftVersions.version))
    .limit(1);
  const version = (latest?.version ?? 0) + 1;
  await db.insert(tripDraftVersions).values({ draftId, version, instruction: text, content: next });
  await attachCalls(db, callIds, { draftId, draftVersion: version });
  await db.update(tripDrafts).set({ content: next, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
}

/** 使用者自己修改草案（勾選、增減景點與城市、調整晚數與出發日）；總晚數依城市晚數重算。 */
export async function editDraft(db: Db, actor: Actor, draftId: string, rawContent: unknown) {
  const { row, content: current } = await draftOf(db, actor, draftId);
  if (row.tripId) throw new TripRuleError("這份草案已經建立行程了");
  if (!current) throw new TripRuleError("請先請 AI 擬第一版草案");
  const parsed = draftContentSchema.safeParse(rawContent);
  if (!parsed.success) throw new TripRuleError("草案內容格式不正確");
  const content = parsed.data;
  if (content.cities.length === 0) throw new TripRuleError("至少要有一個城市");
  content.period.nights = content.cities.reduce((acc, c) => acc + c.nights, 0);
  // 使用者沒填英文名稱的新城市，試著從對照表補上。
  for (const city of content.cities) if (!city.englishName) city.englishName = englishCityName(city.city) ?? "";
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
  const { row, input, content, arrangements, interview } = await draftOf(db, actor, draftId);
  const usage = await usageByDraft(db, draftId);
  const versions = await db
    .select({ version: tripDraftVersions.version, instruction: tripDraftVersions.instruction, createdAt: tripDraftVersions.createdAt })
    .from(tripDraftVersions)
    .where(eq(tripDraftVersions.draftId, draftId))
    .orderBy(asc(tripDraftVersions.version));
  return {
    id: row.id,
    tripId: row.tripId,
    input,
    content,
    arrangements: sortArrangements(arrangements),
    conflicts: content ? draftConflicts(content, arrangements) : [],
    interview,
    interviewState: interviewState(interview),
    versions: versions.map((v) => ({ ...v, usage: usage.byVersion.get(v.version) ?? null })),
    usage: usage.total,
  };
}

export type DraftView = Awaited<ReturnType<typeof getDraft>>;

/**
 * 依草案建立行程：城市經地點服務對應並成為城市段（附理由與交通），
 * 勾選的景點經地點服務對應後放進「未排入」。回傳行程識別碼。
 */
export async function createTripFromDraft(db: Db, deps: Pick<DraftDeps, "places">, actor: Actor, draftId: string) {
  const { user, row, input, content, arrangements } = await draftOf(db, actor, draftId);
  if (row.tripId) return row.tripId;
  if (!content) throw new TripRuleError("請先請 AI 擬草案");
  if (content.cities.length === 0) throw new TripRuleError("至少要有一個城市");

  const cities = [];
  for (const city of content.cities) {
    const result = await resolvePlace(db, { provider: deps.places }, { input: city.city, name: city.city, kind: "city", tripId: null, userId: user.userId });
    await fillCityNames(db, result.placeId, { localName: city.localName, englishName: city.englishName || englishCityName(city.city) });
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
    travel: {
      originAirport: input.originAirport,
      arriveOffsetDays: content.period.arriveOffset,
      homeOffsetDays: content.period.homeOffset,
      outboundNote: content.period.outboundNote,
      returnNote: content.period.returnNote,
    },
  });
  // 先記下行程，避免後續步驟失敗時重送又建一趟；草案階段的 AI 用量併入這趟行程。
  await db.update(tripDrafts).set({ tripId, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
  await db.update(aiCalls).set({ tripId }).where(eq(aiCalls.draftId, draftId));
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
  // 已確定的安排成為訂位；核對過的在對應的日子產生項目，附上 AI 寫的銜接方式。
  for (const a of sortArrangements(arrangements)) {
    const { id, source, reviewed, ...fields } = a;
    const plan = content.arrangementPlans.find((p) => p.arrangementId === id)?.plan;
    await recordArrangement(db, { places: deps.places }, tripId, user.userId, fields, { source, reviewed, plan });
  }
  return tripId;
}

export type OpenDraft =
  | { id: string; preparing: true; destination: string; updatedAt: Date }
  | { id: string; preparing: false; title: string; period: DraftContent["period"]; cities: string[]; updatedAt: Date };

/** 自己尚未建立行程的草案（最近的在前），含還沒請 AI 擬的準備中草案。 */
export async function listOpenDrafts(db: Db, actor: Actor) {
  const user = requireUser(actor);
  const rows = await db
    .select({ id: tripDrafts.id, input: tripDrafts.input, content: tripDrafts.content, updatedAt: tripDrafts.updatedAt })
    .from(tripDrafts)
    .where(and(eq(tripDrafts.userId, user.userId), isNull(tripDrafts.tripId)))
    .orderBy(desc(tripDrafts.updatedAt))
    .limit(10);
  return rows.flatMap((row): OpenDraft[] => {
    if (row.content == null) {
      const input = draftInputSchema.safeParse(row.input);
      return input.success ? [{ id: row.id, preparing: true as const, destination: input.data.destination, updatedAt: row.updatedAt }] : [];
    }
    const parsed = draftContentSchema.safeParse(row.content);
    return parsed.success
      ? [{ id: row.id, preparing: false as const, title: parsed.data.title, period: parsed.data.period, cities: parsed.data.cities.map((c) => c.city), updatedAt: row.updatedAt }]
      : [];
  });
}

// ---------- 已確定的安排（草案階段） ----------

/** 草案目前的城市日期與已核對安排的衝突。 */
export function draftConflicts(content: DraftContent, arrangements: DraftArrangement[]) {
  const dates = draftDates(content.period);
  const stays = staysOf(content.period.startDate, content.cities.map((c) => ({ name: c.city, nights: c.nights })));
  return arrangementConflicts(reviewedArrangements(arrangements), { departDate: dates.departDate, homeDate: dates.homeDate, stays });
}

async function openDraft(db: Db, actor: Actor, draftId: string) {
  const draft = await draftOf(db, actor, draftId);
  if (draft.row.tripId) throw new TripRuleError("這份草案已經建立行程了，請到行程頁修改已確定的安排");
  return draft;
}

async function saveArrangements(db: Db, draftId: string, list: DraftArrangement[]) {
  if (list.length > 40) throw new TripRuleError("已確定的安排最多 40 筆");
  await db.update(tripDrafts).set({ arrangements: list, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
}

function parseArrangementInput(input: unknown): Arrangement {
  const parsed = arrangementSchema.safeParse(cleanArrangement((input ?? {}) as Record<string, unknown>));
  if (!parsed.success) throw new TripRuleError(parsed.error.issues[0]?.message ?? "安排的格式不正確");
  return parsed.data;
}

/** 新增安排：使用者自己填的視為已核對；確認信解析出來的要等使用者核對。回傳新增的識別碼。 */
export async function addDraftArrangements(db: Db, actor: Actor, draftId: string, inputs: unknown[], source: "user" | "parsed") {
  const { arrangements } = await openDraft(db, actor, draftId);
  const added = inputs.map((input) => ({ ...parseArrangementInput(input), id: randomUUID(), source, reviewed: source === "user" }));
  await saveArrangements(db, draftId, [...arrangements, ...added]);
  return added.map((a) => a.id);
}

/** 修改一筆安排；修改即代表使用者核對過。 */
export async function updateDraftArrangement(db: Db, actor: Actor, draftId: string, arrangementId: string, input: unknown) {
  const { arrangements } = await openDraft(db, actor, draftId);
  const current = arrangements.find((a) => a.id === arrangementId);
  if (!current) throw new TripRuleError("找不到這筆安排");
  const next = { ...parseArrangementInput(input), id: current.id, source: current.source, reviewed: true };
  await saveArrangements(db, draftId, arrangements.map((a) => (a.id === arrangementId ? next : a)));
}

/** 核對無誤。 */
export async function confirmDraftArrangement(db: Db, actor: Actor, draftId: string, arrangementId: string) {
  const { arrangements } = await openDraft(db, actor, draftId);
  if (!arrangements.some((a) => a.id === arrangementId)) throw new TripRuleError("找不到這筆安排");
  await saveArrangements(db, draftId, arrangements.map((a) => (a.id === arrangementId ? { ...a, reviewed: true } : a)));
}

export async function removeDraftArrangement(db: Db, actor: Actor, draftId: string, arrangementId: string) {
  const { arrangements } = await openDraft(db, actor, draftId);
  if (!arrangements.some((a) => a.id === arrangementId)) throw new TripRuleError("找不到這筆安排");
  await saveArrangements(db, draftId, arrangements.filter((a) => a.id !== arrangementId));
}

// ---------- 擬草案前的提問 ----------

/** 請 AI 出下一題（已有等待回答的題目就回傳它）；AI 認為不用再問時回傳 null。 */
export async function nextDraftQuestion(db: Db, deps: InterviewDeps, actor: Actor, draftId: string) {
  const { user, input, arrangements, interview } = await openDraft(db, actor, draftId);
  const background = describeInput(input, { wishes: await wishesFor(db, user.userId, input), arrangements: reviewedArrangements(arrangements), interview: [] });
  return askNext(db, deps, { userId: user.userId, draftId, background, rounds: interview });
}

/** 回答目前的題目；回傳回答後的狀態（是否到了每十輪的確認點）。 */
export async function answerDraftQuestion(db: Db, actor: Actor, draftId: string, answer: InterviewAnswer) {
  const { interview } = await openDraft(db, actor, draftId);
  const next = applyAnswer(interview, answer);
  await db.update(tripDrafts).set({ interview: next, updatedAt: new Date() }).where(eq(tripDrafts.id, draftId));
  return interviewState(next);
}

/** 確認草案屬於登入者且尚未建立行程（匯入確認信前檢查）。 */
export async function assertOpenDraft(db: Db, actor: Actor, draftId: string) {
  const { user } = await openDraft(db, actor, draftId);
  return user.userId;
}
