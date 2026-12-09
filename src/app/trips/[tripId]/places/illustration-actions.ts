"use server";

import { getActor } from "@/auth/session";
import { getDb } from "@/db/client";
import { illustrationSetup } from "@/illustrations/config";
import { imageProviderFromEnv, ImageProviderError, type ImageProviderId, IMAGE_PROVIDERS } from "@/illustrations/provider";
import { generatePlaceIllustration, IllustrationQuotaError } from "@/illustrations/service";
import { TripRuleError } from "@/trip/core";
import { getTripPlaceCards } from "@/trip/read";

import { authorize, run } from "../../action-utils";

// 景點示意圖（T23）。權限：trip.edit；地點必須是這趟行程用到的。
// compare 只給管理者試產比較：以指定的服務重新生成，不受「已有圖就不生成」限制（仍計入每趟上限）。

export async function generateIllustrationAction(tripId: string, placeId: string, compare?: ImageProviderId) {
  return run(async () => {
    const actor = await authorize(tripId, "trip.edit");
    if (compare && (!actor.isAdmin || !IMAGE_PROVIDERS.includes(compare))) throw new TripRuleError("只有管理者可以試產比較");
    const setup = illustrationSetup();
    const providerId = compare ?? setup.active;
    const provider = providerId ? imageProviderFromEnv(providerId) : null;
    if (!setup.storage || !provider) throw new TripRuleError("示意圖功能尚未設定（需要 R2 與圖像生成服務的金鑰）");

    const db = getDb();
    const page = await getTripPlaceCards(db, await getActor(), tripId);
    if (!page?.places.some((p) => p.placeId === placeId)) throw new TripRuleError("這個地點不在這趟行程裡");

    try {
      const result = await generatePlaceIllustration(db, {
        tripId,
        userId: actor.userId,
        placeId,
        provider,
        storage: setup.storage,
        force: !!compare,
      });
      return result.status === "exists" ? "這個地點已經有示意圖" : undefined;
    } catch (error) {
      if (error instanceof IllustrationQuotaError || error instanceof ImageProviderError) throw new TripRuleError(error.message);
      throw error;
    }
  });
}
