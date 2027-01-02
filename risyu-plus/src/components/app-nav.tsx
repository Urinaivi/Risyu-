"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar, usePeople } from "./people";
import { RedDot, useBadges } from "./gacha/badges";

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const ICONS = {
  home: <path {...P} d="M3.5 11.2 12 4l8.5 7.2V19a1.5 1.5 0 0 1-1.5 1.5h-4v-5.3h-6v5.3H5A1.5 1.5 0 0 1 3.5 19z" />,
  calendar: <><rect {...P} x="3.5" y="5" width="17" height="15.5" rx="4.5" /><path {...P} d="M8 3v4M16 3v4M3.5 10.5h17" /></>,
  money: <><circle {...P} cx="12" cy="12" r="8.5" /><path {...P} d="m9 8.5 3 4 3-4M12 12.5v4.5M9.5 13.6h5M9.5 15.8h5" /></>,
  heart: <path {...P} d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20z" />,
  star: <path {...P} d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.9 6.9 19.5l1-5.7-4.1-4 5.7-.8z" />,
  gacha: <><circle {...P} cx="12" cy="10" r="6.5" /><path {...P} d="M5.5 10h13" /><rect {...P} x="8" y="16.5" width="8" height="4" rx="1.5" /><circle {...P} cx="12" cy="7" r="1" /></>,
};

const ITEMS = [
  { href: "/home", label: "ホーム", icon: "home" },
  { href: "/calendar", label: "カレンダー", icon: "calendar" },
  { href: "/money", label: "お金", icon: "money" },
  { href: "/wishes", label: "ほしい", icon: "heart" },
  { href: "/points", label: "ポイカツ", icon: "star" },
  { href: "/gacha", label: "ガチャ", icon: "gacha" },
] as const;

function isActive(path: string, href: string): boolean {
  if (href === "/calendar") return path.startsWith("/calendar") || path.startsWith("/cycle");
  return path === href || path.startsWith(href + "/");
}

/** 上部：ブランド名と、自分のアイコン・名前（PCでは文字のメニューも） */
export function TopBar() {
  const path = usePathname();
  const { me } = usePeople();
  return (
    <header className="sticky top-0 z-10 border-b border-border/70 bg-surface/95 backdrop-blur">
      <nav aria-label="メイン" className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-2.5">
        <Link href="/home" aria-label="Risyu+ ホーム" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Risyu+" width={118} height={40} className="h-10 w-auto" />
        </Link>
        <div className="hidden items-center gap-4 text-sm sm:flex">
          {ITEMS.map((i) => (
            <Link key={i.href} href={i.href} aria-current={isActive(path, i.href) ? "page" : undefined}
              className={`rounded-full px-3 py-2 ${isActive(path, i.href) ? "bg-accent-soft font-semibold text-primary" : ""}`}>{i.label}</Link>
          ))}
        </div>
        {me && (
          <Link href="/mypage" aria-label="マイページ" className="flex min-w-0 items-center gap-2 rounded-full bg-accent-soft/70 py-1 pl-1 pr-3 text-sm font-semibold">
            <Avatar person={me} size="md" />
            <span className="max-w-[8rem] truncate">{me.nickname}</span>
          </Link>
        )}
      </nav>
    </header>
  );
}

/** スマホの下部メニュー：浮かせた、厚みのある丸いバー */
export function BottomNav() {
  const path = usePathname();
  const badges = useBadges();
  return (
    <nav aria-label="画面の切り替え" className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 sm:hidden">
      <ul className="mx-auto grid max-w-md grid-cols-6 gap-0.5 rounded-[2rem] border border-border bg-surface p-1.5 shadow-md">
        {ITEMS.map((i) => {
          const active = isActive(path, i.href);
          return (
            <li key={i.href}>
              <Link href={i.href} aria-current={active ? "page" : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-3xl text-[0.65rem] ${active ? "bg-accent-soft font-bold text-primary" : "text-muted"}`}>
                <span className="relative">
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6">{ICONS[i.icon]}</svg>
                  {i.href === "/gacha" && badges && <RedDot n={badges.total} className="-right-2.5 -top-2" />}
                </span>
                <span className="leading-none">{i.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
