import { notFound, redirect } from 'next/navigation';
import { readOnlinePage } from '@/server/booking-online-actions';
import { OnlineScreen } from '@/screens/booking/OnlineScreen';

export const dynamic = 'force-dynamic';

/* EasyBook · Setări · „Rezervări online” (BookingOnlineSettings, S146; Decision 7, screen 8).
   booking:read opens it; without booking:settings it is read only (S146 frame 4). Without the
   application active for the business, its page in the catalog. */
export default async function BookingOnlinePage() {
  const page = await readOnlinePage();
  if (page.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled') redirect('/applications/booking');
  if (page.kind === 'forbidden') notFound();
  return <OnlineScreen initial={page.data} />;
}
