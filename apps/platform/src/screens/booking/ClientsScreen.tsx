'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import {
  BookingClientsView,
  defaultDir,
  type ClientsFilter,
  type ClientsRow,
  type ClientsSort,
} from '@ventora/booking/ui';
import {
  readClientsPage,
  type ClientsPageData,
  type ClientsQuery,
} from '@/server/booking-clients-actions';
import { useMode } from './useMode';

/* Lot B.7c — EasyBook · „Clienți” (BookingClients, S149). The search (after a short pause), the
   filter, the sort and the page live in the address; each change reads the page again from
   listClients, which decides on the server what a member sees. A row opens the client's card;
   „Programare nouă” opens BookingNew with the client. „Client nou” and „Importă clienți” are not
   drawn here: the form for a new client has no design yet (NECESITĂ DESIGN) and the import
   (BookingClientImport) has no server lot yet. */

const SEARCH_PAUSE_MS = 300;

function addressOf(q: ClientsQuery): string {
  const u = new URLSearchParams();
  if (q.query.trim()) u.set('q', q.query.trim());
  if (q.filter !== 'all') u.set('filter', q.filter);
  if (q.sort !== 'last_visit') u.set('sort', q.sort);
  if (q.dir !== defaultDir(q.sort)) u.set('dir', q.dir);
  if (q.page > 1) u.set('page', String(q.page));
  const s = u.toString();
  return s ? `/booking/clients?${s}` : '/booking/clients';
}

export function ClientsScreen({
  initial,
  query: initialQuery,
}: {
  initial: ClientsPageData | null;
  query: ClientsQuery;
}) {
  const router = useRouter();
  const mode = useMode();
  const locale = useLocale();
  const [data, setData] = useState(initial);
  const [q, setQ] = useState(initialQuery);
  const [text, setText] = useState(initialQuery.query);
  const [state, setState] = useState<'loading' | 'error' | null>(initial ? null : 'error');
  const seq = useRef(0);
  const first = useRef(true);

  const load = (next: ClientsQuery) => {
    const n = ++seq.current;
    setState('loading');
    void readClientsPage(next).then((r) => {
      if (n !== seq.current) return;
      if (r.kind === 'ok') {
        setData(r.data);
        setState(null);
      } else if (r.kind === 'signedOut') router.push('/sign-in');
      else setState('error');
    });
  };

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.history.replaceState(null, '', addressOf(q));
    load(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load reads only q
  }, [q]);

  // the search after a short pause, from the first page
  useEffect(() => {
    if (text === q.query) return;
    const id = setTimeout(() => setQ((x) => ({ ...x, query: text, page: 1 })), SEARCH_PAUSE_MS);
    return () => clearTimeout(id);
  }, [text, q.query]);

  const today = data?.today ?? '';
  const capital = (s: string) => `${s.charAt(0).toLocaleUpperCase(locale)}${s.slice(1)}`;
  const at = (date: string) => new Date(`${date}T12:00:00Z`);
  // „30 oct. 2026”
  const lastText = (date: string) =>
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(at(date));
  // „Joi, 5 nov., 14:30” this year, „Lun, 4 ian. 2027, 09:00” after
  const nextText = (date: string, time: string) =>
    `${capital(
      new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
        timeZone: 'UTC',
      }).format(at(date)),
    )}, ${time}`;

  const rows: ClientsRow[] = (data?.items ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    last: r.lastVisit ? lastText(r.lastVisit) : null,
    next: r.next ? nextText(r.next.date, r.next.time) : null,
    visits: r.visits,
    highRisk: r.highRisk,
    blocked: r.blocked,
  }));
  const open = (r: ClientsRow) => router.push(`/booking/clients/${r.id}`);
  const filtered = q.filter !== 'all' || !!q.query.trim();

  return (
    <BookingClientsView
      mode={mode}
      member={data ? data.scope !== 'all' : false}
      rows={rows}
      counts={state === 'error' || !data ? null : data.counts}
      filter={q.filter}
      onFilter={(filter: ClientsFilter) => setQ((x) => ({ ...x, filter, page: 1 }))}
      query={text}
      onQuery={setText}
      sort={q.sort}
      dir={q.dir}
      onSort={(sort: ClientsSort, dir) => setQ((x) => ({ ...x, sort, dir, page: 1 }))}
      page={q.page}
      total={data?.total ?? 0}
      onPage={(page) => setQ((x) => ({ ...x, page }))}
      state={state}
      onRetry={() => load(q)}
      onClearFilters={
        filtered
          ? () => {
              setText('');
              setQ((x) => ({ ...x, query: '', filter: 'all', page: 1 }));
            }
          : undefined
      }
      onRowClick={open}
      onOpen={open}
      onNewBooking={(r) => router.push(`/booking/new?client=${r.id}`)}
    />
  );
}
