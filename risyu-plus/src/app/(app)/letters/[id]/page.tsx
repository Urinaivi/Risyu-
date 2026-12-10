import { LetterDetail } from "@/components/letters/letter-pages";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LetterDetail id={id} />;
}
