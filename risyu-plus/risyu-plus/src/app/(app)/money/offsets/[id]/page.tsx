import { OffsetDetail } from "@/components/money/offset-pages";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OffsetDetail id={id} />;
}
