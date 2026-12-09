import { PartiesScreen } from "@/features/parties/parties-screen";

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PartiesScreen kind="customer" mode="detail" partyId={id} />;
}
