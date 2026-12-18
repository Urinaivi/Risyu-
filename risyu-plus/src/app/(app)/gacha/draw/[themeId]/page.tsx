import { ThemeDetail } from "@/components/gacha/theme-detail";

export default async function Page({ params }: { params: Promise<{ themeId: string }> }) {
  const { themeId } = await params;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold text-primary">ガチャ詳細</h1>
      <ThemeDetail themeId={themeId} />
    </div>
  );
}
