import { MonthlyPoolsScreen } from "@/features/spare-space/monthly-pools-screen";

export default async function MonthlyPoolDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MonthlyPoolsScreen mode="detail" poolId={id} />;
}
