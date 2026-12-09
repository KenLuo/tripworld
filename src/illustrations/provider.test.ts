import { describe, expect, it } from "vitest";

import { activeProviderId, geminiProvider, imageProviderFromEnv, openAiProvider } from "./provider";

const png = Buffer.from("fake-png").toString("base64");

function recorder(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe("圖像生成服務", () => {
  it("OpenAI：模型、尺寸、品質與回傳的圖片", async () => {
    const { calls, fetchImpl } = recorder({ data: [{ b64_json: png }] });
    const image = await openAiProvider("sk-test", "gpt-image-2", fetchImpl).generate("a sketch");
    expect(Buffer.from(image.data).toString()).toBe("fake-png");
    expect(calls[0].url).toBe("https://api.openai.com/v1/images/generations");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ model: "gpt-image-2", prompt: "a sketch", size: "1536x1024", quality: "medium" });
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer sk-test");
  });

  it("Gemini：只要圖片輸出，取第一個圖片片段", async () => {
    const { calls, fetchImpl } = recorder({
      candidates: [{ content: { parts: [{ text: "here" }, { inlineData: { mimeType: "image/png", data: png } }] } }],
    });
    const image = await geminiProvider("g-test", "gemini-3.1-flash-image", fetchImpl).generate("a sketch");
    expect(image.mimeType).toBe("image/png");
    expect(calls[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent");
    expect((calls[0].init.headers as Record<string, string>)["x-goog-api-key"]).toBe("g-test");
    expect(JSON.parse(String(calls[0].init.body)).generationConfig).toEqual({ responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:2" } });
  });

  it("錯誤訊息說明服務與模型，不含金鑰", async () => {
    const { fetchImpl } = recorder({ error: { message: "secret detail" } }, 404);
    const error = await openAiProvider("sk-secret", "gpt-image-x", fetchImpl).generate("p").then(() => new Error("沒有丟錯"), (e: Error) => e);
    expect(error.message).toBe("OpenAI（gpt-image-x）回應錯誤 HTTP 404，模型名稱可能已變更");
    expect(error.message).not.toContain("sk-secret");
    const empty = recorder({ candidates: [{ content: { parts: [{ text: "no" }] } }] });
    await expect(geminiProvider("k", "m", empty.fetchImpl).generate("p")).rejects.toThrow("沒有回傳圖片");
  });

  it("依環境變數決定可用的服務與採用中的服務", () => {
    const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;
    expect(imageProviderFromEnv("openai", env({}))).toBeNull();
    expect(imageProviderFromEnv("gemini", env({ GEMINI_API_KEY: "k", GEMINI_IMAGE_MODEL: "other" }))?.model).toBe("other");
    expect(activeProviderId(env({}))).toBeNull();
    expect(activeProviderId(env({ OPENAI_API_KEY: "a", GEMINI_API_KEY: "b" }))).toBe("openai");
    expect(activeProviderId(env({ OPENAI_API_KEY: "a", GEMINI_API_KEY: "b", ILLUSTRATION_PROVIDER: "Gemini" }))).toBe("gemini");
    expect(activeProviderId(env({ OPENAI_API_KEY: "a", ILLUSTRATION_PROVIDER: "gemini" }))).toBeNull();
  });
});
