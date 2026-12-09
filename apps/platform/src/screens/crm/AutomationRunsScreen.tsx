'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CrmAutomationRunsView, type RunFilter } from '@ventora/crm/ui';
import { useMode } from '@/screens/booking/useMode';
import { readCrmAutomationRuns, type RunsPageData } from '@/server/crm-actions';

/* Lot CR-UI.1 — ClientDesk · Setări › Automatizări › „Istoricul rulărilor” (S133). The filters
   reload the first page; „Încarcă mai multe” (decision 09.12.2026: PROPUS, for design) adds the
   next 50 with the cursor of the last row. A failed load keeps what is shown. */

export function AutomationRunsScreen({ initial }: { initial: RunsPageData }) {
  const router = useRouter();
  const mode = useMode();
  const [filter, setFilter] = useState<RunFilter>(initial.filter);
  const [runs, setRuns] = useState(initial.runs);
  const [next, setNext] = useState(initial.next);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // only the answer to the latest filter counts
  const seq = useRef(0);
  const now = new Date();

  const load = async (f: RunFilter, before: string | null) =>
    readCrmAutomationRuns({
      code: f.code === 'all' ? null : f.code,
      result: f.result === 'all' ? null : f.result,
      before,
    });

  const onFilter = async (f: RunFilter) => {
    setFilter(f);
    const mine = ++seq.current;
    setLoading(true);
    const r = await load(f, null);
    if (mine !== seq.current) return;
    setLoading(false);
    if (r.ok) {
      setRuns(r.value.runs);
      setNext(r.value.next);
    }
  };

  const onMore = async () => {
    if (!next) return;
    const mine = seq.current;
    setLoadingMore(true);
    const r = await load(filter, next);
    if (mine !== seq.current) return;
    setLoadingMore(false);
    if (r.ok) {
      setRuns((list) => [...list, ...r.value.runs]);
      setNext(r.value.next);
    }
  };

  return (
    <CrmAutomationRunsView
      mode={mode}
      automations={initial.automations}
      runs={runs}
      filter={filter}
      onFilter={(f) => void onFilter(f)}
      now={now}
      timeZone={initial.timeZone}
      onAutomations={() => router.push('/crm/settings/automations')}
      onMore={next ? () => void onMore() : undefined}
      loading={loading}
      loadingMore={loadingMore}
    />
  );
}
