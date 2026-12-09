// 端對端測試專用：在測試伺服器（next start）啟動前載入（NODE_OPTIONS=--import），
// 攔下伺服器送往 GitHub 假 repo 的建立 issue 請求（回饋，docs/feedback-pipeline.md），直接回應成功。
// 內容不符合預期（標題、標記、標籤）時回應 422，讓測試看得出來。正式程式不含任何測試用的後門。
const original = globalThis.fetch;
const FAKE_URL = "https://api.github.com/repos/e2e-owner/e2e-repo/issues";

globalThis.fetch = async function fakeGithubFetch(input, init) {
  const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
  if (url === FAKE_URL && init?.method === "POST") {
    const issue = JSON.parse(String(init.body));
    const ok =
      issue.title.startsWith("[改善建議] ") &&
      issue.body.includes("<!-- tripworld-feedback -->") &&
      issue.body.includes("| 頁面 | `/trips` |") &&
      issue.labels.includes("type:improvement");
    if (!ok) return Response.json({ message: "unexpected issue" }, { status: 422 });
    return Response.json({ number: 7, html_url: "https://github.com/e2e-owner/e2e-repo/issues/7" }, { status: 201 });
  }
  return original(input, init);
};
