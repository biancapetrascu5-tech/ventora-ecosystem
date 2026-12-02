import { notFound, redirect } from 'next/navigation';
import { readClosuresPage } from '@/server/booking-closures-actions';
import { ClosuresScreen } from '@/screens/booking/ClosuresScreen';

export const dynamic = 'force-dynamic';

/* EasyBook · Setări › General › „Zile libere” (BookingClosures S150; screen 7, lot C). Only for
   booking:settings (owner, admin, application_manager); the others get 404. The business's hours
   of „General” are another screen (NEFĂCUT in this lot). */
export default async function BookingGeneralPage() {
  const page = await readClosuresPage();
  if (page.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled') redirect('/applications/booking');
  if (page.kind === 'forbidden') notFound();
  return <ClosuresScreen initial={page.data} />;
}
