/* eslint-disable i18next/no-literal-string -- the frame labels of preview.html (S139) */
'use client';

import type { ReactNode } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import {
  BehaviorNoteSection,
  BehaviorOnDialog,
  BookingSettingsHeader,
  FrameOverlay,
  SETTINGS_TABS_S150,
  SettingsToast,
  servicesStyles,
  type ScreenMode,
} from '@ventora/booking/ui';
import { noop } from '../_shared/shell';
import { BookingApp } from '../_shared/booking-app';
import { MESSAGES, type Theme } from '../_shared/booking-rows';
import f from '../_shared/frames.module.css';

/* BookingBehaviorNote (S139; Decision 7, screen 9) in the gallery: the 3 frames of preview.html —
   1 · off (the default), 2 · turning it on: the confirmation, 3 · on: the rule, with the toast —
   each at 1280 / 820 / 390, light and dark. Setări › General draws it under the hours and the
   rules (gallery BookingSettings). RO only, as the design. */

type State = 'off' | 'ask' | 'on';

function Page({ mode, state }: { mode: ScreenMode; state: State }) {
  const settings = useTranslations('booking.settings');
  const b = useTranslations('booking.behavior');
  return (
    <div className={servicesStyles.frame}>
      <BookingApp lang="ro" active="setari" title={settings('tabs.general')}>
        <BookingSettingsHeader
          mode={mode}
          tab="general"
          tabs={SETTINGS_TABS_S150}
          title={settings('tabs.general')}
          description={mode === 'mobile' ? null : b('pageLead')}
        />
        <div className={servicesStyles.body}>
          <BehaviorNoteSection
            mode={mode}
            behavior={{ enabled: state === 'on', noShows: 2, months: 6 }}
            onBehaviorToggle={noop}
            onBehaviorRule={noop}
          />
        </div>
      </BookingApp>
      {state === 'ask' ? (
        <FrameOverlay mode={mode}>
          <BehaviorOnDialog framed mode={mode} onConfirm={noop} onCancel={noop} />
        </FrameOverlay>
      ) : null}
      {state === 'on' ? (
        <SettingsToast
          mode={mode}
          framed
          title={b('onDone')}
          onDismiss={noop}
          dismissLabel="Închide"
        />
      ) : null}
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
      <NextIntlClientProvider locale="ro" messages={MESSAGES.ro} timeZone="Europe/Bucharest">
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
      </NextIntlClientProvider>
    </div>
  );
}

// preview.html Board3 items: [label, state, desktopH, tabletH, mobileH]
const ITEMS: [string, State, number, number, number][] = [
  ['1 · Oprit (implicit)', 'off', 780, 780, 930],
  ['2 · O pornești: confirmarea', 'ask', 780, 780, 930],
  ['3 · Pornit: regula', 'on', 870, 870, 1090],
];

export function BookingBehaviorNoteGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <p className="heading">EasyBook — Setări: „Nota de comportament” (B.7, S139)</p>
        {ITEMS.map(([label, state, D, T, M]) => (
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
                    <Page mode={mode} state={state} />
                  </Frame>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
