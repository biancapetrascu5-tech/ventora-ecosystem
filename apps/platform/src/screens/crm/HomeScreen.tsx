'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { CrmHomeView, type HomeData, type HomeTask, type SubjectRef } from '@ventora/crm/ui';
import { useMode } from '@/screens/booking/useMode';
import type { GrowthSlotView } from '@/server/growth-slot';
import { completeCrmTask } from '@/server/crm-home-actions';
import { GrowthRecommendation } from '../growth/GrowthRecommendation';

/* Lot CR-UI.1b — ClientDesk · Pagina principală (ClientDeskHome, S130). „Gata” ticks an overdue
   task off and reloads the page; „Deschide”, „Răspunde”, „Contact nou” and „Importă din CSV”
   open the routes of their lots (CR-UI.2–8), which answer 404 until then (as EasyBook S123-9).
   The Growth recommendation only for the owner and the admins (read on the server). */

const continueHref = (v: GrowthSlotView) =>
  v.app ? `/applications/${v.app}` : v.kind === 'addon' ? '/admin/plan' : '/catalog';

const SUBJECT_ROUTE: Record<SubjectRef['type'], string> = {
  contact: '/crm/contacts',
  company: '/crm/companies',
  lead: '/crm/leads',
  deal: '/crm/deals',
};

export function HomeScreen({
  home,
  growth,
  role,
}: {
  home: HomeData;
  growth: GrowthSlotView | null;
  role: string;
}) {
  const router = useRouter();
  const mode = useMode();
  const t = useTranslations('crm.home');
  const [toast, setToast] = useState<{ title: string; tone?: 'done' | 'danger' } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const done = async (task: HomeTask) => {
    if (busy) return;
    setBusy(task.id);
    const ok = await completeCrmTask(task.id);
    setBusy(null);
    setToast(ok ? { title: t('doneToast') } : { title: t('err.failed'), tone: 'danger' });
    if (ok) router.refresh();
  };

  return (
    <CrmHomeView
      mode={mode}
      data={home}
      now={new Date()}
      growth={
        growth ? (
          <GrowthRecommendation
            view={growth}
            role={role}
            onContinue={(v) => router.push(continueHref(v))}
          />
        ) : null
      }
      onNewContact={() => router.push('/crm/contacts/new')}
      onImport={() => router.push('/crm/contacts/import')}
      onTaskDone={(task) => void done(task)}
      onOpenTask={(task) =>
        router.push(
          task.subject
            ? `${SUBJECT_ROUTE[task.subject.type]}/${task.subject.id}`
            : '/crm/activities',
        )
      }
      onReply={(lead) => router.push(`/crm/leads/${lead.id}`)}
      onOpenDeal={(deal) => router.push(`/crm/deals/${deal.id}`)}
      toast={toast ? { ...toast, onDismiss: () => setToast(null) } : null}
    />
  );
}
