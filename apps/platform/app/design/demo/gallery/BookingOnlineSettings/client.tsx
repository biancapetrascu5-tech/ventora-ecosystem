/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html (S146) */
'use client';

import type { ReactNode } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import {
  BookingOnlineSettingsView,
  BookingSettingsHeader,
  SETTINGS_TABS_S127,
  servicesStyles,
  type OnlineServiceRow,
  type ScreenMode,
} from '@ventora/booking/ui';
import { noop } from '../_shared/shell';
import { BookingApp } from '../_shared/booking-app';
import { MESSAGES, type Lang, type Theme } from '../_shared/booking-rows';
import f from '../_shared/frames.module.css';

/* BookingOnlineSettings (S146; Decision 7, screen 8) in the gallery: the 4 frames of preview.html —
   1 · on, 2 · not set up (the first 3 steps of the S140 guide), 3 · off, 4 · a member without
   settings rights (read only) — each at 1280 / 820 / 390, light and dark, then the label test (DE /
   IT). The screen is the component of the application; only the example data is fixed here (OSVC,
   OPH, ODATE of preview.html). The setup state, the QR, the deposit rows and the „Risc ridicat”
   switch exist only here for now (the report lists why). */

type State = 'on' | 'setup' | 'off' | 'readonly';

// preview.html OSVC: [name, who, on]
const OSVC: Record<Lang, [string, string, boolean][]> = {
  ro: [
    ['Tuns damă', 'all', true],
    ['Vopsit rădăcină', '2', true],
    ['Tratament facial', 'Mara Enache', true],
    ['Coafat de ocazie', 'none', false],
    ['Masaj de relaxare', 'Radu Matei', false],
  ],
  de: [
    ['Damenhaarschnitt', 'all', true],
    ['Ansatzfärbung', '2', true],
    ['Gesichtsbehandlung', 'Mara Enache', true],
    ['Hochsteckfrisur', 'none', false],
    ['Entspannungsmassage', 'Radu Matei', false],
  ],
  it: [
    ['Taglio donna', 'all', true],
    ['Ritocco radici', '2', true],
    ['Trattamento viso', 'Mara Enache', true],
    ['Acconciatura per eventi', 'none', false],
    ['Massaggio rilassante', 'Radu Matei', false],
  ],
};
const OPH: Record<Lang, string> = {
  ro: '0722 123 456',
  de: '+40 722 123 456',
  it: '+40 722 123 456',
};
const ODATE: Record<Lang, string> = { ro: '10 noiembrie', de: '10. November', it: '10 novembre' };

function Online({ mode, lang, state }: { mode: ScreenMode; lang: Lang; state: State }) {
  const t = useTranslations('booking.online');
  const set = useTranslations('booking.settings');
  const svc = OSVC[lang];
  const rows: OnlineServiceRow[] = svc.map(([name, who, on], i) => ({
    id: String(i),
    name,
    who: who === '2' ? 'Ioana Pavel, Mara Enache' : who,
    on,
  }));
  const ro = state === 'readonly';
  return (
    <div className={servicesStyles.frame}>
      <BookingApp lang={lang} active="setari" title={set('title')}>
        <BookingSettingsHeader
          mode={mode}
          tab="online"
          tabs={SETTINGS_TABS_S127}
          description={t('lead')}
        />
        <BookingOnlineSettingsView
          mode={mode}
          enabled={state !== 'off'}
          readOnly={ro}
          setup={state === 'setup' ? { business: true, services: false, team: false } : null}
          phone={OPH[lang]}
          offSince={ODATE[lang]}
          link="salonaurora.ventora.ro/programare"
          onToggle={noop}
          onCopy={noop}
          onPreview={noop}
          onQr={noop}
          services={rows}
          onServiceToggle={noop}
          onFixService={noop}
          deposit={{
            kind: 'rows',
            services: t('dep.servicesV', { n: 2, list: `${svc[1]![0]}, ${svc[2]![0]}` }),
            amount: t('dep.amountV', { percent: lang === 'de' ? '30 %' : '30%' }),
            card: t('dep.cardV'),
            fee: t('dep.feeV', { amount: '50 lei' }),
          }}
          onDeposit={noop}
          cutoff="2"
          onCutoff={noop}
          freeCancelHours={24}
          questions={{ n: 5, m: 4 }}
          onQuestions={noop}
          blocked={2}
          onBlocked={noop}
          risk={{ kind: 'switch', on: true }}
          onRisk={noop}
          message={t('msg.sample')}
          onMessage={noop}
          dirty
          onSave={noop}
        />
      </BookingApp>
    </div>
  );
}

const SIZES: [ScreenMode, string, 'd' | 't' | 'm'][] = [
  ['desktop', 'Desktop · 1280', 'd'],
  ['tablet', 'Tabletă portret · 820', 't'],
  ['mobile', 'Telefon · 390', 'm'],
];
const WIDTH = { d: 1280, t: 820, m: 390 } as const;

function Frame({
  lang,
  mode,
  k,
  theme,
  height,
  label,
  children,
}: {
  lang: Lang;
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
      <NextIntlClientProvider locale={lang} messages={MESSAGES[lang]} timeZone="Europe/Bucharest">
        <div
          className={`${f.scr} ${f.scrD}`}
          data-gallery-frame
          data-frame={k}
          data-mode={mode}
          data-theme={theme}
          lang={lang}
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
      </NextIntlClientProvider>
    </div>
  );
}

// preview.html Board3 items: [label, state, desktopH, tabletH, mobileH]
const ITEMS: [string, State, number, number, number][] = [
  ['1 · Pornită', 'on', 1320, 1420, 2000],
  ['2 · Neconfigurată: primii 3 pași din ghid (S140) nefăcuți', 'setup', 780, 800, 1100],
  ['3 · Oprită', 'off', 1380, 1480, 2120],
  ['4 · Membru fără drept de setări: doar citire', 'readonly', 1340, 1440, 2060],
];

// preview.html OLoc: [label, lang, mode, theme, height]
const LOC: [string, Lang, ScreenMode, 'd' | 'm', Theme, number][] = [
  ['Deutsch · 1280 · Light', 'de', 'desktop', 'd', 'light', 1320],
  ['Italiano · 390 · Dark', 'it', 'mobile', 'm', 'dark', 2060],
];

export function BookingOnlineSettingsGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <p className="heading">EasyBook — Setări › Rezervări online (S146)</p>
        {ITEMS.map(([label, state, D, T, M]) => (
          <div key={label} className={f.scrGroup}>
            <p className="subheading">{label}</p>
            {(['light', 'dark'] as const).map((th) => (
              <div className={f.scrRow} key={th}>
                {SIZES.map(([mode, lab, k]) => (
                  <Frame
                    key={mode}
                    lang="ro"
                    mode={mode}
                    k={k}
                    theme={th}
                    height={k === 'd' ? D : k === 't' ? T : M}
                    label={`${lab} · ${th === 'light' ? 'Light' : 'Dark'}`}
                  >
                    <Online mode={mode} lang="ro" state={state} />
                  </Frame>
                ))}
              </div>
            ))}
          </div>
        ))}
        <p className="heading">Test cu etichete în germană și italiană</p>
        <div className={f.scrRow}>
          {LOC.map(([label, lang, mode, k, theme, height]) => (
            <Frame
              key={label}
              lang={lang}
              mode={mode}
              k={k}
              theme={theme}
              height={height}
              label={label}
            >
              <Online mode={mode} lang={lang} state="on" />
            </Frame>
          ))}
        </div>
      </div>
    </div>
  );
}
