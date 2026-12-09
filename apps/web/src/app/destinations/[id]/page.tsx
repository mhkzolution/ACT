import { DestinationsScreen } from "@/features/destinations/destinations-screen";

export default async function DestinationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DestinationsScreen mode="detail" destinationId={id} />;
}
