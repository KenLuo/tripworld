import { describe, expect, it } from "vitest";

import { deleteObject, presignUrl, putObject, signedObjectUrl, storageConfigFromEnv, uriEncode } from "./s3";

describe("S3 簽章", () => {
  it("預簽章網址與 AWS 文件的範例一致", () => {
    // AWS 文件「Authenticating Requests: Using Query Parameters」的範例。
    const url = presignUrl(
      { host: "examplebucket.s3.amazonaws.com", path: "/test.txt" },
      {
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        region: "us-east-1",
      },
      86400,
      new Date("2013-05-24T00:00:00Z"),
    );
    expect(url).toContain(
      "X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
    expect(url).toContain("X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request");
  });

  it("R2 網址為路徑式，金鑰不出現在網址中", () => {
    const config = {
      endpoint: "https://acct.r2.cloudflarestorage.com",
      region: "auto",
      bucket: "trip",
      accessKeyId: "AKID",
      secretAccessKey: "SECRET-VALUE",
    };
    const url = signedObjectUrl(config, "illustrations/a b.webp", 3600, new Date("2026-12-09T00:00:00Z"));
    expect(url.startsWith("https://acct.r2.cloudflarestorage.com/trip/illustrations/a%20b.webp?")).toBe(true);
    expect(url).toContain("X-Amz-Expires=3600");
    expect(url).not.toContain("SECRET-VALUE");
  });

  it("有效期限最長 7 天", () => {
    const url = presignUrl(
      { host: "h", path: "/k" },
      { accessKeyId: "a", secretAccessKey: "s", region: "auto" },
      30 * 24 * 3600,
    );
    expect(url).toContain(`X-Amz-Expires=${7 * 24 * 3600}`);
  });

  it("上傳帶簽章標頭，失敗時訊息不含網址", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const config = {
      endpoint: "https://acct.r2.cloudflarestorage.com",
      region: "auto",
      bucket: "trip",
      accessKeyId: "AKID",
      secretAccessKey: "SECRET-VALUE",
    };
    const ok = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;
    await putObject(config, "x/y.webp", new Uint8Array([1, 2, 3]), "image/webp", ok);
    expect(calls[0].url).toBe("https://acct.r2.cloudflarestorage.com/trip/x/y.webp");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);

    const fail = (async () => new Response("no", { status: 403 })) as unknown as typeof fetch;
    await expect(putObject(config, "k", new Uint8Array(), "image/webp", fail)).rejects.toThrow("HTTP 403");
  });

  it("刪除帶簽章標頭；物件不存在也算成功，其他錯誤訊息不含網址", async () => {
    const config = { endpoint: "https://acct.r2.cloudflarestorage.com", region: "auto", bucket: "trip", accessKeyId: "AKID", secretAccessKey: "SECRET-VALUE" };
    const calls: { url: string; init: RequestInit }[] = [];
    const respond = (status: number) =>
      (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(null, { status });
      }) as unknown as typeof fetch;
    await deleteObject(config, "photos/a.webp", respond(204));
    expect(calls[0].url).toBe("https://acct.r2.cloudflarestorage.com/trip/photos/a.webp");
    expect(calls[0].init.method).toBe("DELETE");
    expect((calls[0].init.headers as Record<string, string>).authorization).toMatch(/SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    await deleteObject(config, "photos/gone.webp", respond(404));
    await expect(deleteObject(config, "photos/b.webp", respond(500))).rejects.toThrow(/^儲存服務刪除失敗（HTTP 500）$/);
  });

  it("環境變數不齊時停用", () => {
    expect(storageConfigFromEnv({ R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "b", R2_BUCKET: "c" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(
      storageConfigFromEnv({
        R2_ACCOUNT_ID: "a",
        R2_ACCESS_KEY_ID: "b",
        R2_SECRET_ACCESS_KEY: "c",
        R2_BUCKET: "d",
      } as unknown as NodeJS.ProcessEnv)?.endpoint,
    ).toBe("https://a.r2.cloudflarestorage.com");
  });

  it("編碼依 RFC 3986", () => {
    expect(uriEncode("a/b c*'")).toBe("a%2Fb%20c%2A%27");
    expect(uriEncode("a/b", true)).toBe("a/b");
  });
});
