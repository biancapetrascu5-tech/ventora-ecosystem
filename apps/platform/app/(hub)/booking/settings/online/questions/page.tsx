import { notFound, redirect } from 'next/navigation';
import { readFormsPage } from '@/server/booking-forms-actions';
import { FormsScreen } from '@/screens/booking/FormsScreen';

export const dynamic = 'force-dynamic';

/* EasyBook · Setări › Rezervări online › „Întrebări la rezervare” (BookingCustomForms, S127 / S146;
   server B.12). Only for booking:settings; the others get 404. BookingOnlineSettings (S146) links
   here („Întrebări la rezervare”). */
export default async function BookingFormsPage() {
  const page = await readFormsPage();
  if (page.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled') redirect('/applications/booking');
  if (page.kind === 'forbidden') notFound();
  return <FormsScreen initial={page.data} />;
}
