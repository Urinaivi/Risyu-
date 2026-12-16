import { ExchangeView } from "@/components/gacha/exchange-view";

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">アイテム交換</h1>
      <ExchangeView />
    </div>
  );
}
