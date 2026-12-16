import { PullToRefresh } from "@/components/pull-to-refresh";
import { redirect } from "next/navigation";
import { BottomNav, TopBar } from "@/components/app-nav";
import { CornerAvatar } from "@/components/gacha/corner-avatar";
import { PwaSupport } from "@/components/pwa";
import { CsrfProvider } from "@/components/csrf-provider";
import { getCurrentUser } from "@/server/auth/current";
import { PeopleProvider } from "@/components/people";
import { getAppearance, getPeople } from "@/server/me/service";
import { paletteFor, paletteStyle } from "@/lib/theme-color";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const current = await getCurrentUser();
  if (!current) redirect("/login");
  const [{ theme, themeColor }, people] = await Promise.all([getAppearance(current.user.id), getPeople()]);
  return (
    <CsrfProvider token={current.csrfToken}>
      <PeopleProvider people={people} meId={current.user.id}>
      <div data-theme={theme} style={paletteStyle(paletteFor(themeColor, theme))} className="min-h-dvh bg-bg text-text">
      <PwaSupport />
      <TopBar />
      <PullToRefresh />
      <main className="mx-auto w-full max-w-2xl px-4 pb-36 pt-6 sm:pb-8">{children}
        <CornerAvatar />
      </main>
      <BottomNav />
      </div>
      </PeopleProvider>
    </CsrfProvider>
  );
}
