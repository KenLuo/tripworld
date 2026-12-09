import { and, eq, like } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "@/db/client";
import { placeIllustrations, places, quotas, tripMembers, trips, users } from "@/db/schema";
import { loadMissingSeedsFor } from "@/seed/load";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import type { ImageProvider, ImageProviderId } from "./provider";
import { compressIllustration, generatePlaceIllustration, IllustrationQuotaError, illustrationPrompt, illustrationsFor, tripImagesUsage } from "./service";

const storage = {
  endpoint: "https://acct.r2.cloudflarestorage.com",
  region: "auto",
  bucket: "trip",
  accessKeyId: "AKID",
  secretAccessKey: "SECRET",
};

async function samplePng() {
  return new Uint8Array(await sharp({ create: { width: 1536, height: 1024, channels: 3, background: "#e8dcc8" } }).png().toBuffer());
}

function fakeProvider(id: ImageProviderId) {
  const prompts: string[] = [];
  const provider: ImageProvider = {
    id,
    model: `${id}-model`,
    async generate(prompt) {
      prompts.push(prompt);
      return { data: await samplePng(), mimeType: "image/png" };
    },
  };
  return { provider, prompts };
}

function fakeStorage() {
  const puts: { url: string; type: string; size: number }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    puts.push({ url, type: headers["content-type"], size: (init.body as Buffer).length });
    return new Response(null, { status: 200 });
  }) as unknown as typeof fetch;
  return { puts, fetchImpl };
}

describe("插畫的提示詞與壓縮", () => {
  it("提示詞用 AI 或使用者寫的名稱與城市，固定風格描述，要求不要文字", () => {
    const prompt = illustrationPrompt({
      name: "嚴島神社",
      englishName: "Itsukushima Shrine",
      localName: "厳島神社",
      kind: "sight",
      cityName: "宮島",
      cityEnglishName: "Miyajima",
      countryCode: "JP",
    });
    expect(prompt).toContain("Itsukushima Shrine / 厳島神社 / 嚴島神社 in Miyajima, JP");
    expect(prompt).toContain("ink line art with light, transparent watercolor wash");
    expect(prompt).toContain("No text");
    expect(prompt).not.toMatch(/\s{2}/);
  });

  it("壓縮成 WebP 大圖與縮圖，不放大", async () => {
    const { main, thumb } = await compressIllustration(await samplePng());
    expect((await sharp(main).metadata()).format).toBe("webp");
    expect((await sharp(main).metadata()).width).toBe(1200);
    expect((await sharp(thumb).metadata()).width).toBe(480);
  });
});

describe.skipIf(!testDatabaseUrl)("生成景點示意圖", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  let tripId: string;
  let placeIds: string[];

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values({ id: "i-owner", name: "擁有者", email: "owner@example.com" });
    await loadMissingSeedsFor(db, "i-owner");
    const [trip] = await db
      .select({ id: trips.id })
      .from(trips)
      .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
      .where(and(eq(tripMembers.userId, "i-owner"), like(trips.title, "%廣島%")));
    tripId = trip.id;
    const sights = await db.select({ id: places.id }).from(places).where(eq(places.kind, "sight")).limit(3);
    placeIds = sights.map((p) => p.id);
    expect(placeIds.length).toBeGreaterThan(1);
  });
  afterAll(async () => cleanup());

  it("生成一次、存大圖與縮圖、記用量；同一地點再要求不會重複生成（換服務也不會）", async () => {
    const { provider, prompts } = fakeProvider("openai");
    const { puts, fetchImpl } = fakeStorage();
    const first = await generatePlaceIllustration(db, { tripId, userId: "i-owner", placeId: placeIds[0], provider, storage, fetchImpl });
    expect(first).toEqual({ status: "created", provider: "openai" });
    expect(prompts).toHaveLength(1);
    expect(puts.map((p) => p.type)).toEqual(["image/webp", "image/webp"]);
    expect(puts[0].url).toMatch(new RegExp(`/trip/illustrations/${placeIds[0]}/b1-openai-[0-9a-f]{8}\\.webp$`));
    expect(puts[1].url).toMatch(/-thumb\.webp$/);
    expect((await tripImagesUsage(db, tripId)).used).toBe(1);

    const gemini = fakeProvider("gemini");
    const again = await generatePlaceIllustration(db, { tripId, userId: "i-owner", placeId: placeIds[0], provider: gemini.provider, storage, fetchImpl });
    expect(again).toEqual({ status: "exists", provider: "openai" });
    expect(gemini.prompts).toHaveLength(0);
    expect((await tripImagesUsage(db, tripId)).used).toBe(1);
  });

  it("試產比較（force）以另一家服務再生成一張，兩張並存；顯示時優先採用中的服務", async () => {
    const { provider } = fakeProvider("gemini");
    const { fetchImpl } = fakeStorage();
    await generatePlaceIllustration(db, { tripId, userId: "i-owner", placeId: placeIds[0], provider, storage, fetchImpl, force: true });
    const rows = await db.select().from(placeIllustrations).where(eq(placeIllustrations.placeId, placeIds[0]));
    expect(rows.map((r) => r.styleVersion).sort()).toEqual(["b1-gemini", "b1-openai"]);

    const now = new Date("2026-12-09T00:00:00Z");
    const preferGemini = await illustrationsFor(db, placeIds, storage, "gemini", now);
    expect(preferGemini.get(placeIds[0])?.provider).toBe("gemini");
    expect(Object.keys(preferGemini.get(placeIds[0])!.all).sort()).toEqual(["gemini", "openai"]);
    expect(preferGemini.get(placeIds[0])?.thumbUrl).toMatch(/-thumb\.webp\?X-Amz-Algorithm=AWS4-HMAC-SHA256&.*X-Amz-Expires=86400/);
    expect((await illustrationsFor(db, placeIds, storage, "openai", now)).get(placeIds[0])?.provider).toBe("openai");
    expect(preferGemini.has(placeIds[1])).toBe(false);
    expect((await illustrationsFor(db, placeIds, null, "openai")).size).toBe(0);
  });

  it("達到每趟上限時不呼叫服務，說明原因", async () => {
    await db.insert(quotas).values({ scope: "trip_images", limit: 2 }).onConflictDoUpdate({ target: quotas.scope, set: { limit: 2 } });
    const { provider, prompts } = fakeProvider("openai");
    const { fetchImpl } = fakeStorage();
    const error = await generatePlaceIllustration(db, { tripId, userId: "i-owner", placeId: placeIds[1], provider, storage, fetchImpl }).catch((e) => e);
    expect(error).toBeInstanceOf(IllustrationQuotaError);
    expect(error.message).toContain("2 張");
    expect(prompts).toHaveLength(0);
  });
});
