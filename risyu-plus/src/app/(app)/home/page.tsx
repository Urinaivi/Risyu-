import { Card } from "@/components/ui";
import { getCurrentUser } from "@/server/auth/current";

export default async function HomePage() {
  const current = await getCurrentUser();
  return (
    <Card title={`ようこそ、${current?.user.nickname ?? ""}さん`}>
      <p className="text-sm text-muted">ここに、これから機能が増えていきます。いまは認証とアカウントだけが使えます。</p>
    </Card>
  );
}
