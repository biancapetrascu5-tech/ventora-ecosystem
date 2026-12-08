'use client';

import { useLocale, useTranslations } from 'next-intl';
import {
  Badge,
  Button,
  Icon,
  Notice,
  PageHeader,
  Sheet,
  SheetSection,
  Toast,
  Toggle,
  type IconName,
} from '@ventora/ui';
import {
  AUTOMATION_ICON,
  SENDS_MAIL,
  automationParams,
  whenParts,
  type AutomationCode,
  type AutomationItem,
  type Member,
  type ScreenMode,
} from './automations-format';
import s from './automations.module.css';

/* ClientDeskAutomations (S133, CR.13b) · Setări › Automatizări: the six predefined automations,
   switched on or off by the business (no free builder); for each, what it does, its setting in one
   line, the last run and the runs in 30 days, „Setări” and the toggle. None switched on: the
   Notice with the two recommended ones. Only props: the page and the gallery draw the same
   component. */

export const CRM_TIME_ZONE = 'Europe/Bucharest';

/** The texts shared by the list, the Drawer and the history. */
export function useAutomationTexts() {
  const t = useTranslations('crm.auto');
  const locale = useLocale();
  const title = (a: Pick<AutomationItem, 'code' | 'settings'>) =>
    t(`a.${a.code}.title`, automationParams(a));
  const when = (iso: string, now: Date, timeZone = CRM_TIME_ZONE) => {
    const w = whenParts(iso, now, locale, timeZone);
    return t(`when.${w.kind}`, { time: w.time, date: w.date });
  };
  return { t, title, when };
}

export function Info({ icon = 'info', children }: { icon?: IconName; children: string }) {
  return (
    <p className={`${s.line} body-small`}>
      <Icon icon={icon} size={16} />
      <span>{children}</span>
    </p>
  );
}

export type CrmAutomationsViewProps = {
  mode: ScreenMode;
  automations: AutomationItem[];
  members: Member[];
  /** „Acum”, for „azi” / „ieri” (the gallery fixes it). */
  now: Date;
  timeZone?: string;
  /** Breadcrumb „Setările ClientDesk”. */
  onSettings?: () => void;
  onOpen?: (code: AutomationCode) => void;
  onToggle?: (code: AutomationCode, on: boolean) => void;
  /** The code being switched (spinner in its toggle). */
  busy?: AutomationCode | null;
  toast?: {
    title: string;
    description?: string;
    tone?: 'done' | 'danger';
    onDismiss?: () => void;
  } | null;
  /** Drawn in a gallery frame (the toast stays in the frame). */
  framed?: boolean;
};

export function CrmAutomationsView(p: CrmAutomationsViewProps) {
  const { t, title, when } = useAutomationTexts();
  const crm = useTranslations('crm');
  const ui = useTranslations('ui');
  const mob = p.mode === 'mobile';
  const on = p.automations.filter((a) => a.enabled).length;
  const names = new Map(p.members.map((m) => [m.id, m.name]));
  const setLine = (a: AutomationItem) => {
    if (a.code === 'lead_round_robin') {
      const list = (a.settings.memberIds ?? []).map((id) => names.get(id)).filter(Boolean);
      return list.length
        ? t('a.lead_round_robin.set', { names: list.join(', ') })
        : t('a.lead_round_robin.setNone');
    }
    return t(`a.${a.code}.set`, automationParams(a));
  };
  const runLine = (a: AutomationItem) =>
    a.enabled && a.lastRunAt
      ? t('lastRun', { when: when(a.lastRunAt, p.now, p.timeZone), n: a.runs30d })
      : t('never');
  const padded = (node: React.ReactNode) => (mob ? <div className={s.pad}>{node}</div> : node);
  return (
    <>
      <PageHeader
        breadcrumbs={
          mob
            ? undefined
            : [
                {
                  label: crm('settings.title'),
                  onClick: p.onSettings ? () => p.onSettings?.() : undefined,
                  href: p.onSettings ? '#' : undefined,
                },
                { label: t('title') },
              ]
        }
        title={t('title')}
        description={mob ? undefined : t('lead')}
      />
      <div className={`${s.body} ${mob ? s.m : ''}`}>
        {on === 0
          ? padded(
              <Notice tone="neutral" icon="refresh-cw" title={t('none.title')}>
                {t('none.body')}
              </Notice>,
            )
          : null}
        <Sheet>
          <SheetSection
            title={on === 0 ? t('countOff') : t('count', { n: on, total: p.automations.length })}
            description={t('countLead')}
          >
            <ul className={`${s.autos} ${mob ? s.m : ''}`}>
              {p.automations.map((a) => {
                const name = title(a);
                return (
                  <li key={a.code} className={s.auto}>
                    <span className={s.fic} aria-hidden>
                      <Icon icon={AUTOMATION_ICON[a.code]} size={16} />
                    </span>
                    <div className={s.autoBody}>
                      <span className={s.row}>
                        <span className="body-strong">{name}</span>
                        {SENDS_MAIL[a.code] ? <Badge>{t('sendsMail')}</Badge> : null}
                      </span>
                      <span className="body-small muted">{t(`a.${a.code}.does`)}</span>
                      <span className="caption muted">{`${setLine(a)} · ${runLine(a)}`}</span>
                    </div>
                    <div className={s.autoEnd}>
                      <Button
                        size="sm"
                        variant="quiet"
                        icon="settings"
                        onPress={() => p.onOpen?.(a.code)}
                      >
                        {t('settings')}
                      </Button>
                      <Toggle
                        aria-label={name}
                        isSelected={a.enabled}
                        isDisabled={!a.available || !p.onToggle}
                        isLoading={p.busy === a.code}
                        onChange={(v) => p.onToggle?.(a.code, v)}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </SheetSection>
        </Sheet>
        {padded(<Info>{t('fixed')}</Info>)}
      </div>
      {p.toast ? (
        <div className={`${s.toast} ${mob ? s.m : ''} ${p.framed ? '' : s.toastFixed}`}>
          <Toast
            tone={p.toast.tone ?? 'done'}
            title={p.toast.title}
            description={p.toast.description}
            onDismiss={p.toast.onDismiss}
            dismissLabel={ui('close')}
          />
        </div>
      ) : null}
    </>
  );
}
