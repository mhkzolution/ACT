import { FreightBookingsScreen } from "@/features/freight-bookings/freight-bookings-screen";

export default async function FreightBookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FreightBookingsScreen mode="detail" bookingId={id} />;
}
