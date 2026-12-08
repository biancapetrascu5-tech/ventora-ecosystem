'use client';

import { useTranslations } from 'next-intl';
import {
  Button,
  DataTable,
  PageHeader,
  Select,
  Sheet,
  SheetSection,
  StatusPill,
  type DataTableColumn,
  type DataTableLabels,
  type IconName,
  type StatusPillTone,
} from '@ventora/ui';
import { Info, useAutomationTexts } from './CrmAutomationsView';
import {
  AUTOMATION_ORDER,
  didKey,
  reasonKey,
  type AutomationCode,
  type AutomationItem,
  type AutomationRunItem,
  type AutomationRunResult,
  type ScreenMode,
} from './automations-format';
import s from './automations.module.css';

/* ClientDeskAutomations (S133) · „Istoricul rulărilor”: filtered by automation and result; for
   whom, what it did, when, the result („Făcut”, „Sărit”, „Eșuat”) with the reason under it. The
   commercial e-mails skip contacts without consent (the shield line). 50 per page: „Încarcă mai
   multe” (NECESITĂ DESIGN: the preview shows one page). */

export type RunFilter = { code: AutomationCode | 'all'; result: AutomationRunResult | 'all' };

const RS: Record<AutomationRunResult, [StatusPillTone, IconName]> = {
  done: ['done', 'check'],
  skipped: ['neutral', 'minus'],
  failed: ['danger', 'circle-alert'],
};

export type CrmAutomationRunsViewProps = {
  mode: ScreenMode;
  /** For the names in the filter and the rows (with their numbers). */
  automations: Pick<AutomationItem, 'code' | 'settings' | 'runs30d'>[];
  runs: AutomationRunItem[];
  filter: RunFilter;
  onFilter?: (f: RunFilter) => void;
  now: Date;
  timeZone?: string;
  onSettings?: () => void;
  onAutomations?: () => void;
  onRow?: (run: AutomationRunItem) => void;
  /** Another page exists. */
  onMore?: () => void;
  loading?: boolean;
  loadingMore?: boolean;
};

export function useCrmTableLabels(): DataTableLabels {
  const t = useTranslations('ui');
  return {
    selectedN: (n) => t('selectedN', { n }),
    clearSelection: t('clearSelection'),
    selectAll: t('selectAll'),
    selectRow: t('selectRow'),
    sortAsc: t('sortAsc'),
    sortDesc: t('sortDesc'),
    rowActions: t('rowActions'),
    pagination: {
      range: (from, to, total) => t('rangeOf', { from, to, total }),
      pageOf: (n, total) => t('pageOf', { n, total }),
      rowsPerPage: t('rowsPerPage'),
      prevPage: t('prevPage'),
      nextPage: t('nextPage'),
    },
  };
}

export function CrmAutomationRunsView(p: CrmAutomationRunsViewProps) {
  const { t, title, when } = useAutomationTexts();
  const crm = useTranslations('crm');
  const labels = useCrmTableLabels();
  const mob = p.mode === 'mobile';
  const byCode = new Map(p.automations.map((a) => [a.code, a]));
  const nameOf = (code: AutomationCode) => title(byCode.get(code) ?? { code, settings: {} });
  const total = p.automations.reduce((n, a) => n + a.runs30d, 0);
  const link = (label: string, on?: () => void) =>
    on
      ? { label, href: '#', onClick: (ev: React.MouseEvent) => (ev.preventDefault(), on()) }
      : { label };
  const columns: DataTableColumn<AutomationRunItem>[] = [
    {
      key: 'subject',
      header: t('col.contact'),
      primary: true,
      render: (r) => (
        <span className={s.namecol}>
          <span className="body-strong">{r.subjectName ?? t('gone')}</span>
          <span className="body-small muted">{nameOf(r.code)}</span>
        </span>
      ),
    },
    {
      key: 'did',
      header: t('col.did'),
      secondary: true,
      render: (r) => <span className="body-small">{t(`did.${r.code}.${didKey(r)}`)}</span>,
    },
    {
      key: 'when',
      header: t('col.when'),
      optional: true,
      width: '128px',
      render: (r) => (
        <span className="body-small muted">{when(r.createdAt, p.now, p.timeZone)}</span>
      ),
    },
    {
      key: 'result',
      header: t('col.state'),
      trailing: true,
      width: '220px',
      render: (r) => {
        const why = reasonKey(r.reason);
        return (
          <span className={`${s.namecol} ${s.namecolEnd}`}>
            <StatusPill tone={RS[r.result][0]} icon={RS[r.result][1]}>
              {t(`st.${r.result}`)}
            </StatusPill>
            {why ? <span className="caption muted">{t(`why.${why}`)}</span> : null}
          </span>
        );
      },
    },
  ];
  const padded = (node: React.ReactNode) => (mob ? <div className={s.pad}>{node}</div> : node);
  return (
    <>
      <PageHeader
        breadcrumbs={
          mob
            ? undefined
            : [
                link(crm('settings.title'), p.onSettings),
                link(t('title'), p.onAutomations),
                { label: t('history') },
              ]
        }
        title={t('history')}
        description={mob ? undefined : t('histLead')}
      />
      <div className={`${s.body} ${mob ? s.m : ''}`}>
        <div className={`${s.tools} ${mob ? s.m : ''}`}>
          <div className={s.filterCode}>
            <Select
              size="sm"
              aria-label={t('title')}
              value={p.filter.code}
              options={[
                { value: 'all', label: t('allAutos') },
                ...AUTOMATION_ORDER.map((c) => ({ value: c, label: nameOf(c) })),
              ]}
              onChange={(v) => p.onFilter?.({ ...p.filter, code: v as RunFilter['code'] })}
            />
          </div>
          <div className={s.filterState}>
            <Select
              size="sm"
              aria-label={t('col.state')}
              value={p.filter.result}
              options={(['all', 'done', 'skipped', 'failed'] as const).map((v) => ({
                value: v,
                label: t(`st.${v}`),
              }))}
              onChange={(v) => p.onFilter?.({ ...p.filter, result: v as RunFilter['result'] })}
            />
          </div>
        </div>
        <Sheet>
          <SheetSection title={t('histCount', { n: total })}>
            <DataTable
              caption={t('history')}
              columns={columns}
              rows={p.runs}
              rowKey={(r) => r.id}
              onRowClick={p.onRow}
              loading={p.loading}
              labels={labels}
              empty={t('histEmpty')}
            />
            {p.onMore ? (
              <div className={s.more}>
                <Button variant="quiet" onPress={p.onMore} isPending={p.loadingMore}>
                  {t('more')}
                </Button>
              </div>
            ) : null}
          </SheetSection>
        </Sheet>
        {padded(<Info icon="shield">{t('histConsent')}</Info>)}
      </div>
    </>
  );
}
