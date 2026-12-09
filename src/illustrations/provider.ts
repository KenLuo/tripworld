// 圖像生成服務（T23）：OpenAI 與 Google Gemini 兩家試產，以同一個介面呼叫，換服務只改設定。
// 只用 fetch，不引入 SDK。金鑰只從環境變數讀取；錯誤訊息只留服務名稱、模型與狀態碼，不含金鑰或回應內容。
// 模型名稱可用環境變數覆寫（服務改版或下架時不必改程式）。

export const IMAGE_PROVIDERS = ["openai", "gemini"] as const;
export type ImageProviderId = (typeof IMAGE_PROVIDERS)[number];

export const PROVIDER_LABELS: Record<ImageProviderId, string> = { openai: "OpenAI", gemini: "Google Gemini" };

export const DEFAULT_MODELS: Record<ImageProviderId, string> = {
  openai: "gpt-image-2",
  gemini: "gemini-3.1-flash-image",
};

export type GeneratedImage = { data: Uint8Array; mimeType: string };

export interface ImageProvider {
  id: ImageProviderId;
  model: string;
  generate(prompt: string): Promise<GeneratedImage>;
}

export class ImageProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageProviderError";
  }
}

const TIMEOUT_MS = 110_000;

function base64Bytes(data: string) {
  return new Uint8Array(Buffer.from(data, "base64"));
}

async function post(provider: ImageProviderId, model: string, url: string, headers: Record<string, string>, body: unknown, fetchImpl: typeof fetch) {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ImageProviderError(`${PROVIDER_LABELS[provider]}（${model}）沒有回應，稍後再試`);
  }
  if (!res.ok) {
    const hint = res.status === 404 ? "，模型名稱可能已變更" : res.status === 401 || res.status === 403 ? "，請檢查金鑰" : res.status === 429 ? "，額度或頻率已達上限" : "";
    throw new ImageProviderError(`${PROVIDER_LABELS[provider]}（${model}）回應錯誤 HTTP ${res.status}${hint}`);
  }
  return (await res.json()) as unknown;
}

export function openAiProvider(apiKey: string, model = DEFAULT_MODELS.openai, fetchImpl: typeof fetch = fetch): ImageProvider {
  return {
    id: "openai",
    model,
    async generate(prompt) {
      const json = (await post(
        "openai",
        model,
        "https://api.openai.com/v1/images/generations",
        { authorization: `Bearer ${apiKey}` },
        { model, prompt, n: 1, size: "1536x1024", quality: "medium" },
        fetchImpl,
      )) as { data?: { b64_json?: string }[] };
      const b64 = json.data?.[0]?.b64_json;
      if (!b64) throw new ImageProviderError(`OpenAI（${model}）沒有回傳圖片`);
      return { data: base64Bytes(b64), mimeType: "image/png" };
    },
  };
}

export function geminiProvider(apiKey: string, model = DEFAULT_MODELS.gemini, fetchImpl: typeof fetch = fetch): ImageProvider {
  return {
    id: "gemini",
    model,
    async generate(prompt) {
      const json = (await post(
        "gemini",
        model,
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "x-goog-api-key": apiKey },
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:2" } },
        },
        fetchImpl,
      )) as { candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[] };
      const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!part?.inlineData?.data) throw new ImageProviderError(`Google Gemini（${model}）沒有回傳圖片，可能被內容審查擋下`);
      return { data: base64Bytes(part.inlineData.data), mimeType: part.inlineData.mimeType ?? "image/png" };
    },
  };
}

/** 依環境變數建立服務；沒有金鑰時回傳 null。 */
export function imageProviderFromEnv(id: ImageProviderId, env: NodeJS.ProcessEnv = process.env): ImageProvider | null {
  if (id === "openai") {
    const key = env.OPENAI_API_KEY?.trim();
    return key ? openAiProvider(key, env.OPENAI_IMAGE_MODEL?.trim() || DEFAULT_MODELS.openai) : null;
  }
  const key = env.GEMINI_API_KEY?.trim();
  return key ? geminiProvider(key, env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_MODELS.gemini) : null;
}

/** 目前採用的服務：ILLUSTRATION_PROVIDER 指定的那一家；未指定時取第一個有金鑰的（OpenAI 優先）。 */
export function activeProviderId(env: NodeJS.ProcessEnv = process.env): ImageProviderId | null {
  const chosen = env.ILLUSTRATION_PROVIDER?.trim().toLowerCase();
  if (chosen === "openai" || chosen === "gemini") return imageProviderFromEnv(chosen, env) ? chosen : null;
  return IMAGE_PROVIDERS.find((id) => imageProviderFromEnv(id, env)) ?? null;
}
