import { ContactsScreen } from "@/features/contacts/contacts-screen";

export default async function ContactDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ContactsScreen mode="detail" contactId={id} />;
}
