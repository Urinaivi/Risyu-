import { PlayView } from "@/components/gacha/play-view";

export default async function Page({ params, searchParams }: { params: Promise<{ themeId: string }>; searchParams: Promise<{ count?: string }> }) {
  const { themeId } = await params;
  const { count } = await searchParams;
  return <PlayView themeId={themeId} count={count === "10" ? 10 : 1} />;
}
