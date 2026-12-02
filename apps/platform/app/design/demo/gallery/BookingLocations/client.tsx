/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html */
'use client';

import { useState, type ReactNode } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import {
  BookingCalendarView,
  BookingLocationsView,
  BookingNewBar,
  BookingNewView,
  BookingSettingsHeader,
  LocationDrawer,
  PublicLocationStep,
  SETTINGS_TABS_S150,
  WEEKDAYS,
  servicesStyles,
  type LocationDayForm,
  type LocationErrors,
  type LocationForm,
  type LocationsRow,
  type NewForm,
  type ScreenMode,
} from '@ventora/booking/ui';
import type { ScheduleEvent, SlotItem } from '@ventora/ui';
import { noop } from '../_shared/shell';
import { BookingApp } from '../_shared/booking-app';
import { PUBLIC_MESSAGES } from '../_shared/public-data';
import f from '../_shared/frames.module.css';

/* BookingLocations (B.10, S126; S150 · telefonul și programul pe locație) in the gallery: the
   frames of preview.html, in its order — 1–2 · the calendar of one location, 3 · „Programare
   nouă” with „Locație” first, 4–5 · Setări › Locații and a location (S126, drawn with the S150
   list and editor; „Cine lucrează aici” is the separate lot, NEFĂCUT), 6 · „Alegeți salonul”,
   7–11 · the list and the editor (phone, the business's hours or its own, the errors),
   12 · „Alegeți salonul” with „Azi: …” / „Închis azi”; each at 1280 and 390, light and dark;
   then the DE / IT test. */

type Lang = 'ro' | 'de' | 'it';
type Theme = 'light' | 'dark';

const BUSINESS = 'Salon Aurora';
const T = (h: number, m = 0) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

// preview.html BIZ150 / OWN150 (Monday first; null = closed)
const BIZ150: ([string, string] | null)[] = [
  ['09:00', '19:00'],
  ['09:00', '19:00'],
  ['09:00', '19:00'],
  ['09:00', '19:00'],
  ['09:00', '19:00'],
  ['09:00', '14:00'],
  null,
];
const OWN150: ([string, string] | null)[] = [
  null,
  ['10:00', '18:00'],
  ['10:00', '18:00'],
  ['10:00', '18:00'],
  ['10:00', '20:00'],
  ['10:00', '16:00'],
  null,
];
const week = (rows: ([string, string] | null)[], err?: boolean): Record<number, LocationDayForm> =>
  Object.fromEntries(
    WEEKDAYS.map((w, i) => {
      const r = rows[i];
      return [
        w,
        r
          ? { on: true, from: r[0], to: err && w === 5 ? '08:00' : r[1] }
          : { on: false, from: T(9), to: T(18) },
      ];
    }),
  );

// preview.html LOCS (S126) and LOCS150
const LOCS: LocationsRow[] = [
  {
    id: 'centru',
    name: 'Centru',
    address: 'Str. Nicolae Bălcescu 12, Sibiu',
    hours: 'Lun–Vin 09:00–19:00 · Sâm 10:00–16:00',
    ownHours: false,
    team: 4,
  },
  {
    id: 'turnisor',
    name: 'Turnișor',
    address: 'Str. Ștefan cel Mare 140, Sibiu',
    hours: 'Mar–Sâm 10:00–18:00',
    ownHours: true,
    team: 3,
  },
];
const LOCS150: (LocationsRow & { today: string | null })[] = [
  {
    id: 'centru',
    name: 'Centru',
    address: 'Str. Nicolae Bălcescu 12, Sibiu',
    hours: 'Lun–Vin 09:00–19:00 · Sâm 09:00–14:00',
    ownHours: false,
    team: 4,
    today: '09:00–19:00',
  },
  {
    id: 'turnisor',
    name: 'Turnișor',
    address: 'Str. Ștefan cel Mare 140, Sibiu',
    hours: 'Mar–Vin 10:00–18:00 · Sâm 10:00–16:00',
    ownHours: true,
    team: 3,
    today: null,
  },
  {
    id: 'cisnadie',
    name: 'Cisnădie',
    address: 'Piața Revoluției 5, Cisnădie',
    hours: 'Lun–Vin 08:00–16:00',
    ownHours: true,
    team: 2,
    today: '08:00–16:00',
  },
];
const locOptions = (locs: LocationsRow[]) =>
  locs.map((l) => ({
    value: l.id,
    label: `${BUSINESS} · ${l.name}`,
    description: l.address ?? undefined,
  }));

function Settings({
  mode,
  lang,
  rows,
  drawer,
}: {
  mode: ScreenMode;
  lang: Lang;
  rows: LocationsRow[];
  drawer?: ReactNode;
}) {
  const settings = useTranslations('booking.settings');
  return (
    <div className={servicesStyles.frame}>
      <BookingApp lang={lang} active="setari" title={settings('tabs.label')}>
        <BookingSettingsHeader
          mode={mode}
          tab="locations"
          tabs={SETTINGS_TABS_S150}
          title={settings('tabs.locations')}
          description={null}
        />
        <BookingLocationsView mode={mode} rows={rows} onAdd={noop} onEdit={noop} />
      </BookingApp>
      {drawer}
    </div>
  );
}

function Drawer({
  mode,
  hours = 'same',
  phone = 'set',
  name = 'Turnișor',
  address = 'Str. Ștefan cel Mare 140, Sibiu',
}: {
  mode: ScreenMode;
  hours?: 'same' | 'own' | 'err';
  phone?: 'set' | 'empty' | 'error';
  name?: string;
  address?: string;
}) {
  const form: LocationForm = {
    name,
    address,
    phone: phone === 'empty' ? '' : phone === 'error' ? '0269 210 330' : '+40 269 210 330',
    ownHours: hours !== 'same',
    days: week(OWN150, hours === 'err'),
  };
  const errors: LocationErrors = {
    ...(hours === 'err' ? { hours: [5] } : {}),
    ...(phone === 'error' ? { phone: true } : {}),
  };
  return (
    <LocationDrawer
      framed
      mode={mode}
      subtitle={`${BUSINESS} · ${name}`}
      form={form}
      business={week(BIZ150)}
      errors={errors}
      onChange={noop}
      onSave={noop}
      onCancel={noop}
    />
  );
}

function Pick({ mode, lang, s150 }: { mode: ScreenMode; lang: Lang; s150?: boolean }) {
  const rows = s150
    ? LOCS150
    : LOCS.map((l, i) => ({ ...l, today: i === 0 ? '09:00–19:00' : '10:00–18:00' }));
  return (
    <PublicLocationStep
      mode={mode === 'mobile' ? 'mobile' : 'desktop'}
      lang={lang}
      onLang={noop}
      business={{ name: BUSINESS, address: rows[0]!.address ?? '' }}
      locations={rows.map((l) => ({ id: l.id, name: l.name, address: l.address, today: l.today }))}
      value="centru"
      onChange={noop}
      onContinue={noop}
    />
  );
}

// preview.html Cal: the two locations' members and appointments (Friday 20 November)
const CAL: Record<
  'centru' | 'turnisor',
  { cols: [string, string, string][]; ev: ScheduleEvent[] }
> = {
  centru: {
    cols: [
      ['ioana', 'Ioana Pavel', 'Coafor'],
      ['radu', 'Radu Matei', 'Frizerie'],
    ],
    ev: [
      {
        id: '1',
        col: 'ioana',
        start: '10:00',
        end: '11:30',
        title: 'Cristina Dobre',
        subtitle: 'Vopsit rădăcină',
        status: 'confirmed',
      },
      {
        id: '2',
        col: 'radu',
        start: '09:00',
        end: '09:30',
        title: 'Mihai Tudose',
        subtitle: 'Tuns bărbați',
        status: 'done',
      },
      {
        id: '3',
        col: 'radu',
        start: '12:00',
        end: '12:30',
        title: 'Dan Stoica',
        subtitle: 'Tuns',
        status: 'confirmed',
      },
    ],
  },
  turnisor: {
    cols: [
      ['mara', 'Mara Enache', 'Manichiură'],
      ['sorin', 'Sorin Vlad', 'Masaj'],
    ],
    ev: [
      {
        id: '4',
        col: 'mara',
        start: '10:00',
        end: '11:00',
        title: 'Oana Dinu',
        subtitle: 'Manichiură',
        status: 'done',
      },
      {
        id: '5',
        col: 'sorin',
        start: '14:00',
        end: '15:00',
        title: 'Elena Georgescu',
        subtitle: 'Masaj de relaxare',
        status: 'confirmed',
      },
    ],
  },
};

function Cal({ mode, lang, loc }: { mode: ScreenMode; lang: Lang; loc: 'centru' | 'turnisor' }) {
  const c = CAL[loc];
  // preview.html CalPage: the resources view at every size
  const h = mode === 'desktop' ? 640 : mode === 'tablet' ? 820 : 760;
  return (
    <BookingApp lang={lang} active="calendar" title="Calendar">
      <BookingCalendarView
        mode={mode}
        view="res"
        date="2026-11-20"
        columns={c.cols.map(([id, label, sub]) => ({
          id,
          label,
          sub,
          person: label,
        }))}
        events={c.ev}
        from={8}
        to={19}
        now="11:20"
        height={h}
        minColumnWidth={mode === 'desktop' ? 120 : 110}
        onEventClick={noop}
        onSlotClick={noop}
        locations={{ options: locOptions(LOCS) }}
        locationId={loc}
        onLocationChange={noop}
      />
    </BookingApp>
  );
}

const SLOTS: SlotItem[] = [
  '09:00',
  '09:45',
  '10:30',
  '11:15',
  '12:00',
  '13:15',
  '14:00',
  '15:15',
  '16:00',
  '16:45',
  '17:30',
].map((time, i) => ({ time, available: ![0, 3, 4, 8].includes(i) }));

function NewLoc({ mode, lang }: { mode: ScreenMode; lang: Lang }) {
  const t = useTranslations('booking.new');
  const [form, setForm] = useState<NewForm>({
    serviceId: 'vopsit',
    staffId: 'mara',
    date: '2026-11-21',
    time: '11:15',
    clientId: '1',
    newClient: null,
    note: '',
  });
  return (
    <div style={{ position: 'relative', height: '100%' }}>
      <BookingApp lang={lang} active="programari" title={t('title')}>
        <BookingNewView
          mode={mode}
          listHref="#"
          services={[
            {
              id: 'vopsit',
              name: 'Vopsit rădăcină',
              category: 'Coafor',
              durationMinutes: 90,
              durationMaxMinutes: null,
              priceKind: 'fixed',
              priceMinor: 22000,
              priceMaxMinor: null,
              currency: 'RON',
              staffIds: ['mara', 'sorin'],
            },
          ]}
          staff={[
            { id: 'mara', name: 'Mara Enache', role: 'Manichiură' },
            { id: 'sorin', name: 'Sorin Vlad', role: 'Masaj' },
          ]}
          terms={[]}
          form={form}
          onChange={(patch) => setForm((x) => ({ ...x, ...patch }))}
          today="2026-11-10"
          closedWeekdays={[7]}
          slots={SLOTS}
          clients={[
            { id: '1', name: 'Cristina Dobre', phone: '0742 220 118' },
            { id: '2', name: 'Dan Stoica', phone: '0744 310 552' },
          ]}
          onSubmit={noop}
          onCancel={noop}
          location={{
            options: locOptions(LOCS),
            value: 'turnisor',
            name: `${BUSINESS} · Turnișor`,
            onChange: noop,
          }}
        />
      </BookingApp>
      {mode === 'mobile' && <BookingNewBar time={form.time} onSubmit={noop} onCancel={noop} />}
    </div>
  );
}

type Render = (m: ScreenMode, lang: Lang) => ReactNode;
// preview.html Board3 / Board items: [label, render, desktopH, mobileH]
// frames 1–6 (Board3) are also drawn at 820: [label, render, desktopH, mobileH, tabletH?]
const ITEMS: [string, Render, number, number, number?][] = [
  [
    '1 · Calendar: locația Centru',
    (m, l) => <Cal mode={m} lang={l} loc="centru" />,
    840,
    1080,
    1020,
  ],
  [
    '2 · Calendar: locația Turnișor',
    (m, l) => <Cal mode={m} lang={l} loc="turnisor" />,
    840,
    1080,
    1020,
  ],
  ['3 · Programare nouă: întâi locația', (m, l) => <NewLoc mode={m} lang={l} />, 900, 1340, 1270],
  ['4 · Setări · Locații', (m, l) => <Settings mode={m} lang={l} rows={LOCS} />, 560, 550, 560],
  [
    '5 · O locație: adresa, programul (cine lucrează aici: lot separat, NEFĂCUT)',
    (m, l) => (
      <Settings
        mode={m}
        lang={l}
        rows={LOCS}
        drawer={<Drawer mode={m} name="Centru" address="Str. Nicolae Bălcescu 12, Sibiu" />}
      />
    ),
    930,
    1050,
    930,
  ],
  ['6 · Pagina publică: „Alegeți salonul”', (m, l) => <Pick mode={m} lang={l} />, 560, 520, 560],
  [
    '7 · Setări › Locații: programul afacerii sau program propriu',
    (m, l) => <Settings mode={m} lang={l} rows={LOCS150} />,
    600,
    760,
  ],
  [
    '8 · Locația cu programul afacerii (implicit) și telefonul ei',
    (m, l) => <Settings mode={m} lang={l} rows={LOCS150} drawer={<Drawer mode={m} />} />,
    820,
    1400,
  ],
  [
    '9 · Program propriu: „La fel ca programul afacerii” oprit',
    (m, l) => (
      <Settings mode={m} lang={l} rows={LOCS150} drawer={<Drawer mode={m} hours="own" />} />
    ),
    820,
    1400,
  ],
  [
    '10 · Fără telefon: pe pagina publică apare telefonul afacerii',
    (m, l) => (
      <Settings mode={m} lang={l} rows={LOCS150} drawer={<Drawer mode={m} phone="empty" />} />
    ),
    820,
    1400,
  ],
  [
    '11 · Erori: ora de închidere înainte de deschidere, telefon fără prefix',
    (m, l) => (
      <Settings
        mode={m}
        lang={l}
        rows={LOCS150}
        drawer={<Drawer mode={m} hours="err" phone="error" />}
      />
    ),
    840,
    1480,
  ],
  [
    '12 · Pagina publică: „Alegeți salonul”, cu „Azi: …” sau „Închis azi”',
    (m, l) => <Pick mode={m} lang={l} s150 />,
    640,
    700,
  ],
];

// preview.html LocTest: [label, lang, mode, theme, height, render]
const LOC: [string, Lang, ScreenMode, Theme, number, Render][] = [
  [
    'Deutsch · 1280 · Light · eigene Zeiten',
    'de',
    'desktop',
    'light',
    820,
    (m, l) => (
      <Settings mode={m} lang={l} rows={LOCS150} drawer={<Drawer mode={m} hours="own" />} />
    ),
  ],
  [
    'Italiano · 390 · Dark · errori',
    'it',
    'mobile',
    'dark',
    1480,
    (m, l) => (
      <Settings
        mode={m}
        lang={l}
        rows={LOCS150}
        drawer={<Drawer mode={m} hours="err" phone="error" />}
      />
    ),
  ],
  [
    'Deutsch · 390 · Light · öffentlich',
    'de',
    'mobile',
    'light',
    700,
    (m, l) => <Pick mode={m} lang={l} s150 />,
  ],
  [
    'Italiano · 1280 · Dark · pubblica',
    'it',
    'desktop',
    'dark',
    640,
    (m, l) => <Pick mode={m} lang={l} s150 />,
  ],
];

function Frame({
  lang,
  mode,
  theme,
  height,
  label,
  render,
}: {
  lang: Lang;
  mode: ScreenMode;
  theme: Theme;
  height: number;
  label: string;
  render: Render;
}) {
  return (
    <div>
      <p className={`caption ${f.scrLab}`}>{label}</p>
      <NextIntlClientProvider
        locale={lang}
        messages={PUBLIC_MESSAGES[lang]}
        timeZone="Europe/Bucharest"
      >
        <div
          className={`${f.scr} ${f.scrD}`}
          data-gallery-frame
          data-theme={theme}
          lang={lang}
          style={{
            width: mode === 'mobile' ? 390 : mode === 'tablet' ? 820 : 1280,
            height,
            position: 'relative',
            overflow: 'hidden',
            ...(mode === 'desktop' ? {} : { borderRadius: 'var(--radius-xl)' }),
          }}
        >
          {render(mode, lang)}
        </div>
      </NextIntlClientProvider>
    </div>
  );
}

export function BookingLocationsGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <p className="heading">
          EasyBook — Mai multe locații (B.10, S126) · S150 telefonul și programul
        </p>
        {ITEMS.map(([label, render, dH, mH, tH]) => (
          <div key={label} className={f.scrGroup}>
            <p className="subheading">{label}</p>
            {(['light', 'dark'] as const).map((th) => (
              <div className={f.scrRow} key={th}>
                <Frame
                  lang="ro"
                  mode="desktop"
                  theme={th}
                  height={dH}
                  render={render}
                  label={`Desktop · 1280 · ${th === 'light' ? 'Light' : 'Dark'}`}
                />
                {tH ? (
                  <Frame
                    lang="ro"
                    mode="tablet"
                    theme={th}
                    height={tH}
                    render={render}
                    label={`Tabletă · 820 · ${th === 'light' ? 'Light' : 'Dark'}`}
                  />
                ) : null}
                <Frame
                  lang="ro"
                  mode="mobile"
                  theme={th}
                  height={mH}
                  render={render}
                  label={`Telefon · 390 · ${th === 'light' ? 'Light' : 'Dark'}`}
                />
              </div>
            ))}
          </div>
        ))}
        <p className="heading">S150 · Locații — test DE / IT</p>
        <div className={f.scrRow}>
          {LOC.map(([label, lang, mode, theme, height, render]) => (
            <Frame
              key={label}
              lang={lang}
              mode={mode}
              theme={theme}
              height={height}
              label={label}
              render={render}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
