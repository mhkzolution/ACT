import { SpareBookingsScreen } from "@/features/spare-space/spare-bookings-screen";

export default async function SpareBookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SpareBookingsScreen mode="detail" bookingId={id} />;
}
