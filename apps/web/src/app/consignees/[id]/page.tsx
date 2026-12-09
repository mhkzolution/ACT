import { PartiesScreen } from "@/features/parties/parties-screen";

export default async function ConsigneeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PartiesScreen kind="consignee" mode="detail" partyId={id} />;
}
