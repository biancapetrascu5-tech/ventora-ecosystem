import { notFound, redirect } from 'next/navigation';
import { readResourcesPage } from '@/server/booking-resources-actions';
import { ResourcesScreen } from '@/screens/booking/ResourcesScreen';

export const dynamic = 'force-dynamic';

/* EasyBook · Setări › „Resurse” (BookingResources S124; Decision 7, screen 10). Only for
   booking:settings (owner, admin, application_manager); the others get 404. Without the
   application active for the business, its page in the catalog. */
export default async function BookingResourcesPage() {
  const page = await readResourcesPage();
  if (page.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled') redirect('/applications/booking');
  if (page.kind === 'forbidden') notFound();
  return <ResourcesScreen initial={page.data} />;
}
