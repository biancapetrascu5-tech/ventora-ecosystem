'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { UsageMeter, type NavSection } from '@ventora/ui';
import { readCrmShell, type CrmShellData } from '@/server/crm-actions';
import { readCrmBadges, type CrmBadges } from '@/server/crm-home-actions';

/* Lot CR-UI.1 — the ClientDesk Spine (ClientDeskHome, S130: CD_NAV), inside the Hub shell under
   /crm. The entries without a screen yet open their routes, which answer 404 until their lots
   (CR-UI.2–9, as EasyBook's S123-9). „Setări” only for crm:settings. The footer: „Contacte în
   abonament” (crm.contacts; EasyBook contacts don't count), when the plan has a limit.
   CR-UI.1b badges: „Leaduri” = the leads with no reply after 24 hours, „Activități” = the overdue
   ones (the home page's „Au nevoie de tine”); none at zero. */

export const CRM_ROUTES: { id: string; href: string }[] = [
  { id: 'acasa', href: '/crm' },
  { id: 'contacte', href: '/crm/contacts' },
  { id: 'companii', href: '/crm/companies' },
  { id: 'leaduri', href: '/crm/leads' },
  { id: 'dealuri', href: '/crm/deals' },
  { id: 'activitati', href: '/crm/activities' },
  { id: 'rapoarte', href: '/crm/reports' },
  { id: 'setari', href: '/crm/settings' },
];
// S130: the bottom bar on a phone
export const CRM_BOTTOM = ['acasa', 'contacte', 'dealuri', 'activitati'];

const hrefOf = (id: string) => CRM_ROUTES.find((r) => r.id === id)?.href;

/** The active entry: „Pagina principală” only on /crm itself, the others with their subpages. */
export function crmActive(pathname: string): string | undefined {
  if (pathname === '/crm') return 'acasa';
  return CRM_ROUTES.find(
    (r) => r.id !== 'acasa' && (pathname === r.href || pathname.startsWith(`${r.href}/`)),
  )?.id;
}

export function useCrmNav(enabled: boolean): {
  sections: NavSection[];
  footer?: React.ReactNode;
} {
  const t = useTranslations('crm.nav');
  const usageText = useTranslations('crm.usage');
  const locale = useLocale();
  const [shell, setShell] = useState<CrmShellData | null>(null);
  const [badges, setBadges] = useState<CrmBadges | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void readCrmShell().then((s) => {
      if (live) setShell(s);
    });
    void readCrmBadges().then((b) => {
      if (live) setBadges(b);
    });
    return () => {
      live = false;
    };
  }, [enabled]);

  const item = (
    id: string,
    label: string,
    icon: NavSection['items'][number]['icon'],
    short?: string,
    badge?: number,
  ) => ({
    id,
    label,
    icon,
    href: hrefOf(id),
    ...(short ? { short } : {}),
    ...(badge ? { badge } : {}),
  });
  const sections: NavSection[] = [
    {
      items: [
        item('acasa', t('home'), 'house', t('homeShort')),
        item('contacte', t('contacts'), 'users'),
        item('companii', t('companies'), 'building-2'),
        item('leaduri', t('leads'), 'target', undefined, badges?.leads),
        item('dealuri', t('deals'), 'kanban'),
        item('activitati', t('activities'), 'calendar-check', undefined, badges?.activities),
      ],
    },
    {
      label: t('business'),
      items: [
        item('rapoarte', t('reports'), 'chart-column'),
        ...(shell?.canSettings === false ? [] : [item('setari', t('settings'), 'settings')]),
      ],
    },
  ];
  const footer = shell?.usage ? (
    <UsageMeter
      compact
      label={usageText('label')}
      used={shell.usage.used}
      limit={shell.usage.limit}
      locale={locale}
    />
  ) : undefined;
  return { sections, footer };
}
