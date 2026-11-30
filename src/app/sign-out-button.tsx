"use client";

import { useRouter } from "next/navigation";

import { authClient } from "@/auth/client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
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
