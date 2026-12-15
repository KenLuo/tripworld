import { eq } from "drizzle-orm";

import { type Actor, assertCanOnTrip } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { places } from "@/db/schema";
import { isShortMapsLink, parsePlaceInput } from "@/places/links";
import type { PlacesProvider } from "@/places/provider";
import { resolvePlace } from "@/places/service";
import { ProposalError } from "@/proposals/engine";
import { getTripView } from "@/trip/core";

import { AiUnavailableError } from "./claude";
import { assertSearchQuota, chargeAi } from "./quota";
import type { RecordAssistModel, RecordAssistOutput } from "./record-assist-model";
import { type CallContext, runModel } from "./usage";

// 旅途記錄的「AI 整理」（#122）：
// 1. 使用者在補記或項目的短文欄寫幾句話、或貼網址（官網、文章、Google 地圖），按「AI 整理」。
// 2. AI 讀網頁或文字（可網路搜尋），整理名稱、類型、地點、補充說明，與景點卡的基本欄位（一句話簡介、區域、官網）。
//    地點經地點服務取得識別碼，之後造訪紀錄（二訪、三訪）才算得到。
// 3. 這一步不寫入任何資料；結果回到畫面給使用者確認、修改，按確認才寫入：
//    項目經 src/trip/core.ts（addUnplannedItem、updateItem），景點卡只補空白欄位（fillTripPlace），不覆蓋已寫好的內容。
// 使用者的短文是旅途記錄本身，AI 不改寫。

export const RECORD_ASSIST_INSTRUCTIONS = `你是一位細心的旅行記錄助理，幫一個台灣家庭整理旅途中去過的地方，讓他們以後再來這個城市時有現成的資料。

使用者給的可能是一段短文（旅途中寫的心得）、任何網頁連結（官網、部落格文章），或 Google 地圖的分享連結。
- 是網頁連結時，先用 web_fetch 讀取那一頁，以頁面內容為準；讀不到再用網路搜尋。
- 是 Google 地圖連結且附有「指定位置」座標時，那就是使用者去的那一家（連鎖店請認明是這一家分店）。
- 是短文時，從文字和項目名稱判斷是哪個地方，必要時用網路搜尋確認。

規則：
- 查不到、沒把握的不要編造；不確定的欄位填 null。
- title 用繁體中文（台灣用語），連鎖店寫出分店名；kind 依地點性質選。
- place 寫可以在地圖上搜尋到的名稱（原文或英文名稱加城市），沒有特定地點時為 null。
- description 兩三句，補充這個地方是什麼、有什麼特色、下次來要注意什麼。不要重複使用者短文裡的心得，也不要寫營業時間、票價或精確時刻。
- blurb 是景點卡的一句話簡介；area 是所在區域；website 只填確定的官方網站。`;

export type RecordAssistDeps = { model: RecordAssistModel | null; places: PlacesProvider | null; now?: () => Date };

/** AI 整理的結果，給使用者確認後再寫入。 */
export type RecordAssistDraft = {
  title: string;
  kind: RecordAssistOutput["kind"];
  /** 地點識別碼：已查到或沿用項目原本的地點；沒有特定地點時為 null。 */
  placeId: string | null;
  placeName: string | null;
  description: string;
  card: { blurb: string; area: string; website: string };
  /** 地點服務的提示（例如先建為未驗證）。 */
  notice?: string;
};

/** 要整理的對象：既有的項目，或某一天正要補記的計畫外項目。 */
export type RecordAssistTarget = { itemId: string } | { variantId: string; title?: string };

type User = Extract<Actor, { kind: "user" }>;

const PLACE_KIND = { meal: "restaurant", shopping: "shop", activity: "activity", sight: "sight", free: "other" } as const;

const isMapsLink = (input: string) => isShortMapsLink(input) || parsePlaceInput(input).type === "link";
const isLink = (input: string) => /^https?:\/\//i.test(input);
const clip = (value: string | null | undefined, max: number) => (value ?? "").trim().slice(0, max);

/** 把 AI 的回答整理成草稿的文字欄位：官網一定要是網址，長度截斷。不碰資料庫。 */
export function checkRecordAssist(output: RecordAssistOutput, input: string) {
  const website = clip(output.website, 500);
  // 一般網頁的連結留在說明裡，之後還找得到原文。
  const source = isLink(input) && !isMapsLink(input) ? `\n來源：${input.slice(0, 500)}` : "";
  return {
    title: clip(output.title, 120),
    kind: output.kind,
    description: `${clip(output.description, 1500)}${source}`.trim(),
    card: { blurb: clip(output.blurb, 200), area: clip(output.area, 40), website: /^https?:\/\//i.test(website) ? website : "" },
  };
}

/** 請 AI 整理使用者寫的短文或貼的網址，回傳草稿；不寫入任何資料。 */
export async function assistRecord(
  db: Db,
  deps: RecordAssistDeps,
  actor: Actor,
  tripId: string,
  target: RecordAssistTarget,
  rawInput: string,
): Promise<RecordAssistDraft> {
  await assertCanOnTrip(db, actor, tripId, "trip.useAi");
  await assertCanOnTrip(db, actor, tripId, "trip.edit");
  const user = actor as User;
  const input = rawInput.trim().slice(0, 2000);
  if (!input) throw new ProposalError("請先寫幾句話或貼上網址");
  const model = deps.model;
  if (!model) throw new AiUnavailableError("尚未設定 AI 服務（ANTHROPIC_API_KEY），請聯絡管理者");
  const now = deps.now ?? (() => new Date());

  // 找出那一天所在的城市，與既有項目的名稱、地點。
  const view = await getTripView(db, tripId);
  let cityPlaceId: string | null = null;
  let item: { title: string; placeId: string | null; kind: string } | null = null;
  let date: string | null = null;
  for (const segment of view.segments) {
    for (const day of segment.days) {
      for (const variant of day.variants) {
        if ("variantId" in target && variant.id === target.variantId) {
          cityPlaceId = segment.cityPlaceId;
          date = day.date;
        }
        const found = "itemId" in target ? variant.items.find((i) => i.id === target.itemId) : undefined;
        if (found) {
          item = found;
          cityPlaceId = segment.cityPlaceId;
          date = day.date;
        }
      }
    }
  }
  if (!cityPlaceId) throw new ProposalError("itemId" in target ? "找不到這個項目" : "找不到這一天");
  const nameOf = async (id: string | null) =>
    id ? ((await db.select({ name: places.name }).from(places).where(eq(places.id, id)))[0]?.name ?? null) : null;
  const names = { city: await nameOf(cityPlaceId), place: await nameOf(item?.placeId ?? null) };

  // Google 地圖連結：先查出是哪一家，座標交給 AI。
  let mapPlace: { placeId: string; name: string | null; location?: { lat: number; lng: number }; notice?: string } | null = null;
  if (isMapsLink(input)) {
    const resolved = await resolvePlace(db, { provider: deps.places }, { input, kind: "sight", tripId, userId: user.userId });
    mapPlace = { placeId: resolved.placeId, name: await nameOf(resolved.placeId), location: resolved.location, notice: resolved.notice };
  }

  const title = item?.title ?? ("title" in target ? target.title?.trim() : "") ?? "";
  const kindOfInput = isMapsLink(input) ? "Google 地圖連結" : isLink(input) ? "網頁連結" : "短文";
  const request = [
    `城市：${names.city ?? "（不明）"}${date ? `，日期 ${date}` : ""}`,
    title ? `項目名稱：${title}` : "",
    names.place ? `項目原本的地點：${names.place}` : "",
    "",
    `使用者寫的${kindOfInput}：`,
    input,
    mapPlace?.name ? `地圖上的名稱：${mapPlace.name}` : "",
    mapPlace?.location ? `指定位置：${mapPlace.location.lat.toFixed(5)},${mapPlace.location.lng.toFixed(5)}` : "",
    "請整理這個地方的資料。",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const context: CallContext = { userId: user.userId, tripId, feature: "record_assist" };
  await assertSearchQuota(db, tripId);
  await chargeAi(db, user.userId, tripId, now());
  const result = await runModel(db, context, () => model.fill({ instructions: RECORD_ASSIST_INSTRUCTIONS, request }));
  const checked = checkRecordAssist(result.output, input);

  // 地點：項目原本有地點就沿用；地圖連結用查到的那一家；否則以 AI 寫的名稱查詢。
  let placeId = item?.placeId ?? mapPlace?.placeId ?? null;
  let notice = mapPlace?.notice;
  const placeText = clip(result.output.place, 200);
  if (!placeId && placeText) {
    const resolved = await resolvePlace(
      db,
      { provider: deps.places },
      {
        input: names.city && !placeText.includes(names.city) ? `${placeText} ${names.city}` : placeText,
        name: checked.title || placeText,
        kind: PLACE_KIND[checked.kind],
        tripId,
        userId: user.userId,
      },
    );
    placeId = resolved.placeId;
    notice = resolved.notice;
  }
  const placeName = await nameOf(placeId);
  return {
    ...checked,
    title: checked.title || title || placeName || "去過的地方",
    placeId,
    placeName,
    ...(notice ? { notice } : {}),
  };
}
