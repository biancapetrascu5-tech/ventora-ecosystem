/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html (S124) */
'use client';

import type { ReactNode } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import {
  BookingResourcesView,
  BookingSettingsHeader,
  FrameOverlay,
  ResourceArchiveDialog,
  ResourceDrawer,
  SettingsToast,
  servicesStyles,
  type ResourceErrors,
  type ResourceForm,
  type ResourceRow,
  type ResourceServiceOptionGroup,
  type ScreenMode,
} from '@ventora/booking/ui';
import { noop } from '../_shared/shell';
import { BookingApp } from '../_shared/booking-app';
import { MESSAGES, type Theme } from '../_shared/booking-rows';
import f from '../_shared/frames.module.css';

/* BookingResources (S124; Decision 7, screen 10) in the gallery: the 8 frames of preview.html —
   1 · the list, 2 · „Resursă nouă”, 3 · editing „Coafor”, 4 · the errors, 5 · the archive Dialog,
   6 · „Arhivate”, 7 · restored, 8 · no resources — each at 1280 / 820 / 390, light and dark. The
   header keeps the tabs of the design (S124, the older set); the application uses the single set
   (SETTINGS_TABS_APP, the founder's decision 08.12). Only the example data is fixed here (RES,
   ARCH, SVC_GROUPS of preview.html). */

// preview.html SVC_GROUPS (the last group is „Fără categorie”)
const SVC: [string | null, string[]][] = [
  [
    'Păr',
    ['Tuns damă', 'Tuns bărbați', 'Vopsit rădăcină', 'Coafat de ocazie', 'Tratament cu keratină'],
  ],
  ['Unghii', ['Manichiură semipermanentă', 'Pedichiură', 'Întreținere gel']],
  ['Cosmetică', ['Tratament facial', 'Pensat']],
  ['Masaj', ['Masaj de relaxare', 'Masaj terapeutic']],
  [null, ['Pachet mireasă', 'Curs de automachiaj']],
];
const GROUPS: ResourceServiceOptionGroup[] = SVC.map(([label, names]) => ({
  label,
  options: names.map((n) => ({ id: n, name: n })),
}));

// preview.html RES and ARCH
const RES: ResourceRow[] = [
  {
    id: '1',
    name: 'Coafor',
    kind: 'space',
    services: SVC[0]![1],
    units: 3,
  },
  {
    id: '2',
    name: 'Cabinet cosmetică',
    kind: 'room',
    services: ['Tratament facial', 'Pensat'],
    units: 1,
  },
  {
    id: '3',
    name: 'Aparat de tratament facial',
    kind: 'equipment',
    services: ['Tratament facial'],
    units: 1,
  },
  {
    id: '4',
    name: 'Sala de masaj',
    kind: 'room',
    services: ['Masaj de relaxare', 'Masaj terapeutic'],
    units: 1,
  },
  {
    id: '5',
    name: 'Masă de manichiură',
    kind: 'equipment',
    services: ['Manichiură semipermanentă', 'Întreținere gel'],
    units: 2,
  },
];
const ARCH: ResourceRow[] = [
  {
    id: '9',
    name: 'Cabină de bronzare',
    kind: 'equipment',
    services: [],
    units: 1,
    archivedAt: '2 oct.',
  },
];

const formOf = (r: ResourceRow): ResourceForm => ({
  name: r.name,
  kind: r.kind,
  serviceIds: r.services,
  units: String(r.units),
});
const NEW_R: ResourceForm = {
  name: 'Sala de presoterapie',
  kind: 'room',
  serviceIds: [],
  units: '1',
};

type PageProps = {
  mode: ScreenMode;
  archived?: boolean;
  restored?: boolean;
  empty?: boolean;
  drawer?: ReactNode;
  overlay?: ReactNode;
  toast?: string;
};

function Page(p: PageProps) {
  const t = useTranslations('booking.resources');
  const set = useTranslations('booking.settings');
  return (
    <div className={servicesStyles.frame}>
      <BookingApp lang="ro" active="setari" title={set('tabs.label')}>
        <BookingSettingsHeader mode={p.mode} tab="resources" description={t('lead')} />
        <BookingResourcesView
          mode={p.mode}
          view={p.archived ? 'archived' : 'active'}
          active={p.empty ? [] : RES}
          archived={p.empty || p.restored ? [] : ARCH}
          onAdd={noop}
        />
      </BookingApp>
      {p.drawer}
      {p.overlay ? <FrameOverlay mode={p.mode}>{p.overlay}</FrameOverlay> : null}
      {p.toast ? (
        <SettingsToast
          mode={p.mode}
          framed
          title={p.toast}
          onDismiss={noop}
          dismissLabel="Închide"
        />
      ) : null}
    </div>
  );
}

function Drawer({
  mode,
  form,
  isNew,
  errors,
}: {
  mode: ScreenMode;
  form: ResourceForm;
  isNew?: boolean;
  errors?: ResourceErrors;
}) {
  return (
    <ResourceDrawer
      framed
      mode={mode}
      isNew={isNew}
      subtitle={form.name}
      form={form}
      groups={GROUPS}
      errors={errors}
    />
  );
}

function Restored({ mode }: { mode: ScreenMode }) {
  const t = useTranslations('booking.resources');
  return (
    <Page mode={mode} archived restored toast={t('restore.done', { name: 'Cabină de bronzare' })} />
  );
}

// preview.html Board3 items: [label, render, desktopH, tabletH, mobileH]
const ITEMS: [string, (m: ScreenMode) => ReactNode, number, number, number][] = [
  ['1 · Lista resurselor', (m) => <Page mode={m} />, 700, 750, 900],
  [
    '2 · Resursă nouă',
    (m) => <Page mode={m} drawer={<Drawer mode={m} form={NEW_R} isNew />} />,
    820,
    900,
    1000,
  ],
  [
    '3 · Editare: serviciile care o cer, 3 programări simultan',
    (m) => <Page mode={m} drawer={<Drawer mode={m} form={formOf(RES[0]!)} />} />,
    820,
    900,
    1000,
  ],
  [
    '4 · Erori: nume duplicat, „simultan” 0',
    (m) => (
      <Page
        mode={m}
        drawer={
          <Drawer
            mode={m}
            isNew
            form={{ ...NEW_R, name: 'Sala de masaj', units: '0' }}
            errors={{ name: 'taken', units: 'min' }}
          />
        }
      />
    ),
    820,
    900,
    1050,
  ],
  [
    '5 · Arhivezi o resursă pe care o cer servicii',
    (m) => (
      <Page
        mode={m}
        overlay={
          <ResourceArchiveDialog
            framed
            mode={m}
            name="Cabinet cosmetică"
            services={['Tratament facial', 'Pensat']}
          />
        }
      />
    ),
    820,
    900,
    1000,
  ],
  ['6 · Filtrul „Arhivate”', (m) => <Page mode={m} archived />, 700, 760, 900],
  ['7 · Restaurată', (m) => <Restored mode={m} />, 700, 760, 900],
  ['8 · Starea goală: nicio resursă', (m) => <Page mode={m} empty />, 700, 760, 900],
];

const SIZES: [ScreenMode, string, 'd' | 't' | 'm'][] = [
  ['desktop', 'Desktop · 1280', 'd'],
  ['tablet', 'Tabletă portret · 820', 't'],
  ['mobile', 'Telefon · 390', 'm'],
];
const WIDTH = { d: 1280, t: 820, m: 390 } as const;

function Frame({
  mode,
  k,
  theme,
  height,
  label,
  children,
}: {
  mode: ScreenMode;
  k: 'd' | 't' | 'm';
  theme: Theme;
  height: number;
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <p className={`caption ${f.scrLab}`}>{label}</p>
      <div
        className={`${f.scr} ${f.scrD}`}
        data-gallery-frame
        data-frame={k}
        data-mode={mode}
        data-theme={theme}
        lang="ro"
        style={{
          width: WIDTH[k],
          height,
          position: 'relative',
          overflow: 'hidden',
          ...(k === 'd' ? {} : { borderRadius: 'var(--radius-xl)' }),
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function BookingResourcesGallery() {
  return (
    <NextIntlClientProvider locale="ro" messages={MESSAGES.ro} timeZone="Europe/Bucharest">
      <div className={f.base}>
        <div className={f.scrWrap}>
          <p className="heading">
            EasyBook — Setări · Resurse: lista și formularul resursei (S124)
          </p>
          {ITEMS.map(([label, render, D, T, M]) => (
            <div key={label} className={f.scrGroup}>
              <p className="subheading">{label}</p>
              {(['light', 'dark'] as const).map((th) => (
                <div className={f.scrRow} key={th}>
                  {SIZES.map(([mode, lab, k]) => (
                    <Frame
                      key={mode}
                      mode={mode}
                      k={k}
                      theme={th}
                      height={k === 'd' ? D : k === 't' ? T : M}
                      label={`${lab} · ${th === 'light' ? 'Light' : 'Dark'}`}
                    >
                      {render(mode)}
                    </Frame>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </NextIntlClientProvider>
  );
}
