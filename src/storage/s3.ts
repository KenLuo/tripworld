import { createHash, createHmac } from "node:crypto";

// S3 相容儲存（Cloudflare R2）的最小用戶端：上傳與限時簽章網址。
// 以 AWS Signature Version 4 自行簽章，不引入 SDK；換成其他 S3 相容服務只需換端點與區域。
// 儲存桶不公開：瀏覽器只拿到有效期限內的簽章網址。

export type StorageConfig = {
  endpoint: string; // 例：https://<帳號>.r2.cloudflarestorage.com（路徑式，不含儲存桶）
  region: string; // R2 用 auto
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

/** 從環境變數讀取 R2 設定；缺任何一項時回傳 null（功能停用，不丟錯）。 */
export function storageConfigFromEnv(env: NodeJS.ProcessEnv = process.env): StorageConfig | null {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return {
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    region: "auto",
    bucket,
    accessKeyId,
    secretAccessKey,
  };
}

const sha256Hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();

/** RFC 3986 編碼（S3 簽章要求）；保留路徑的斜線時傳 keepSlash。 */
export function uriEncode(value: string, keepSlash = false) {
  const encoded = encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return keepSlash ? encoded.replace(/%2F/g, "/") : encoded;
}

function amzDate(now: Date) {
  const iso = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return { amz: iso, day: iso.slice(0, 8) };
}

function signingKey(secret: string, day: string, region: string) {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), "s3"), "aws4_request");
}

type SignInput = {
  method: string;
  host: string;
  path: string; // 已編碼的路徑
  query: Record<string, string>;
  headers: Record<string, string>; // 小寫名稱；必含 host
  payloadHash: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  now: Date;
};

function signature(input: SignInput) {
  const { amz, day } = amzDate(input.now);
  const scope = `${day}/${input.region}/s3/aws4_request`;
  const canonicalQuery = Object.keys(input.query)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(input.query[k])}`)
    .join("&");
  const headerNames = Object.keys(input.headers).sort();
  const canonicalHeaders = headerNames.map((h) => `${h}:${input.headers[h].trim()}\n`).join("");
  const signedHeaders = headerNames.join(";");
  const canonicalRequest = [
    input.method,
    input.path,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    input.payloadHash,
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amz, scope, sha256Hex(canonicalRequest)].join("\n");
  const sig = createHmac("sha256", signingKey(input.secretAccessKey, day, input.region))
    .update(stringToSign)
    .digest("hex");
  return { sig, scope, signedHeaders, canonicalQuery, amz };
}

/** 產生限時的 GET 簽章網址（預簽章，參數式）。expiresIn 為秒，上限 7 天。 */
export function presignUrl(
  target: { host: string; path: string; protocol?: string },
  creds: { accessKeyId: string; secretAccessKey: string; region: string },
  expiresIn: number,
  now = new Date(),
) {
  const seconds = Math.max(1, Math.min(Math.floor(expiresIn), 7 * 24 * 3600));
  const { amz, day } = amzDate(now);
  const query = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${creds.accessKeyId}/${day}/${creds.region}/s3/aws4_request`,
    "X-Amz-Date": amz,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host",
  };
  const { sig, canonicalQuery } = signature({
    method: "GET",
    host: target.host,
    path: target.path,
    query,
    headers: { host: target.host },
    payloadHash: "UNSIGNED-PAYLOAD",
    ...creds,
    now,
  });
  return `${target.protocol ?? "https:"}//${target.host}${target.path}?${canonicalQuery}&X-Amz-Signature=${sig}`;
}

function objectTarget(config: StorageConfig, key: string) {
  const url = new URL(config.endpoint);
  return { host: url.host, protocol: url.protocol, path: `/${uriEncode(config.bucket)}/${uriEncode(key, true)}` };
}

/** 物件的限時讀取網址。 */
export function signedObjectUrl(config: StorageConfig, key: string, expiresIn: number, now = new Date()) {
  return presignUrl(objectTarget(config, key), config, expiresIn, now);
}

/** 上傳物件（覆寫同名物件）。 */
export async function putObject(
  config: StorageConfig,
  key: string,
  body: Uint8Array,
  contentType: string,
  fetchImpl: typeof fetch = fetch,
  now = new Date(),
) {
  const target = objectTarget(config, key);
  const payloadHash = sha256Hex(body);
  const { amz } = amzDate(now);
  const headers = {
    "content-type": contentType,
    host: target.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amz,
  };
  const { sig, scope, signedHeaders } = signature({
    method: "PUT",
    host: target.host,
    path: target.path,
    query: {},
    headers,
    payloadHash,
    ...config,
    now,
  });
  const res = await fetchImpl(`${target.protocol}//${target.host}${target.path}`, {
    method: "PUT",
    headers: {
      "content-type": contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amz,
      authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
    },
    body: Buffer.from(body),
  });
  // 錯誤訊息不含網址與金鑰，只留狀態碼。
  if (!res.ok) throw new Error(`儲存服務上傳失敗（HTTP ${res.status}）`);
}

/** 刪除物件；物件不存在也視為成功（S3 對不存在的物件回 204）。 */
export async function deleteObject(config: StorageConfig, key: string, fetchImpl: typeof fetch = fetch, now = new Date()) {
  const target = objectTarget(config, key);
  const payloadHash = sha256Hex("");
  const { amz } = amzDate(now);
  const headers = { host: target.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amz };
  const { sig, scope, signedHeaders } = signature({
    method: "DELETE",
    host: target.host,
    path: target.path,
    query: {},
    headers,
    payloadHash,
    ...config,
    now,
  });
  const res = await fetchImpl(`${target.protocol}//${target.host}${target.path}`, {
    method: "DELETE",
    headers: {
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amz,
      authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
    },
  });
  if (!res.ok && res.status !== 404) throw new Error(`儲存服務刪除失敗（HTTP ${res.status}）`);
}
