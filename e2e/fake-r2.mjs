// 端對端測試專用：在測試伺服器（next start）啟動前載入（NODE_OPTIONS=--import），
// 攔下伺服器送往假 R2 帳號的上傳與刪除，直接回應成功。只在 playwright.config.ts 的測試伺服器使用，
// 正式程式不含任何測試用的後門。瀏覽器讀圖的請求由各測試以 context.route 攔截。
const original = globalThis.fetch;
const FAKE_HOST = "e2e-account.r2.cloudflarestorage.com";

globalThis.fetch = async function fakeR2Fetch(input, init) {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
  if (url.host === FAKE_HOST && (method === "PUT" || method === "DELETE")) {
    return new Response(null, { status: method === "PUT" ? 200 : 204 });
  }
  return original(input, init);
};
