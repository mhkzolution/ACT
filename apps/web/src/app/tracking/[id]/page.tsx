import { TrackingOverviewScreen } from "@/features/tracking/tracking-overview-screen";

export default async function TrackingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TrackingOverviewScreen bookingId={id} />;
}
