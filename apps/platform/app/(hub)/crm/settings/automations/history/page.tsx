import { notFound, redirect } from 'next/navigation';
import { AUTOMATION_ORDER, type AutomationCode } from '@ventora/crm/ui';
import { readCrmAutomationRunsPage } from '@/server/crm-actions';
import { AutomationRunsScreen } from '@/screens/crm/AutomationRunsScreen';

export const dynamic = 'force-dynamic';

/* ClientDesk · Setări › Automatizări › „Istoricul rulărilor” (S133; Lot CR-UI.1). `?code=`: the
   automation whose Drawer opened it (an unknown code shows all). Same access as Automatizări. */
export default async function CrmAutomationRunsPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const asked = (await searchParams).code;
  const code = AUTOMATION_ORDER.find((c): c is AutomationCode => c === asked) ?? null;
  const page = await readCrmAutomationRunsPage(code);
  if (page.kind === 'signedOut') redirect('/sign-in');
  if (page.kind === 'notEnabled') redirect('/applications/crm');
  if (page.kind === 'forbidden') notFound();
  return <AutomationRunsScreen initial={page.data} />;
}
