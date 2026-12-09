import { VoyagesScreen } from "@/features/voyages/voyages-screen";

export default async function VoyageDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <VoyagesScreen mode="detail" voyageId={id} />;
}
