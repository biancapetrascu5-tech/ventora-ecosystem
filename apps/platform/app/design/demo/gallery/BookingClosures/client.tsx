/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html */
'use client';

import type { ReactNode } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import {
  BookingClosuresView,
  BookingSettingsHeader,
  ClosureDialog,
  FrameOverlay,
  PublicTimeStep,
  RemoveClosureDialog,
  SETTINGS_TABS_S150,
  SettingsToast,
  servicesStyles,
  type ClosureFormError,
  type ClosureRow,
  type ScreenMode,
} from '@ventora/booking/ui';
import { noop } from '../_shared/shell';
import { BookingApp } from '../_shared/booking-app';
import { PUBLIC_MESSAGES } from '../_shared/public-data';
import f from '../_shared/frames.module.css';

/* BookingClosures (S150 · 2) in the gallery: the frames of preview.html, in its order — 1 · the
   list, 2 · „Zile libere noi” with the appointments already there, 3 · without a reason, 4 · the
   end before the start, 5 · an overlap, 6 · the save error, 7 · saved, 8 · the removal,
   9 · empty, 10–11 · the public page on a day off (with and without a reason); each at 1280 and
   390, light and dark; then the DE / IT test. Today is 14 November 2026. */

type Lang = 'ro' | 'de' | 'it';
type Theme = 'light' | 'dark';

const BUSINESS = 'Salon Aurora';
const TODAY = '2026-11-14';
const PLACES: Record<string, string> = {
  centru: `${BUSINESS} · Centru`,
  turnisor: `${BUSINESS} · Turnișor`,
  cisnadie: `${BUSINESS} · Cisnădie`,
};
// preview.html REASONS150 / ROWS150
const REASONS: Record<Lang, string[]> = {
  ro: ['Ziua Națională', 'Inventar', 'Crăciun', 'Anul Nou', '', 'Concediu de vară'],
  de: ['Nationalfeiertag', 'Inventur', 'Weihnachten', 'Neujahr', '', 'Sommerurlaub'],
  it: ['Festa nazionale', 'Inventario', 'Natale', 'Capodanno', '', 'Ferie estive'],
};
const rows = (lang: Lang): ClosureRow[] => {
  const r = REASONS[lang];
  const row = (id: number, a: string, b: string, where: string | null, reason: string) => ({
    id: String(id),
    startsOn: a,
    endsOn: b,
    locationId: where,
    reason: reason || null,
  });
  return [
    row(1, '2026-11-20', '2026-11-20', 'turnisor', r[1]!),
    row(2, '2026-12-01', '2026-12-01', null, r[0]!),
    row(3, '2026-12-24', '2026-12-26', null, r[2]!),
    row(4, '2026-12-31', '2027-01-02', null, r[3]!),
    row(5, '2027-02-10', '2027-02-10', 'centru', r[4]!),
    row(6, '2027-08-03', '2027-08-14', 'cisnadie', r[5]!),
  ];
};

function Page({
  mode,
  lang,
  empty,
  overlay,
  toast,
}: {
  mode: ScreenMode;
  lang: Lang;
  empty?: boolean;
  overlay?: ReactNode;
  toast?: boolean;
}) {
  const settings = useTranslations('booking.settings');
  const t = useTranslations('booking.closures');
  return (
    <div className={servicesStyles.frame}>
      <BookingApp lang={lang} active="setari" title={settings('tabs.general')}>
        <BookingSettingsHeader
          mode={mode}
          tab="general"
          tabs={SETTINGS_TABS_S150}
          title={settings('tabs.general')}
          description={null}
        />
        <BookingClosuresView
          mode={mode}
          tab="upcoming"
          rows={empty ? [] : rows(lang)}
          counts={empty ? { upcoming: 0, past: 0 } : { upcoming: 6, past: 4 }}
          places={PLACES}
          onAdd={noop}
          onEdit={noop}
          onRemove={noop}
        />
      </BookingApp>
      {overlay ? <FrameOverlay mode={mode}>{overlay}</FrameOverlay> : null}
      {toast ? (
        <SettingsToast
          mode={mode}
          framed
          title={t('saved')}
          onDismiss={noop}
          dismissLabel="Închide"
        />
      ) : null}
    </div>
  );
}

type DlgState = 'conflict' | 'empty' | 'order' | 'overlap' | 'error';

function Dlg({ mode, lang, state }: { mode: ScreenMode; lang: Lang; state: DlgState }) {
  const r = REASONS[lang];
  const from = state === 'order' ? '2026-12-28' : state === 'overlap' ? '2026-12-23' : '2026-12-24';
  const error: ClosureFormError =
    state === 'order'
      ? 'order'
      : state === 'overlap'
        ? 'overlap'
        : state === 'error'
          ? 'failed'
          : null;
  return (
    <ClosureDialog
      framed
      mode={mode}
      isEdit={false}
      form={{
        startsOn: from,
        endsOn: '2026-12-26',
        locationId: null,
        reason: state === 'empty' ? '' : r[2]!,
      }}
      today={TODAY}
      locations={Object.entries(PLACES).map(([id, label]) => ({ id, label }))}
      error={error}
      overlapWith={{ reason: r[2]!, startsOn: '2026-12-24', endsOn: '2026-12-26' }}
      appointments={state === 'conflict' ? 3 : 0}
      onAppointments={noop}
      onChange={noop}
      onSubmit={noop}
      onCancel={noop}
    />
  );
}

function Remove({ mode, lang }: { mode: ScreenMode; lang: Lang }) {
  return (
    <RemoveClosureDialog
      framed
      mode={mode}
      row={{
        id: '3',
        startsOn: '2026-12-24',
        endsOn: '2026-12-26',
        locationId: null,
        reason: REASONS[lang][2]!,
      }}
      onConfirm={noop}
      onCancel={noop}
    />
  );
}

// preview.html PubClosed150: the day off is disabled in the calendar; picked from the strip, it says why
const STRIP: Record<Lang, string[]> = {
  ro: ['L 30', 'Ma 1', 'Mi 2', 'J 3'],
  de: ['Mo 30', 'Di 1', 'Mi 2', 'Do 3'],
  it: ['Lu 30', 'Ma 1', 'Me 2', 'Gi 3'],
};
const STRIP_ISO = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];
const CLOSED = ['2026-12-01', '2026-12-24', '2026-12-25', '2026-12-26'];

function PubClosed({ mode, lang, noReason }: { mode: ScreenMode; lang: Lang; noReason?: boolean }) {
  return (
    <PublicTimeStep
      mode={mode === 'mobile' ? 'mobile' : 'desktop'}
      lang={lang}
      onLang={noop}
      business={{ name: BUSINESS, address: 'Str. Nicolae Bălcescu 12, Sibiu' }}
      summary={[]}
      picker={{
        date: '2026-12-01',
        today: TODAY,
        days: STRIP_ISO.map((d, i) => ({ date: d, label: STRIP[lang][i]! })),
        isDisabled: (d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0 || CLOSED.includes(d),
        onDate: noop,
      }}
      state="closed"
      closed={{
        reason: noReason ? null : REASONS[lang][0]!,
        nextShort: lang === 'ro' ? '2 dec.' : lang === 'de' ? '2. Dez.' : '2 dic',
        onNext: noop,
      }}
      slots={[]}
      time={null}
      onBack={noop}
      onContinue={noop}
    />
  );
}

type Render = (m: ScreenMode, lang: Lang) => ReactNode;
// preview.html Board items: [label, render, desktopH = 760, mobileH = 1100]
const ITEMS: [string, Render, number, number][] = [
  ['1 · Lista: următoarele zile libere', (m, l) => <Page mode={m} lang={l} />, 760, 1100],
  [
    '2 · Zile libere noi: interval, unde, motiv; avertisment pentru programările existente',
    (m, l) => <Page mode={m} lang={l} overlay={<Dlg mode={m} lang={l} state="conflict" />} />,
    860,
    1100,
  ],
  [
    '3 · Fără motiv (opțional)',
    (m, l) => <Page mode={m} lang={l} overlay={<Dlg mode={m} lang={l} state="empty" />} />,
    760,
    1000,
  ],
  [
    '4 · Eroare: sfârșitul înaintea începutului',
    (m, l) => <Page mode={m} lang={l} overlay={<Dlg mode={m} lang={l} state="order" />} />,
    760,
    1000,
  ],
  [
    '5 · Eroare: se suprapune cu alte zile libere',
    (m, l) => <Page mode={m} lang={l} overlay={<Dlg mode={m} lang={l} state="overlap" />} />,
    780,
    1020,
  ],
  [
    '6 · Eroare la salvare: nimic nu s-a schimbat',
    (m, l) => <Page mode={m} lang={l} overlay={<Dlg mode={m} lang={l} state="error" />} />,
    820,
    1080,
  ],
  ['7 · Salvat', (m, l) => <Page mode={m} lang={l} toast />, 760, 1100],
  [
    '8 · Șterge: confirmare',
    (m, l) => <Page mode={m} lang={l} overlay={<Remove mode={m} lang={l} />} />,
    760,
    1100,
  ],
  ['9 · Stare goală', (m, l) => <Page mode={m} lang={l} empty />, 560, 760],
  [
    '10 · Pagina publică: ziua liberă e dezactivată; aleasă, spune de ce și propune ziua următoare',
    (m, l) => <PubClosed mode={m} lang={l} />,
    900,
    760,
  ],
  [
    '11 · Pagina publică: zi liberă fără motiv',
    (m, l) => <PubClosed mode={m} lang={l} noReason />,
    900,
    760,
  ],
];

const LOC: [string, Lang, ScreenMode, Theme, number, Render][] = [
  [
    'Deutsch · 1280 · Light · Liste',
    'de',
    'desktop',
    'light',
    760,
    (m, l) => <Page mode={m} lang={l} />,
  ],
  [
    'Italiano · 390 · Dark · nuovi, con appuntamenti',
    'it',
    'mobile',
    'dark',
    1100,
    (m, l) => <Page mode={m} lang={l} overlay={<Dlg mode={m} lang={l} state="conflict" />} />,
  ],
  [
    'Deutsch · 390 · Dark · Überschneidung',
    'de',
    'mobile',
    'dark',
    1020,
    (m, l) => <Page mode={m} lang={l} overlay={<Dlg mode={m} lang={l} state="overlap" />} />,
  ],
  [
    'Italiano · 1280 · Light · pagina pubblica',
    'it',
    'desktop',
    'light',
    900,
    (m, l) => <PubClosed mode={m} lang={l} />,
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
            width: mode === 'mobile' ? 390 : 1280,
            height,
            position: 'relative',
            overflow: 'hidden',
            ...(mode === 'mobile' ? { borderRadius: 'var(--radius-xl)' } : {}),
          }}
        >
          {render(mode, lang)}
        </div>
      </NextIntlClientProvider>
    </div>
  );
}

export function BookingClosuresGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <p className="heading">
          EasyBook — Zile libere ale afacerii sau ale unei locații (S150 · 2)
        </p>
        {ITEMS.map(([label, render, dH, mH]) => (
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
        <p className="heading">Zile libere — test DE / IT</p>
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
