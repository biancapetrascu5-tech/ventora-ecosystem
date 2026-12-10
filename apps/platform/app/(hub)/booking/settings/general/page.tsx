import { notFound, redirect } from 'next/navigation';
import { readClosuresPage } from '@/server/booking-closures-actions';
import { readGeneralPage } from '@/server/booking-general-actions';
import { GeneralScreen } from '@/screens/booking/GeneralScreen';

export const dynamic = 'force-dynamic';

/* EasyBook · Setări › General (Decision 7, screen 9): the business's hours, the booking rules, the
   behaviour note (S139) and „Zile libere” (BookingClosures S150, lot C). Only for booking:settings
   (owner, admin, application_manager); the others get 404. */
export default async function BookingGeneralPage() {
  const [page, closures] = await Promise.all([readGeneralPage(), readClosuresPage()]);
  if (page.kind === 'signedOut' || closures.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled' || closures.kind === 'notEnabled')
    redirect('/applications/booking');
  if (page.kind === 'forbidden' || closures.kind === 'forbidden') notFound();
  return <GeneralScreen initial={page.data} closures={closures.data} />;
}
