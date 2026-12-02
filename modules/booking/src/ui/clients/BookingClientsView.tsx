'use client';

import { useTranslations } from 'next-intl';
import {
  Avatar,
  Badge,
  Button,
  DataTable,
  EmptyState,
  Input,
  Notice,
  PageHeader,
  Select,
  StatusPill,
  Tabs,
  type DataTableAction,
  type DataTableColumn,
  type DataTableSort,
} from '@ventora/ui';
import type { ScreenMode } from '../services/BookingServicesView';
import { useTableLabels } from '../services/texts';
import { ListEmptyFiltered } from '../states/BookingStates';
import s from './clients.module.css';

/* BookingClients (S149; Lot B.7c) — EasyBook · „Clienți” (/booking/clients). The page header
   („Importă clienți” and „Client nou”), for a member the Notice „Vezi doar clienții…”, the filter
   Tabs with their counts, the search and „Sortează după”, the DataTable (name with avatar, phone,
   last visit, next appointment, visits, the note) sorted from the column header, the row menu
   („Deschide fișa”, „Programare nouă”) and the pages of 20. A member has no note column, no
   „Risc ridicat” / „Blocați” filters and no import: what they see comes from the server
   (listClients), the screen only draws it. Every action is drawn only when the page passes its
   handler. */

export type ClientsFilter = 'all' | 'upcoming' | 'high_risk' | 'blocked' | 'inactive';
export type ClientsSort = 'last_visit' | 'name' | 'visits' | 'next';

export type ClientsRow = {
  id: string;
  name: string;
  phone: string | null;
  /** „30 oct. 2026”, or null („Încă nu a venit”). */
  last: string | null;
  /** „Joi, 5 nov., 14:30”, or null („Nicio programare”). */
  next: string | null;
  visits: number;
  highRisk: boolean;
  blocked: boolean;
};

export type ClientsCounts = {
  all: number;
  upcoming: number;
  highRisk: number | null;
  blocked: number | null;
  inactive: number;
};

export type BookingClientsViewProps = {
  mode: ScreenMode;
  /** A member: only their clients, no note, no risk / blocked filters, no import. */
  member: boolean;
  rows: ClientsRow[];
  /** null after an error (the tabs show no numbers); while loading, the last ones. */
  counts: ClientsCounts | null;
  filter: ClientsFilter;
  onFilter?: (f: ClientsFilter) => void;
  query: string;
  onQuery?: (q: string) => void;
  sort: ClientsSort;
  dir: 'asc' | 'desc';
  onSort?: (sort: ClientsSort, dir: 'asc' | 'desc') => void;
  page: number;
  /** The rows of the chosen filter. */
  total: number;
  onPage?: (p: number) => void;
  state?: 'loading' | 'error' | null;
  onRetry?: () => void;
  onClearFilters?: () => void;
  onRowClick?: (row: ClientsRow) => void;
  activeRow?: string | null;
  onOpen?: (row: ClientsRow) => void;
  onNewBooking?: (row: ClientsRow) => void;
  onNew?: () => void;
  onImport?: () => void;
};

export const CLIENTS_PAGE_SIZE = 20;

// the DataTable column ↔ the server's sort
const COL_OF: Record<ClientsSort, string> = {
  last_visit: 'last',
  next: 'next',
  visits: 'visits',
  name: 'name',
};
const SORT_OF: Record<string, ClientsSort> = {
  last: 'last_visit',
  next: 'next',
  visits: 'visits',
  name: 'name',
};
/** The direction a sort starts with (the server's default). */
export const defaultDir = (sort: ClientsSort): 'asc' | 'desc' =>
  sort === 'name' || sort === 'next' ? 'asc' : 'desc';

export function BookingClientsView(p: BookingClientsViewProps) {
  const t = useTranslations('booking');
  const labels = useTableLabels();
  const mobile = p.mode === 'mobile';
  const c = p.counts;
  const tabs = [
    { id: 'all', label: t('clients.f.all'), count: c?.all },
    { id: 'upcoming', label: t('clients.f.upcoming'), count: c?.upcoming },
    ...(p.member
      ? []
      : [
          {
            id: 'high_risk',
            label: t('client.risk'),
            count: c?.highRisk ?? undefined,
            countTone: c && !p.state && c.all > 0 ? ('attention' as const) : undefined,
          },
          { id: 'blocked', label: t('clients.f.blocked'), count: c?.blocked ?? undefined },
          { id: 'inactive', label: t('clients.f.inactive'), count: c?.inactive },
        ]),
  ];
  const sortOptions = [
    { value: 'last_visit', label: t('clients.col.last') },
    { value: 'next', label: t('clients.col.next') },
    { value: 'visits', label: t('clients.sort.visits') },
    { value: 'name', label: t('clients.sort.name') },
  ];
  const q = p.query.trim();
  const toolbar = (
    <div className={`${s.tools} ${mobile ? s.toolsM : ''}`}>
      <Tabs
        items={tabs}
        size="sm"
        label={t('clients.title')}
        selectedKey={p.filter}
        onSelectionChange={(k) => p.onFilter?.(String(k) as ClientsFilter)}
      />
      <div className={s.row}>
        <div className={s.search}>
          <Input
            icon="search"
            size="sm"
            value={p.query}
            placeholder={t('clients.search')}
            aria-label={t('clients.search')}
            clearable={!!q}
            onClear={() => p.onQuery?.('')}
            onChange={(e) => p.onQuery?.(e.target.value)}
          />
        </div>
        <div className={s.sort}>
          <Select
            size="sm"
            icon="arrow-up-down"
            aria-label={t('clients.sortBy')}
            options={sortOptions}
            value={p.sort}
            onChange={(v) => p.onSort?.(v as ClientsSort, defaultDir(v as ClientsSort))}
          />
        </div>
      </div>
    </div>
  );
  const muted = (text: string) => <span className={s.muted}>{text}</span>;
  const columns: DataTableColumn<ClientsRow>[] = [
    {
      key: 'name',
      header: t('clients.col.name'),
      primary: true,
      sortable: true,
      render: (r) => (
        <span className={s.name}>
          <Avatar name={r.name} size="sm" />
          <span>{r.name}</span>
        </span>
      ),
    },
    {
      key: 'phone',
      header: t('clients.col.phone'),
      secondary: true,
      render: (r) =>
        mobile
          ? `${r.phone ?? ''}${r.phone ? ' · ' : ''}${r.next ?? t('clients.noNext')}`
          : r.phone,
    },
    {
      key: 'last',
      header: t('clients.col.last'),
      sortable: true,
      optional: true,
      render: (r) => r.last ?? muted(t('clients.never')),
    },
    {
      key: 'next',
      header: t('clients.col.next'),
      sortable: true,
      render: (r) => r.next ?? muted(t('clients.noNext')),
    },
    {
      key: 'visits',
      header: t('clients.col.visits'),
      sortable: true,
      align: 'end',
      optional: true,
      render: (r) => r.visits,
    },
  ];
  if (!p.member) {
    columns.push({
      key: 'note',
      header: t('clients.col.note'),
      trailing: true,
      render: (r) =>
        r.blocked ? (
          <Badge>{t('clients.blocked')}</Badge>
        ) : r.highRisk ? (
          <StatusPill tone="attention" icon="triangle-alert">
            {t('client.risk')}
          </StatusPill>
        ) : null,
    });
  }
  const rowActions =
    p.onOpen || p.onNewBooking
      ? (r: ClientsRow): DataTableAction[] => [
          ...(p.onOpen
            ? [
                {
                  label: t('clients.open'),
                  icon: 'arrow-right' as const,
                  onClick: () => p.onOpen?.(r),
                },
              ]
            : []),
          ...(p.onNewBooking
            ? [
                {
                  label: t('client.newBooking'),
                  icon: 'plus' as const,
                  onClick: () => p.onNewBooking?.(r),
                },
              ]
            : []),
        ]
      : undefined;
  const emptyAll = !!c && c.all === 0 && !q;
  let empty;
  if (p.state === 'error') {
    empty = (
      <EmptyState
        size="sm"
        icon="triangle-alert"
        title={t('clients.error.title')}
        description={t('clients.error.body')}
        actions={
          p.onRetry ? (
            <Button size="sm" icon="refresh-cw" onPress={p.onRetry}>
              {t('clients.retry')}
            </Button>
          ) : undefined
        }
      />
    );
  } else if (emptyAll) {
    empty = p.member ? (
      <EmptyState
        size="md"
        icon="users"
        title={t('clients.emptyMember.title')}
        description={t('clients.emptyMember.body')}
      />
    ) : (
      <EmptyState
        size="md"
        icon="users"
        title={t('clients.empty.title')}
        description={t('clients.empty.body')}
        actions={
          p.onNew || p.onImport ? (
            <>
              {p.onNew && (
                <Button variant="primary" icon="plus" size="sm" onPress={p.onNew}>
                  {t('clients.new')}
                </Button>
              )}
              {p.onImport && (
                <Button icon="upload" size="sm" onPress={p.onImport}>
                  {t('clients.import')}
                </Button>
              )}
            </>
          ) : undefined
        }
      />
    );
  } else if (q) {
    empty = (
      <EmptyState
        size="sm"
        icon="search"
        title={t('clients.noResults', { q })}
        description={t('clients.noResultsBody')}
        actions={
          p.onClearFilters ? (
            <Button size="sm" variant="quiet" icon="x" onPress={p.onClearFilters}>
              {t('clients.clearFilters')}
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    empty = <ListEmptyFiltered onClear={p.onClearFilters} />;
  }
  const actions =
    emptyAll && !p.member ? undefined : (
      <>
        {!p.member && p.onImport && (
          <Button
            icon="upload"
            onPress={p.onImport}
            aria-label={mobile ? t('clients.import') : undefined}
          >
            {mobile ? null : t('clients.import')}
          </Button>
        )}
        {p.onNew && (
          <Button variant="primary" icon="plus" onPress={p.onNew}>
            {t('clients.new')}
          </Button>
        )}
      </>
    );
  const blocked = p.state === 'error' || p.state === 'loading';
  return (
    <>
      <PageHeader
        title={t('clients.title')}
        description={p.member ? t('clients.leadMember') : t('clients.lead')}
        actions={actions}
      />
      <div className={s.body}>
        {p.member && (
          <Notice tone="neutral" icon="eye-off" className={mobile ? s.noticeM : undefined}>
            {t('clients.memberNote')}
          </Notice>
        )}
        <DataTable
          caption={t('clients.count', { n: c?.all ?? 0 })}
          columns={columns}
          rows={blocked ? [] : p.rows}
          rowKey={(r) => r.id}
          loading={p.state === 'loading'}
          loadingRows={6}
          sort={{ key: COL_OF[p.sort], dir: p.dir }}
          onSortChange={(x: DataTableSort | null) => {
            const next = x ? SORT_OF[x.key] : undefined;
            if (next) p.onSort?.(next, x!.dir);
          }}
          onRowClick={p.onRowClick}
          activeRow={p.activeRow ?? undefined}
          rowActions={rowActions}
          toolbar={toolbar}
          empty={empty}
          labels={labels}
          pagination={
            p.rows.length && !p.state
              ? {
                  page: p.page,
                  pageSize: CLIENTS_PAGE_SIZE,
                  total: p.total,
                  onPageChange: (n) => p.onPage?.(n),
                }
              : undefined
          }
        />
      </div>
    </>
  );
}
