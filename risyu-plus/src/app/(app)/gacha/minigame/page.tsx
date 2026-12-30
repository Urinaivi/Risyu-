import { MiniGameView } from "@/components/gacha/minigame-view";
import { getCurrentUser } from "@/server/auth/current";

export default async function Page() {
  const current = await getCurrentUser();
  return <MiniGameView isAdmin={current?.user.role === "admin"} />;
}
