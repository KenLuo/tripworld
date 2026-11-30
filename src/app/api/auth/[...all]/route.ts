import { getAuth, isAuthConfigured } from "@/auth/auth";

// Better Auth 的所有端點（Google 登入、回呼、登出、讀取工作階段）。
function handle(request: Request) {
  if (!isAuthConfigured()) {
    return Response.json({ message: "這個環境尚未設定登入" }, { status: 503 });
  }
  return getAuth().handler(request);
}

export { handle as GET, handle as POST };
