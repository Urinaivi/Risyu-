import { GachaView } from "@/components/gacha/gacha-view";

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">ガチャ</h1>
      <GachaView />
    </div>
  );
}
