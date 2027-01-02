import Link from "next/link";
import { redirect } from "next/navigation";
import { BaristaAdminPage } from "@/components/gacha/barista-admin";
import { getCurrentUser } from "@/server/auth/current";

export default async function Page() {
  const current = await getCurrentUser();
  if (current?.user.role !== "admin") redirect("/gacha/minigame/barista");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-primary">☕ バリスタEveryday 管理</h1>
        <Link href="/gacha/minigame/barista" className="flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-bold">← ゲームへ</Link>
      </div>
      <BaristaAdminPage />
    </div>
  );
}
