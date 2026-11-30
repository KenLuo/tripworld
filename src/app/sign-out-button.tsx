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
        router.refresh();
      }}
      className="text-sm underline"
    >
      登出
    </button>
  );
}
