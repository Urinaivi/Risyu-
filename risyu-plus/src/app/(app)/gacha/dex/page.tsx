import { DexView } from "@/components/gacha/dex-view";

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">図鑑</h1>
      <DexView />
    </div>
  );
}
