// 地圖地點服務的介面與 Google Places API (New) 實作。
//
// 依服務條款與計費（docs/vendors.md 第 3 節）：
// - 文字搜尋只要求回傳識別碼（places.id），屬不計費的 IDs Only 等級。
// - 再以識別碼查詢座標（location），屬 Place Details Essentials。
// - 不要求、也不保存名稱、營業時間、評價、照片。

export type LatLng = { lat: number; lng: number };

export interface PlacesProvider {
  readonly name: string;
  /** 以文字搜尋，只回傳地點識別碼，最相關的在前。 */
  searchText(query: string, options?: { bias?: LatLng; radius?: number }): Promise<string[]>;
  /** 以識別碼取得座標。識別碼失效時回傳 null。 */
  getLocation(providerPlaceId: string): Promise<LatLng | null>;
}

export class PlacesProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlacesProviderError";
  }
}

const BASE = "https://places.googleapis.com/v1";

export function googlePlaces(apiKey: string, fetchImpl: typeof fetch = fetch): PlacesProvider {
  const call = async (url: string, init: RequestInit, fieldMask: string) => {
    const response = await fetchImpl(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": fieldMask,
      },
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      // 不把回應內容或金鑰寫進錯誤訊息。
      throw new PlacesProviderError(`地點服務暫時無法使用（${response.status}）`);
    }
    return response.json();
  };

  return {
    name: "google",
    async searchText(query, options) {
      const body: Record<string, unknown> = { textQuery: query, languageCode: "zh-TW", pageSize: 5 };
      if (options?.bias) {
        body.locationBias = { circle: { center: { latitude: options.bias.lat, longitude: options.bias.lng }, radius: options.radius ?? 50000 } };
      }
      const data = (await call(`${BASE}/places:searchText`, { method: "POST", body: JSON.stringify(body) }, "places.id")) as
        | { places?: { id: string }[] }
        | null;
      return (data?.places ?? []).map((p) => p.id);
    },
    async getLocation(providerPlaceId) {
      const data = (await call(`${BASE}/places/${encodeURIComponent(providerPlaceId)}`, { method: "GET" }, "id,location")) as
        | { location?: { latitude: number; longitude: number } }
        | null;
      if (!data?.location) return null;
      return { lat: data.location.latitude, lng: data.location.longitude };
    },
  };
}

/** 依環境變數建立地點服務；沒有金鑰時回傳 null（地點一律建為未驗證）。 */
export function placesProviderFromEnv(): PlacesProvider | null {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  return key ? googlePlaces(key) : null;
}
