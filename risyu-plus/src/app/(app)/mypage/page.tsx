import { getCurrentUser } from "@/server/auth/current";
import { MyPageClient } from "./my-page-client";

export default async function MyPage() {
  const current = await getCurrentUser();
  if (!current) return null;
  return <MyPageClient nickname={current.user.nickname} role={current.user.role} />;
}
