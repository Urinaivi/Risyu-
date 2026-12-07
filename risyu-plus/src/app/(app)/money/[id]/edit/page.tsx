import { EditEntry } from "@/components/money/edit-entry";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditEntry id={id} />;
}
