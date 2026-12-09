import { notFound, redirect } from 'next/navigation';
import { readCrmHomePage } from '@/server/crm-home-actions';
import { readHubShell } from '@/server/shell-actions';
import { HomeScreen } from '@/screens/crm/HomeScreen';

export const dynamic = 'force-dynamic';

/* ClientDesk · Pagina principală (ClientDeskHome, S130; Lot CR-UI.1b). crm:read: the whole team;
   a member sees their own and the unassigned records, with their own numbers. Without the
   application active for the business, its page in the catalog. */
export default async function CrmHomePage() {
  const [page, shell] = await Promise.all([readCrmHomePage(), readHubShell()]);
  if (page.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled') redirect('/applications/crm');
  if (page.kind === 'forbidden') notFound();
  const firstName = (shell?.user.name ?? '').trim().split(/\s+/)[0] ?? '';
  return (
    <HomeScreen
      home={{ ...page.data.home, firstName }}
      growth={page.data.growth}
      role={page.data.role}
    />
  );
}
