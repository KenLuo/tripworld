import Link from "next/link";
import { Suspense } from "react";

import { getCurrentUser } from "@/auth/session";

import { SignOutButton } from "../sign-out-button";
import { FeedbackButton } from "./feedback-button";
import { SeasonLogo } from "./logo";

// 全站頂端列：品牌、主要導覽、登入狀態。登入狀態在請求時才讀取，放在 Suspense 內。
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2 font-display text-lg font-semibold tracking-wide">
          <SeasonLogo compact className="h-7 w-7 shrink-0" />
          TripWorld
        </Link>
        <Suspense fallback={null}>
          <UserNav />
        </Suspense>
      </div>
    </header>
  );
}

async function UserNav() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Link href="/login" className="btn-ghost text-sm">
        登入
      </Link>
    );
  }
  return (
    <nav className="flex items-center gap-1 text-sm sm:gap-3">
      <Link href="/trips" className="rounded-full px-2.5 py-1.5 hover:bg-card sm:px-3">
        <span className="sm:hidden">行程</span>
        <span className="hidden sm:inline">我的行程</span>
      </Link>
      <Link href="/wishes" className="rounded-full px-2.5 py-1.5 hover:bg-card sm:px-3">
        <span className="sm:hidden">願望</span>
        <span className="hidden sm:inline">願望清單</span>
      </Link>
      {/* 回饋只給系統擁有者（管理者），見 docs/feedback-pipeline.md */}
      {user.isAdmin && <FeedbackButton />}
      {user.isAdmin && (
        <Link href="/admin/usage" className="hidden rounded-full px-3 py-1.5 hover:bg-card sm:inline">
          管理
        </Link>
      )}
      <span className="hidden max-w-32 truncate text-muted md:inline">{user.name}</span>
      <SignOutButton />
    </nav>
  );
}
