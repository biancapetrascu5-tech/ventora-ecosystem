/* eslint-disable i18next/no-literal-string -- the example data of the S133 previews (ClientDesk) */
'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
  AccountMenu,
  AppShell,
  ContextBar,
  NotificationsPanel,
  OrgSwitcher,
  Spine,
  UsageMeter,
  type NavSection,
  type NotificationData,
} from '@ventora/ui';
import { noop } from './shell';

/* The ClientDesk shell of the S133 previews (ClientDeskAutomations: CdApp, CD_NAV, CD_NOTIFS,
   ORGS, USER of preview.html), with the strings of the components from the platform catalogs.
   ClientDesk has no screens of its own yet (CR-UI.1): only the gallery draws this shell. */

// preview.html CD_NAV (crm.nav.*)
const CD_NAV: NavSection[] = [
  {
    items: [
      { id: 'acasa', label: 'Pagina principală', short: 'Acasă', icon: 'house' },
      { id: 'contacte', label: 'Contacte', icon: 'users' },
      { id: 'companii', label: 'Companii', icon: 'building-2' },
      { id: 'leaduri', label: 'Leaduri', icon: 'target', badge: 2 },
      { id: 'dealuri', label: 'Dealuri', icon: 'kanban' },
      { id: 'activitati', label: 'Activități', icon: 'calendar-check', badge: 5 },
    ],
  },
  {
    label: 'Afacere',
    items: [
      { id: 'rapoarte', label: 'Rapoarte', icon: 'chart-column' },
      { id: 'setari', label: 'Setări', icon: 'settings' },
    ],
  },
];
// preview.html CD_NOTIFS (crm.notif.*)
const CD_NOTIFS: NotificationData[] = [
  {
    id: 1,
    title: 'Acum: sună-l pe Mihai Stanciu',
    body: 'Sarcină · oferta Nord Studio · termen 10:00',
    app: 'ClientDesk',
    time: 'acum 1 min',
    icon: 'calendar-check',
  },
  {
    id: 2,
    title: 'Lead nou: Raluca Toma',
    body: 'Formular site · ofertă pentru botez · scor 45',
    app: 'ClientDesk',
    time: 'acum 2 ore',
    icon: 'target',
  },
  {
    id: 3,
    title: 'Bianca Petrașcu te-a menționat',
    body: 'Andreea Vasile · „o suni tu pentru proba de coafură?”',
    app: 'ClientDesk',
    time: 'azi, 09:12',
    icon: 'message-square',
    read: true,
  },
];
const ORGS = [
  { id: 'aurora', name: 'Salon Aurora', role: 'Proprietar' },
  { id: 'dentis', name: 'Clinica Dentis Sibiu', role: 'Recepție' },
  { id: 'nord', name: 'Agenția Nord Studio', role: 'Manager de proiect' },
];
const USER = { name: 'Bianca Petrașcu', email: 'bianca@salonaurora.ro' };

export function CrmApp({
  active,
  title,
  used = 828,
  children,
}: {
  active: string;
  title: string;
  used?: number;
  children: ReactNode;
}) {
  const ui = useTranslations('ui');
  const um = useTranslations('usageMeter');
  const orgLabels = {
    switchBusiness: ui('switchBusiness'),
    yourBusinesses: ui('yourBusinesses'),
    findBusiness: ui('findBusiness'),
    noResultsFor: (q: string) => ui('noResultsFor', { q }),
    accessStopped: ui('accessStopped'),
  };
  return (
    <AppShell
      height="100%"
      spine={
        <Spine
          app="crm"
          sections={CD_NAV}
          activeId={active}
          onBackToHub={noop}
          bottomItems={['acasa', 'contacte', 'dealuri', 'activitati']}
          labels={{
            backToHub: ui('backToHub'),
            expandMenu: ui('expandMenu'),
            collapseMenu: ui('collapseMenu'),
            more: ui('more'),
            close: ui('close'),
            back: ui('back'),
          }}
          footer={
            <UsageMeter
              compact
              label="Contacte în abonament"
              used={used}
              limit={3000}
              locale="ro"
              usedOfLabel={(a) => um('usedOf', a)}
              leftLabel={(a) => um('left', a)}
              nearLimitLabel={um('nearLimit')}
              atLimitLabel={um('atLimit')}
            />
          }
        />
      }
      contextBar={
        <ContextBar
          title={title}
          org={<OrgSwitcher orgs={ORGS} currentId="aurora" onChange={noop} labels={orgLabels} />}
          onSearch={noop}
          notifications={
            <NotificationsPanel
              items={CD_NOTIFS}
              labels={{
                notifications: ui('notifications'),
                unreadN: (n) => ui('unreadN', { n }),
                markAllRead: ui('markAllRead'),
                notificationSettings: ui('notificationSettings'),
                all: ui('all'),
                unread: ui('unread'),
                noNotifications: ui('noNotifications'),
                noNotificationsHint: ui('noNotificationsHint'),
                operational: ui('operational'),
                activity: ui('activity'),
                recommendations: ui('recommendations'),
                recommendation: ui('recommendation'),
                fromTeam: ui('fromTeam'),
                seeApp: ui('seeApp'),
                reject: ui('reject'),
                seeDetails: ui('seeDetails'),
                notInterested: ui('notInterested'),
              }}
            />
          }
          account={
            <AccountMenu
              user={USER}
              orgs={ORGS}
              currentOrgId="aurora"
              onCatalog={noop}
              labels={{
                account: ui('account'),
                yourBusinesses: ui('yourBusinesses'),
                theme: ui('theme'),
                language: ui('language'),
                allApps: ui('allApps'),
                support: ui('support'),
                signOut: ui('signOut'),
                themeSwitcher: {
                  theme: ui('theme'),
                  light: ui('themeLight'),
                  dark: ui('themeDark'),
                  system: ui('themeSystem'),
                },
                orgSwitcher: orgLabels,
              }}
            />
          }
          labels={{
            search: ui('search'),
            searchPlaceholder: ui('searchPlaceholder'),
            create: ui('create'),
          }}
        />
      }
    >
      {children}
    </AppShell>
  );
}
