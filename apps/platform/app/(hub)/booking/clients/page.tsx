import { notFound, redirect } from 'next/navigation';
import {
  readClientsPage,
  type ClientsFilterParam,
  type ClientsQuery,
  type ClientsSortParam,
} from '@/server/booking-clients-actions';
import { ClientsScreen } from '@/screens/booking/ClientsScreen';

export const dynamic = 'force-dynamic';

/* EasyBook · „Clienți” (BookingClients, S149; Lot B.7c). booking:read; which clients a member sees
   is decided by listClients on the server. A value outside the lists in the address falls back to
   the default. */
type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);
const FILTERS: ClientsFilterParam[] = ['all', 'upcoming', 'high_risk', 'blocked', 'inactive'];
const SORTS: ClientsSortParam[] = ['last_visit', 'name', 'visits', 'next'];

export default async function BookingClientsPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const sort = (SORTS as string[]).includes(one(s.sort) ?? '')
    ? (one(s.sort) as ClientsSortParam)
    : 'last_visit';
  const dirParam = one(s.dir);
  const page = Number(one(s.page) ?? '1');
  const query: ClientsQuery = {
    query: (one(s.q) ?? '').slice(0, 120),
    filter: (FILTERS as string[]).includes(one(s.filter) ?? '')
      ? (one(s.filter) as ClientsFilterParam)
      : 'all',
    sort,
    dir:
      dirParam === 'asc' || dirParam === 'desc'
        ? dirParam
        : sort === 'name' || sort === 'next'
          ? 'asc'
          : 'desc',
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
  let r = await readClientsPage(query);
  // a member with a risk / blocked filter in the address: the server refuses it, show all
  if (r.kind === 'failed' && (query.filter === 'high_risk' || query.filter === 'blocked')) {
    query.filter = 'all';
    r = await readClientsPage(query);
  }
  if (r.kind === 'signedOut') redirect('/sign-in');
  if (r.kind === 'notEnabled') redirect('/applications/booking');
  if (r.kind === 'forbidden') notFound();
  return <ClientsScreen initial={r.kind === 'ok' ? r.data : null} query={query} />;
}
