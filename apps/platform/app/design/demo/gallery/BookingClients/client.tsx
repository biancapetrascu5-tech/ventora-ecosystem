/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html */
'use client';

import { NextIntlClientProvider, useTranslations } from 'next-intl';
import {
  BookingClientsView,
  type ClientsCounts,
  type ClientsFilter,
  type ClientsRow,
  type ScreenMode,
} from '@ventora/booking/ui';
import { noop } from '../_shared/shell';
import { BookingApp } from '../_shared/booking-app';
import { MESSAGES, type Lang, type Theme } from '../_shared/booking-rows';
import { Card } from '../BookingClientCard/client';
import f from '../_shared/frames.module.css';
import s from '../BookingClientCard/card.module.css';

/* BookingClients (S149; Lot B.7c) in the gallery: the frames of preview.html, in its order —
   1 · the owner, 2 · „Risc ridicat”, 3 · a member, 4 · a search with no result, 5 · empty (owner),
   6 · empty (member), 7 · loading, 8 · the load error, 9 · a click on „Dan Stoica” (the card);
   each at 1280 and 390, light and dark; then the label test (DE / IT). */

// preview.html CL_ROWS (`mine`: the clients of the member Radu Matei)
const CL_ROWS: (ClientsRow & { mine?: boolean })[] = [
  {
    id: '1',
    name: 'Ana Popescu',
    phone: '0722 418 905',
    last: '30 oct. 2026',
    next: 'Joi, 5 nov., 14:30',
    visits: 14,
    highRisk: false,
    blocked: false,
    mine: true,
  },
  {
    id: '2',
    name: 'Dan Stoica',
    phone: '0744 310 552',
    last: '30 oct. 2026',
    next: 'Vin, 6 nov., 12:30',
    visits: 6,
    highRisk: true,
    blocked: false,
    mine: true,
  },
  {
    id: '3',
    name: 'Cristina Dobre',
    phone: '0755 902 117',
    last: '28 oct. 2026',
    next: 'Vin, 6 nov., 10:00',
    visits: 22,
    highRisk: false,
    blocked: false,
  },
  {
    id: '4',
    name: 'Mihaela Ionescu',
    phone: '0731 220 664',
    last: '12 oct. 2026',
    next: null,
    visits: 3,
    highRisk: false,
    blocked: false,
    mine: true,
  },
  {
    id: '5',
    name: 'Teodora Marin',
    phone: '0768 145 390',
    last: null,
    next: 'Lun, 9 nov., 09:00',
    visits: 0,
    highRisk: false,
    blocked: false,
  },
  {
    id: '6',
    name: 'Andrei Vasilescu',
    phone: '0740 553 281',
    last: '2 apr. 2026',
    next: null,
    visits: 2,
    highRisk: false,
    blocked: true,
  },
  {
    id: '7',
    name: 'Elena Georgescu',
    phone: '0723 664 018',
    last: '21 oct. 2026',
    next: null,
    visits: 9,
    highRisk: false,
    blocked: false,
    mine: true,
  },
  {
    id: '8',
    name: 'Ioana Pavel',
    phone: '0757 381 224',
    last: '19 oct. 2026',
    next: 'Mar, 10 nov., 16:00',
    visits: 11,
    highRisk: false,
    blocked: false,
  },
];

type State = 'empty' | 'loading' | 'error' | null;
type Item = {
  role?: 'owner' | 'member';
  filter?: ClientsFilter;
  q?: string;
  state?: State;
  card?: boolean;
};

function Clients({ mode, lang, item }: { mode: ScreenMode; lang: Lang; item: Item }) {
  const t = useTranslations('booking');
  const member = item.role === 'member';
  const filter = item.filter ?? 'all';
  const q = item.q ?? '';
  const state = item.state ?? null;
  let data = CL_ROWS;
  if (member) data = data.filter((r) => r.mine);
  if (filter === 'high_risk') data = data.filter((r) => r.highRisk);
  if (q) data = data.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  if (state === 'empty') data = [];
  const n = (x: number) => (state === 'empty' ? 0 : x);
  const counts: ClientsCounts | null =
    state === 'error'
      ? null
      : member
        ? { all: n(37), upcoming: n(9), highRisk: null, blocked: null, inactive: n(0) }
        : { all: n(248), upcoming: n(61), highRisk: n(4), blocked: n(2), inactive: n(37) };
  const total = member ? 37 : 248;
  return (
    <BookingApp lang={lang} active="clienti" title={t('clients.title')}>
      <BookingClientsView
        mode={mode}
        member={member}
        rows={data}
        counts={counts}
        filter={filter}
        onFilter={noop}
        query={q}
        onQuery={noop}
        sort="last_visit"
        dir="desc"
        onSort={noop}
        page={1}
        total={filter === 'all' && !q ? total : data.length}
        onPage={noop}
        state={state === 'empty' ? null : state}
        onRetry={noop}
        onClearFilters={noop}
        onRowClick={noop}
        onOpen={noop}
        onNewBooking={noop}
        onNew={noop}
        onImport={noop}
      />
    </BookingApp>
  );
}

function Frame({
  lang,
  mode,
  theme,
  item,
  height,
  label,
}: {
  lang: Lang;
  mode: ScreenMode;
  theme: Theme;
  item: Item;
  height: number;
  label: string;
}) {
  return (
    <div>
      <p className={`caption ${f.scrLab}`}>{label}</p>
      <NextIntlClientProvider locale={lang} messages={MESSAGES[lang]} timeZone="Europe/Bucharest">
        <div
          className={`${f.scr} ${f.scrD}`}
          data-gallery-frame
          data-theme={theme}
          lang={lang}
          style={{
            width: mode === 'mobile' ? 390 : 1280,
            height,
            position: 'relative',
            overflow: 'hidden',
            ...(mode === 'mobile' ? { borderRadius: 'var(--radius-xl)' } : {}),
          }}
        >
          <div className={s.frame}>
            {item.card ? (
              <Card mode={mode} lang={lang} item="owner" />
            ) : (
              <Clients mode={mode} lang={lang} item={item} />
            )}
          </div>
        </div>
      </NextIntlClientProvider>
    </div>
  );
}

// preview.html Board items: [label, item, desktopH = 900, mobileH = 1500]
const ITEMS: [string, Item, number, number][] = [
  ['1 · Proprietar / admin: toți clienții, sortați după ultima vizită', {}, 900, 1500],
  ['2 · Filtrul „Risc ridicat”', { filter: 'high_risk' }, 640, 900],
  [
    '3 · Membru (Radu Matei): doar clienții lui, fără notă, fără filtrele de risc/blocați și fără import',
    { role: 'member' },
    760,
    1300,
  ],
  ['4 · Căutare fără rezultat', { q: 'Mureșan' }, 640, 900],
  [
    '5 · Stare goală — proprietar: „Client nou” și importul existent (BookingClientImport)',
    { state: 'empty' },
    640,
    900,
  ],
  ['6 · Stare goală — membru', { role: 'member', state: 'empty' }, 640, 900],
  ['7 · Se încarcă', { state: 'loading' }, 760, 1100],
  ['8 · Eroare la încărcare: „Încearcă din nou”', { state: 'error' }, 640, 900],
  [
    '9 · Clic pe „Dan Stoica” → fișa clientului (breadcrumb înapoi la Clienți)',
    { card: true },
    900,
    1500,
  ],
];

// preview.html LocTest: [label, lang, mode, theme, height, item]
const LOC: [string, Lang, ScreenMode, Theme, number, Item][] = [
  ['Deutsch · 1280 · Light', 'de', 'desktop', 'light', 900, {}],
  ['Italiano · 390 · Dark', 'it', 'mobile', 'dark', 1500, {}],
  ['Deutsch · 390 · Dark · Mitglied', 'de', 'mobile', 'dark', 1300, { role: 'member' }],
  ['Italiano · 1280 · Light · stato vuoto', 'it', 'desktop', 'light', 640, { state: 'empty' }],
];

export function BookingClientsGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <p className="heading">EasyBook — Lista de clienți /booking/clients (S149 · 1)</p>
        {ITEMS.map(([label, item, dH, mH]) => (
          <div key={label} className={s.group}>
            <p className={`subheading ${s.groupLab}`}>{label}</p>
            {(['light', 'dark'] as const).map((th) => (
              <div className={f.scrRow} key={th}>
                <Frame
                  lang="ro"
                  mode="desktop"
                  theme={th}
                  item={item}
                  height={dH}
                  label={`Desktop · 1280 · ${th === 'light' ? 'Light' : 'Dark'}`}
                />
                <Frame
                  lang="ro"
                  mode="mobile"
                  theme={th}
                  item={item}
                  height={mH}
                  label={`Telefon · 390 · ${th === 'light' ? 'Light' : 'Dark'}`}
                />
              </div>
            ))}
          </div>
        ))}
        <p className="heading">Test cu etichete în germană și italiană</p>
        <div className={f.scrRow}>
          {LOC.map(([label, lang, mode, theme, height, item]) => (
            <Frame
              key={label}
              lang={lang}
              mode={mode}
              theme={theme}
              item={item}
              height={height}
              label={label}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
