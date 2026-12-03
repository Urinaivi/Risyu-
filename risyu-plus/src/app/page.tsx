import { redirect } from "next/navigation";
import { getStatus } from "@/server/auth/service";
import { getCurrentUser } from "@/server/auth/current";

export const dynamic = "force-dynamic";

export default async function Root() {
  if (await getCurrentUser()) redirect("/home");
  const { setupDone } = await getStatus();
  redirect(setupDone ? "/login" : "/setup");
}
