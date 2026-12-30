import { BaristaDex } from "@/components/gacha/barista-dex";

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">バリスタEveryday 図鑑</h1>
      <BaristaDex />
    </div>
  );
}
