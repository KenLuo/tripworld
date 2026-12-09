"use client";

import { useRouter } from "next/navigation";

import { authClient } from "@/auth/client";
import { clearOutbox, outboxCount } from "@/offline/outbox";

import { clearOfflineData } from "./_ui/service-worker";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
        // 還沒送出的旅途記錄（T28）只存在這支手機上，登出會一併清掉。
        const unsent = await outboxCount().catch(() => 0);
        if (unsent > 0 && !confirm(`這支手機上還有 ${unsent} 筆旅途記錄尚未送出，登出後會刪除。確定登出？`)) return;
        await clearOutbox().catch(() => undefined);
        await clearOfflineData().catch(() => undefined);
        await authClient.signOut();
        router.push("/");
        router.refresh();
      }}
      className="rounded-full px-3 py-1.5 text-muted hover:bg-card hover:text-ink"
    >
      登出
    </button>
  );
}
