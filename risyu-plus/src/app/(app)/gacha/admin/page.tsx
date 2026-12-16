import { AdminView } from "@/components/gacha/admin-view";

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">ガチャの管理</h1>
      <AdminView />
    </div>
  );
}
