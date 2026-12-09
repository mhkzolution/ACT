import { PartiesScreen } from "@/features/parties/parties-screen";

export default async function ShipperDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PartiesScreen kind="shipper" mode="detail" partyId={id} />;
}
