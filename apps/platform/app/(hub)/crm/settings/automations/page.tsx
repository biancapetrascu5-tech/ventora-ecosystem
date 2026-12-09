import { notFound, redirect } from 'next/navigation';
import { readCrmAutomationsPage } from '@/server/crm-actions';
import { AutomationsScreen } from '@/screens/crm/AutomationsScreen';

export const dynamic = 'force-dynamic';

/* ClientDesk · Setări › Automatizări (ClientDeskAutomations, S133; Lot CR-UI.1 with the CR.13b
   views). Only crm:settings with the owner or admin role (decision 08.12.2026); the others get
   404. Without the application active for the business, its page in the catalog. */
export default async function CrmAutomationsPage() {
  const page = await readCrmAutomationsPage();
  if (page.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled') redirect('/applications/crm');
  if (page.kind === 'forbidden') notFound();
  return <AutomationsScreen initial={page.data} />;
}
