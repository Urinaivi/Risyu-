import { DressView } from "@/components/gacha/dress-view";

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">着せ替え</h1>
      <DressView />
    </div>
  );
}
