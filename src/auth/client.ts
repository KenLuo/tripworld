import { createAuthClient } from "better-auth/react";

// 瀏覽器端使用的登入介面。伺服器端請用 auth.ts 與 session.ts。
export const authClient = createAuthClient();
