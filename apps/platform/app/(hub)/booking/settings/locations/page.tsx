import { notFound, redirect } from 'next/navigation';
import { readLocationsPage } from '@/server/booking-locations-actions';
import { LocationsScreen } from '@/screens/booking/LocationsScreen';

export const dynamic = 'force-dynamic';

/* EasyBook · Setări › „Locații” (BookingLocations S150; screen 7, lot C). Only for booking:settings
   (owner, admin, application_manager); the others get 404. Without the application active for the
   business, its page in the catalog. */
export default async function BookingLocationsPage() {
  const page = await readLocationsPage();
  if (page.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled') redirect('/applications/booking');
  if (page.kind === 'forbidden') notFound();
  return <LocationsScreen initial={page.data} />;
}
