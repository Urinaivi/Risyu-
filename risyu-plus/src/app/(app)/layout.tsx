import Link from "next/link";
import { redirect } from "next/navigation";
import { CsrfProvider } from "@/components/csrf-provider";
import { getCurrentUser } from "@/server/auth/current";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const current = await getCurrentUser();
  if (!current) redirect("/login");
  return (
    <CsrfProvider token={current.csrfToken}>
      <header className="border-b border-border bg-surface">
        <nav className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-3 py-3">
          <Link href="/home" className="shrink-0 font-semibold text-primary">Risyu+</Link>
          <div className="flex items-center gap-2.5 whitespace-nowrap text-[13px] sm:gap-4 sm:text-sm">
            <Link href="/home" className="py-2">ホーム</Link>
            <Link href="/calendar" className="py-2">カレンダー</Link>
            <Link href="/wishes" className="py-2">ほしい</Link>
            <Link href="/money" className="py-2">お金</Link>
            <Link href="/mypage" className="py-2">マイページ</Link>
          </div>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-2xl px-4 py-6">{children}</main>
    </CsrfProvider>
  );
}
