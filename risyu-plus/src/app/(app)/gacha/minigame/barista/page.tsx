import { BaristaView } from "@/components/gacha/barista-view";
import { getCurrentUser } from "@/server/auth/current";

export default async function Page() {
  const current = await getCurrentUser();
  return <BaristaView isAdmin={current?.user.role === "admin"} />;
}
