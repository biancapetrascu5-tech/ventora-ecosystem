/* eslint-disable i18next/no-literal-string -- datele de exemplu din preview.html (HubBrand S148, HubAccount S147) */
'use client';

import type { ReactNode } from 'react';
import {
  AccountMenu,
  AppShell,
  ContextBar,
  NotificationsPanel,
  OrgSwitcher,
  Spine,
  type NavSection,
} from '@ventora/ui';
import { noop } from './shell';
import { ACCOUNT_RO, CONTEXTBAR_RO, NOTIF_RO, ORG_RO, SPINE_RO } from './labels';
import f from './brandKit.module.css';

/* Imaginile de exemplu din preview.html (doar pentru galerie; produsul primește PNG / JPG). */
const svg = (s: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
export const DEMO_LOGO_LIGHT = svg(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64"><circle cx="32" cy="32" r="22" fill="none" stroke="#7A2E4D" stroke-width="5"/><path d="M14 34h36" stroke="#7A2E4D" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="14" r="5" fill="#E9B872"/><text x="66" y="42" font-family="Georgia, serif" font-size="28" fill="#3B1626">Salon Aurora</text></svg>',
);
export const DEMO_LOGO_DARK = svg(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64"><circle cx="32" cy="32" r="22" fill="none" stroke="#F3C9D9" stroke-width="5"/><path d="M14 34h36" stroke="#F3C9D9" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="14" r="5" fill="#E9B872"/><text x="66" y="42" font-family="Georgia, serif" font-size="28" fill="#FFF6F0">Salon Aurora</text></svg>',
);
export const DEMO_ORG_LOGO = svg(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#FBEFF3"/><circle cx="32" cy="34" r="17" fill="none" stroke="#7A2E4D" stroke-width="5"/><path d="M14 34h36" stroke="#7A2E4D" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="17" r="5" fill="#E9B872"/></svg>',
);
export const DEMO_PHOTO = svg(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#9DB7C9"/><circle cx="32" cy="26" r="12" fill="#F2D3BE"/><path d="M19 22c2-10 24-12 27 1-4-3-9-6-14-5-5 0-9 2-13 4z" fill="#4A3B33"/><path d="M8 64c2-14 12-20 24-20s22 6 24 20z" fill="#3E5A73"/></svg>',
);

/* Meniul Hub din S147 / S148 (B_NAV, U_NAV): „Profil și preferințe”, „Brand” în „Afacerea”. */
const SECTIONS: NavSection[] = [
  {
    label: 'Contul tău',
    items: [
      { id: 'profil', label: 'Profil și preferințe', short: 'Profil', icon: 'circle-user' },
      { id: 'securitate', label: 'Securitate', icon: 'shield' },
    ],
  },
  {
    label: 'Afacerea',
    items: [
      { id: 'brand', label: 'Brand', short: 'Brand', icon: 'store' },
      { id: 'echipa', label: 'Echipă și invitații', short: 'Echipă', icon: 'users' },
      { id: 'roluri', label: 'Roluri și acces', short: 'Roluri', icon: 'key-round' },
      { id: 'abonament', label: 'Abonament și consum', short: 'Abonament', icon: 'credit-card' },
    ],
  },
  { label: 'Ajutor', items: [{ id: 'suport', label: 'Suport', icon: 'life-buoy' }] },
];

/** UShell / BrandPage din preview: Hub, selectorul cu logo-ul (sau poza), meniul contului. Cadrul
 *  e `transform`-at, ca toast-ul (position: fixed) să stea în cadru, ca în design. */
export function BrandKitShell({
  active,
  logo,
  avatar,
  member,
  overlay,
  phone,
  children,
}: {
  active: 'brand' | 'profil';
  logo?: string;
  avatar?: string;
  member?: boolean;
  overlay?: ReactNode;
  phone?: boolean;
  children: ReactNode;
}) {
  const user = member
    ? { name: 'Ioana Pavel', email: 'ioana@salonaurora.ro' }
    : { name: 'Bianca Petrașcu', email: 'bianca@salonaurora.ro', avatar };
  const orgs = [
    { id: 'a', name: 'Salon Aurora', role: 'Proprietar', logo },
    { id: 'b', name: 'Clinica Dentis Sibiu', role: 'Recepție' },
  ];
  return (
    <div className={f.frame}>
      <AppShell
        height="100%"
        spine={
          <Spine
            hub
            labels={SPINE_RO}
            sections={SECTIONS}
            activeId={active}
            onBackToHub={noop}
            bottomItems={['profil', 'brand', 'echipa', 'suport']}
          />
        }
        contextBar={
          <ContextBar
            title="Hub"
            org={
              <OrgSwitcher
                orgs={orgs}
                currentId="a"
                avatar={user.avatar}
                onChange={noop}
                labels={ORG_RO}
              />
            }
            onSearch={noop}
            notifications={<NotificationsPanel items={[]} labels={NOTIF_RO} />}
            account={
              <AccountMenu
                user={user}
                orgs={orgs.slice(0, 1)}
                currentOrgId="a"
                onCatalog={noop}
                labels={ACCOUNT_RO}
              />
            }
            labels={CONTEXTBAR_RO}
          />
        }
      >
        {children}
      </AppShell>
      {overlay && <div className={`${f.overlay} ${phone ? f.overlayPhone : ''}`}>{overlay}</div>}
    </div>
  );
}
