import { AlbumView } from "@/components/gacha/album-view";

export default function Page() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">ガチャアルバム</h1>
      <AlbumView />
    </div>
  );
}
