import { ActualBookingsScreen } from "@/features/spare-space/actual-bookings-screen";

export default async function ActualBookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ActualBookingsScreen mode="detail" bookingId={id} />;
}
