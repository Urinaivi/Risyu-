"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/home", label: "ホーム", icon: "⌂" },
  { href: "/calendar", label: "カレンダー", icon: "▦" },
  { href: "/money", label: "お金", icon: "¥" },
  { href: "/wishes", label: "ほしい", icon: "♡" },
  { href: "/mypage", label: "マイページ", icon: "☺" },
] as const;

function isActive(path: string, href: string): boolean {
  if (href === "/calendar") return path.startsWith("/calendar") || path.startsWith("/cycle");
  if (href === "/mypage") return path.startsWith("/mypage") || path.startsWith("/letters");
  return path === href || path.startsWith(href + "/");
}

/** 上部：ブランド名（PCでは文字のメニューも）。下部：スマホ用の5画面ナビ */
export function TopBar() {
  const path = usePathname();
  return (
    <header className="border-b border-border bg-surface">
      <nav aria-label="メイン" className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3">
        <Link href="/home" className="shrink-0 font-semibold text-primary">Risyu+</Link>
        <div className="hidden items-center gap-4 text-sm sm:flex">
          {ITEMS.map((i) => (
            <Link key={i.href} href={i.href} aria-current={isActive(path, i.href) ? "page" : undefined}
              className={`py-2 ${isActive(path, i.href) ? "font-semibold text-primary underline underline-offset-4" : ""}`}>{i.label}</Link>
          ))}
        </div>
      </nav>
    </header>
  );
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="画面の切り替え" className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden">
      <ul className="mx-auto grid max-w-2xl grid-cols-5">
        {ITEMS.map((i) => {
          const active = isActive(path, i.href);
          return (
            <li key={i.href}>
              <Link href={i.href} aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] ${active ? "font-semibold text-primary" : "text-muted"}`}>
                <span aria-hidden="true" className="text-lg leading-none">{i.icon}</span>
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
