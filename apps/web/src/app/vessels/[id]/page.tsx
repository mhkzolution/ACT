import { VesselsScreen } from "@/features/vessels/vessels-screen";

export default async function VesselDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <VesselsScreen mode="detail" vesselId={id} />;
}
