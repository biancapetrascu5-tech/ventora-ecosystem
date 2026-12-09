'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AttentionList,
  Button,
  EmptyState,
  GrowthSlot,
  Notice,
  PageHeader,
  Sheet,
  SheetSection,
  Stat,
  Toast,
  type AttentionItem,
} from '@ventora/ui';
import type { ScreenMode } from '../automations/automations-format';
import {
  agoParts,
  deltaText,
  dueParts,
  greetingKey,
  KIND_ICON,
  longDay,
  moneyText,
  monthNames,
  type HomeData,
  type HomeDeal,
  type HomeLead,
  type HomeTask,
} from './home-format';
import s from './home.module.css';

/* ClientDeskHome (S130, CR-UI.1b) — the home page: the greeting and the day, „Contact nou”; four
   Stat tiles (contacts added this month against last month — „Contactele mele” for a member —,
   open leads, deals in progress with their value, overdue tasks, attention when not zero); „Au
   nevoie de tine” (overdue tasks, leads with no reply after 24 hours, deals stuck 14 days; „Totul
   e la zi” when none); the side column: the GrowthSlot (nothing drawn when empty) and „Azi”. First
   day: no contacts. A member: the note and their own numbers, no stuck deals. Props only. */

export type CrmHomeViewProps = {
  mode: ScreenMode;
  data: HomeData;
  now: Date;
  /** The Growth recommendation (RecommendationCard), or null: the slot draws nothing. */
  growth?: ReactNode;
  onNewContact?: () => void;
  onImport?: () => void;
  onTaskDone?: (task: HomeTask) => void;
  onOpenTask?: (task: HomeTask) => void;
  onReply?: (lead: HomeLead) => void;
  onOpenDeal?: (deal: HomeDeal) => void;
  toast?: { title: string; tone?: 'done' | 'danger'; onDismiss?: () => void } | null;
  /** Drawn in a gallery frame (the toast stays in the frame). */
  framed?: boolean;
};

export function CrmHomeView(p: CrmHomeViewProps) {
  const t = useTranslations('crm.home');
  const ui = useTranslations('ui');
  const locale = useLocale();
  const d = p.data;
  const mob = p.mode === 'mobile';
  const desk = p.mode === 'desktop';
  const padded = (node: ReactNode) => (mob ? <div className={s.pad}>{node}</div> : node);
  const day = longDay(d.today, locale);
  const header = (
    <PageHeader
      title={t(greetingKey(d.time), { name: d.firstName })}
      description={t(d.member ? 'leadMember' : 'lead', { day })}
      actions={
        mob ? undefined : (
          <Button variant="primary" icon="user-plus" onPress={p.onNewContact}>
            {t('newContact')}
          </Button>
        )
      }
    />
  );
  const toast = p.toast ? (
    <div className={`${s.toast} ${mob ? s.m : ''} ${p.framed ? '' : s.toastFixed}`}>
      <Toast
        title={p.toast.title}
        tone={p.toast.tone ?? 'done'}
        onDismiss={p.toast.onDismiss}
        dismissLabel={ui('close')}
      />
    </div>
  ) : null;

  if (d.first) {
    return (
      <>
        {header}
        <div className={`${s.body} ${mob ? s.m : ''}`}>
          {padded(
            <Sheet>
              <SheetSection>
                <EmptyState
                  icon="users"
                  title={t('first.title')}
                  description={t('first.body')}
                  actions={
                    <>
                      <Button variant="primary" icon="user-plus" onPress={p.onNewContact}>
                        {t('first.add')}
                      </Button>
                      <Button variant="secondary" icon="upload" onPress={p.onImport}>
                        {t('first.import')}
                      </Button>
                    </>
                  }
                />
              </SheetSection>
            </Sheet>,
          )}
          {padded(
            <Notice tone="neutral" icon="calendar" title={t('first.ebTitle')}>
              {t('first.ebBody')}
            </Notice>,
          )}
        </div>
        {toast}
      </>
    );
  }

  const months = monthNames(d.today, locale);
  const value = d.kpi.dealsValue.map((m) => moneyText(m, locale)).join(' + ');
  const stats = [
    d.member ? (
      <Stat key="mine" label={t('kpi.mine')} value={d.kpi.mine ?? 0} locale={locale} />
    ) : (
      <Stat
        key="new"
        label={t('kpi.new', { month: months.now })}
        value={d.kpi.newThisMonth ?? 0}
        locale={locale}
        delta={{
          value: deltaText(d.kpi.newThisMonth ?? 0, d.kpi.newLastMonth ?? 0),
          period: t('kpi.vs', { month: months.before }),
        }}
      />
    ),
    <Stat key="leads" label={t('kpi.leads')} value={d.kpi.leadsOpen} locale={locale} />,
    <Stat
      key="deals"
      label={t('kpi.deals')}
      value={d.kpi.dealsOpen}
      locale={locale}
      hint={value ? t('kpi.dealsValue', { amount: value }) : undefined}
    />,
    <Stat
      key="late"
      label={t('kpi.late')}
      value={d.kpi.late}
      locale={locale}
      tone={d.kpi.late > 0 ? 'attention' : 'neutral'}
    />,
  ];

  const stageOf = (deal: HomeDeal) =>
    deal.stageName ??
    (deal.stageKey && t.has(`stage.${deal.stageKey}`)
      ? t(`stage.${deal.stageKey}`)
      : t('stage.other'));
  const who = (name: string | null) => (name ? ` · ${name}` : '');
  const lateItems: AttentionItem[] = d.late.items.map((task) => {
    const due = dueParts(task.dueOn, d.today, locale);
    const when = due.kind === 'yesterday' ? t('due.yesterday') : t('due.date', { date: due.date });
    return {
      id: task.id,
      icon: KIND_ICON[task.kind],
      title: task.title,
      meta: `${when}${who(task.ownerName)}`,
      actions: [
        // S130: an e-mail is not ticked off from here
        ...(task.kind === 'email'
          ? []
          : [{ label: t('act.done'), primary: true, onPress: () => p.onTaskDone?.(task) }]),
        { label: t('act.open'), onPress: () => p.onOpenTask?.(task) },
      ],
    };
  });
  const leadItems: AttentionItem[] = d.leads.items.map((lead) => {
    const ago = agoParts(lead.createdAt, p.now);
    const source = lead.sourceLabel ?? t(`src.${lead.sourceKey}`);
    const owner = lead.unassigned ? t('unassigned') : (lead.ownerName ?? '');
    return {
      id: lead.id,
      icon: 'target',
      title: lead.request ? t('leadTitle', { name: lead.name, request: lead.request }) : lead.name,
      meta: [source, t(`ago.${ago.unit}`, { n: ago.n }), owner].filter(Boolean).join(' · '),
      actions: [{ label: t('act.reply'), primary: true, onPress: () => p.onReply?.(lead) }],
    };
  });
  const stuckItems: AttentionItem[] = (d.stuck?.items ?? []).map((deal) => ({
    id: deal.id,
    icon: 'handshake',
    title: `${deal.title} · ${moneyText(deal.value, locale)}`,
    meta: `${t('stuckMeta', { stage: stageOf(deal), days: deal.days })}${who(deal.ownerName)}`,
    actions: [{ label: t('act.open'), onPress: () => p.onOpenDeal?.(deal) }],
  }));
  const calm = d.late.total === 0 && d.leads.total === 0 && (d.stuck?.total ?? 0) === 0;

  const needs = calm ? (
    <Sheet>
      <SheetSection title={t('needs.title')}>
        <EmptyState
          size="sm"
          icon="check-check"
          title={t('needs.calmTitle')}
          description={t('needs.calmBody')}
        />
      </SheetSection>
    </Sheet>
  ) : (
    <Sheet>
      {d.late.total > 0 ? (
        <SheetSection
          title={t('needs.late', { n: d.late.total })}
          description={t('needs.lateLead')}
        >
          <AttentionList items={lateItems} />
        </SheetSection>
      ) : null}
      {d.leads.total > 0 ? (
        <SheetSection
          title={t('needs.leads', { n: d.leads.total })}
          description={t('needs.leadsLead')}
        >
          <AttentionList items={leadItems} />
        </SheetSection>
      ) : null}
      {d.stuck && d.stuck.total > 0 ? (
        <SheetSection
          title={t('needs.stuck', { n: d.stuck.total })}
          description={t('needs.stuckLead')}
        >
          <AttentionList items={stuckItems} />
        </SheetSection>
      ) : null}
    </Sheet>
  );

  const today = (
    <Sheet>
      <SheetSection title={t('today.title')}>
        {d.agenda.length === 0 ? (
          <p className="body-small muted">{t('today.none')}</p>
        ) : (
          <ul className={`${s.rows} ${s.today}`}>
            {d.agenda.map((a) => (
              <li key={a.id}>
                <span className="caption v-num">{a.time}</span>
                <div className={`${s.col} ${s.grow}`}>
                  <span className="body-small">
                    {t('today.item', { kind: t(`kind.${a.kind}`), title: a.title })}
                  </span>
                  {a.ownerName ? <span className="caption muted">{a.ownerName}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SheetSection>
    </Sheet>
  );

  return (
    <>
      {header}
      <div className={`${s.body} ${mob ? s.m : ''}`}>
        {d.member ? padded(<Notice tone="neutral" icon="eye" title={t('memberNote')} />) : null}
        <div className={`${s.stats} ${mob ? s.m : ''}`}>{stats}</div>
        <div className={`${s.grid} ${desk ? '' : mob ? s.m : s.t}`}>
          {padded(needs)}
          <div className={`${s.side} ${mob ? s.pad : ''}`}>
            <GrowthSlot label={t('growth.label')}>{p.growth ?? null}</GrowthSlot>
            {today}
          </div>
        </div>
      </div>
      {toast}
    </>
  );
}
