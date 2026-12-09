import { CarriersScreen } from "@/features/carriers/carriers-screen";

export default async function CarrierDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CarriersScreen mode="detail" carrierId={id} />;
}
