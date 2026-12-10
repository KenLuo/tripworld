import { getAuth, isAuthConfigured, previewAuthProblem } from "@/auth/auth";

// Better Auth 的所有端點（Google 登入、回呼、登出、讀取工作階段）。
function handle(request: Request) {
  if (!isAuthConfigured()) {
    return Response.json({ message: "這個環境尚未設定登入" }, { status: 503 });
  }
  // 預覽環境缺代轉設定時直接說明，不讓登入走到正式網站才失敗。
  const problem = previewAuthProblem(process.env);
  if (problem) return Response.json({ message: problem }, { status: 503 });
  return getAuth().handler(request);
}

export { handle as GET, handle as POST };
