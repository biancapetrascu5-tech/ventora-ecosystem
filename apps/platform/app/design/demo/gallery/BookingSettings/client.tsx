/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html */
'use client';

import type { ReactNode } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import {
  BookingGeneralView,
  BookingSettingsHeader,
  SETTINGS_TABS_S150,
  servicesStyles,
  type LocationDayForm,
  type ScreenMode,
} from '@ventora/booking/ui';
import { noop } from '../_shared/shell';
import { BookingApp } from '../_shared/booking-app';
import { MESSAGES, type Lang, type Theme } from '../_shared/booking-rows';
import f from '../_shared/frames.module.css';

/* BookingSettings · „General” (Decision 7, screen 9) in the gallery: the frame of preview.html at
   1280 / 820 / 390, light and dark, then its label test (DE 1280 light, IT 390 light and dark).
   The screen is the component of the application; only the example data is fixed here (DAYS of
   preview.html). The preview still draws „Resurse” and „Reamintiri” in General: S127 moved them to
   their tabs, so they are not here (the report lists the difference). „Zile libere” (S150) is the
   gallery BookingClosures; the behaviour note, BookingBehaviorNote. */

// preview.html DAYS: Mon–Fri 09:00–19/20:00, Sat 10:00–16:00, Sun closed
const DAYS: Record<number, LocationDayForm> = {
  1: { on: true, from: '09:00', to: '19:00' },
  2: { on: true, from: '09:00', to: '19:00' },
  3: { on: true, from: '09:00', to: '19:00' },
  4: { on: true, from: '09:00', to: '20:00' },
  5: { on: true, from: '09:00', to: '20:00' },
  6: { on: true, from: '10:00', to: '16:00' },
  7: { on: false, from: '09:00', to: '18:00' },
};

function General({ mode, lang }: { mode: ScreenMode; lang: Lang }) {
  const settings = useTranslations('booking.settings');
  const b = useTranslations('booking.behavior');
  return (
    <div className={servicesStyles.frame}>
      <BookingApp lang={lang} active="setari" title={settings('tabs.general')}>
        <BookingSettingsHeader
          mode={mode}
          tab="general"
          tabs={SETTINGS_TABS_S150}
          title={settings('tabs.general')}
          description={mode === 'mobile' ? null : b('pageLead')}
        />
        <BookingGeneralView
          mode={mode}
          hours={DAYS}
          onHours={noop}
          rules={{ notice: 120, cancel: 24, buffer: '10', confirm: 'auto' }}
          onRules={noop}
          behavior={{ enabled: false, noShows: 2, months: 6 }}
          onBehaviorToggle={noop}
          onBehaviorRule={noop}
          dirty
          onSave={noop}
          onDiscard={noop}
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

// preview.html Screens: desktopH 1400, tabletH 1600, mobileH 1600
const H = { d: 1400, t: 1600, m: 1600 } as const;
// preview.html __p2Locale: [label, lang, mode, k, theme]
const LOC: [string, Lang, ScreenMode, 'd' | 'm', Theme][] = [
  ['Deutsch · Desktop · 1280 · Light', 'de', 'desktop', 'd', 'light'],
  ['Italiano · Telefon · 390 · Light', 'it', 'mobile', 'm', 'light'],
  ['Italiano · Telefon · 390 · Dark', 'it', 'mobile', 'm', 'dark'],
];

export function BookingSettingsGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <p className="heading">EasyBook — Setări › General</p>
        {(['light', 'dark'] as const).map((th) => (
          <div className={f.scrRow} key={th}>
            {SIZES.map(([mode, lab, k]) => (
              <Frame
                key={mode}
                lang="ro"
                mode={mode}
                k={k}
                theme={th}
                height={H[k]}
                label={`${lab} · ${th === 'light' ? 'Light' : 'Dark'}`}
              >
                <General mode={mode} lang="ro" />
              </Frame>
            ))}
          </div>
        ))}
        <p className="heading">Test de lungime — germană (1280) și italiană (390)</p>
        <div className={f.scrRow}>
          {LOC.map(([label, lang, mode, k, theme]) => (
            <Frame
              key={label}
              lang={lang}
              mode={mode}
              k={k}
              theme={theme}
              height={H[k]}
              label={label}
            >
              <General mode={mode} lang={lang} />
            </Frame>
          ))}
        </div>
      </div>
    </div>
  );
}
