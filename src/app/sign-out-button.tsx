"use client";

import { useRouter } from "next/navigation";

import { authClient } from "@/auth/client";

import { clearOfflineData } from "./_ui/service-worker";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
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
