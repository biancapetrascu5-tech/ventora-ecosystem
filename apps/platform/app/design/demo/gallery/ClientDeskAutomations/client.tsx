/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html */
'use client';

import { NextIntlClientProvider, useTranslations } from 'next-intl';
import ro from '@ventora/i18n/messages/ro.json';
import crmRo from '@ventora/crm/messages/ro.json';
import {
  AutomationDrawer,
  amountText,
  CrmAutomationRunsView,
  CrmAutomationsView,
  useAutomationTexts,
  type AutomationCode,
  type AutomationItem,
  type AutomationRunItem,
  type Member,
  type ScreenMode,
} from '@ventora/crm/ui';
import { noop } from '../_shared/shell';
import { CrmApp } from '../_shared/crm-app';
import f from '../_shared/frames.module.css';
import s from '../BookingClientCard/card.module.css';

/* ClientDeskAutomations (S133; server CR.13a) in the gallery: the frames of preview.html, in its
   order — 1 · the six automations, 2 · the settings of the rotation, 3 · the settings of the
   e-mail automation, 4 · the run history, 5 · switched on (Toast), 6 · none switched on; each at
   1280, 820 and 390, light and dark. Then the deviation frame: the site form, which cannot be
   switched on before CR.17. */

const MESSAGES = { ...ro, crm: crmRo };
// preview.html: „azi” is 10 Nov 2026 (AUTOS.last, RUNS.w), Bucharest time
const NOW = new Date('2026-11-10T08:00:00Z');

// preview.html TEAM
const TEAM: Member[] = [
  { id: 'bianca', name: 'Bianca Petrașcu' },
  { id: 'ioana', name: 'Ioana Pavel' },
  { id: 'radu', name: 'Radu Matei' },
  { id: 'mara', name: 'Mara Enache' },
];
// preview.html AUTOS
const AUTOS: AutomationItem[] = [
  {
    code: 'lead_round_robin',
    enabled: true,
    available: true,
    settings: { memberIds: ['ioana', 'radu', 'mara'] },
    lastRunAt: '2026-11-10T06:15:00Z',
    runs30d: 14,
  },
  {
    code: 'lead_no_reply',
    enabled: true,
    available: true,
    settings: { hours: 24 },
    lastRunAt: '2026-11-08T07:00:00Z',
    runs30d: 6,
  },
  {
    code: 'deal_stuck',
    enabled: true,
    available: true,
    settings: { days: 14 },
    lastRunAt: '2026-11-09T08:00:00Z',
    runs30d: 3,
  },
  {
    code: 'deal_won',
    enabled: true,
    available: true,
    settings: { followUpDays: 7 },
    lastRunAt: '2026-11-09T16:40:00Z',
    runs30d: 4,
  },
  {
    code: 'client_inactive',
    enabled: false,
    available: true,
    settings: { days: 90 },
    lastRunAt: null,
    runs30d: 0,
  },
  {
    code: 'site_form',
    enabled: true,
    available: true,
    settings: {},
    lastRunAt: '2026-11-10T07:12:00Z',
    runs30d: 22,
  },
];
const OFF = AUTOS.map((a) => ({ ...a, enabled: false }));
const SOON = AUTOS.map((a) =>
  a.code === 'site_form'
    ? { ...a, enabled: false, available: false, lastRunAt: null, runs30d: 0 }
    : a,
);
// preview.html RUNS (the server keeps the code and the reason, not the details: „Ce a făcut” is
// the text of the code)
const RUNS: AutomationRunItem[] = [
  {
    id: '1',
    createdAt: '2026-11-10T07:12:00Z',
    subjectName: 'Raluca Toma',
    code: 'site_form',
    result: 'done',
    reason: null,
  },
  {
    id: '2',
    createdAt: '2026-11-10T06:15:00Z',
    subjectName: 'Raluca Toma',
    code: 'lead_round_robin',
    result: 'done',
    reason: null,
  },
  {
    id: '3',
    createdAt: '2026-11-09T16:40:00Z',
    subjectName: 'Andreea Vasile',
    code: 'deal_won',
    result: 'skipped',
    reason: 'consent',
  },
  {
    id: '4',
    createdAt: '2026-11-09T08:00:00Z',
    subjectName: 'Nord Studio · Eveniment corporate',
    code: 'deal_stuck',
    result: 'done',
    reason: null,
  },
  {
    id: '5',
    createdAt: '2026-11-08T12:22:00Z',
    subjectName: 'Marius Pop',
    code: 'site_form',
    result: 'failed',
    reason: 'bounce',
  },
  {
    id: '6',
    createdAt: '2026-11-08T07:00:00Z',
    subjectName: 'Corina Matei',
    code: 'lead_no_reply',
    result: 'done',
    reason: null,
  },
];

type Item =
  | { kind: 'list'; autos?: AutomationItem[]; drawer?: AutomationCode; toast?: boolean }
  | { kind: 'history' };

function Body({ mode, item }: { mode: ScreenMode; item: Item }) {
  const crm = useTranslations('crm');
  const { t, title } = useAutomationTexts();
  if (item.kind === 'history')
    return (
      <div className={s.frame}>
        <CrmApp active="setari" title={crm('auto.settings')}>
          <CrmAutomationRunsView
            mode={mode}
            automations={AUTOS}
            runs={RUNS}
            filter={{ code: 'all', result: 'all' }}
            onFilter={noop}
            now={NOW}
            onSettings={noop}
            onAutomations={noop}
            onRow={noop}
          />
        </CrmApp>
      </div>
    );
  const autos = item.autos ?? AUTOS;
  const open = item.drawer ? autos.find((a) => a.code === item.drawer) : undefined;
  const idle = AUTOS.find((a) => a.code === 'client_inactive')!;
  return (
    <div className={s.frame}>
      <CrmApp active="setari" title={crm('auto.settings')}>
        <CrmAutomationsView
          mode={mode}
          automations={autos}
          members={TEAM}
          now={NOW}
          onSettings={noop}
          onOpen={noop}
          onToggle={noop}
          framed
          toast={
            item.toast
              ? {
                  title: t('onToast', { name: title(idle) }),
                  description: t('onToastDesc.client_inactive'),
                  onDismiss: noop,
                }
              : null
          }
        />
      </CrmApp>
      {open ? (
        <AutomationDrawer
          mode={mode}
          framed
          automation={open}
          members={TEAM}
          form={{
            enabled: open.enabled,
            memberIds: open.settings.memberIds ?? [],
            amount: amountText(open),
          }}
          onChange={noop}
          now={NOW}
          onSave={noop}
          onCancel={noop}
          onHistory={noop}
        />
      ) : null}
    </div>
  );
}

const WIDTH: Record<ScreenMode, number> = { desktop: 1280, tablet: 820, mobile: 390 };
const LABEL: Record<ScreenMode, string> = {
  desktop: 'Desktop · 1280',
  tablet: 'Tabletă portret · 820',
  mobile: 'Telefon · 390',
};

function Frame({
  mode,
  theme,
  item,
  height,
  label,
}: {
  mode: ScreenMode;
  theme: 'light' | 'dark';
  item: Item;
  height: number;
  label: string;
}) {
  return (
    <div>
      <p className={`caption ${f.scrLab}`}>{label}</p>
      <NextIntlClientProvider locale="ro" messages={MESSAGES} timeZone="Europe/Bucharest">
        <div
          className={`${f.scr} ${f.scrD}`}
          data-gallery-frame
          data-theme={theme}
          lang="ro"
          style={{
            width: WIDTH[mode],
            height,
            position: 'relative',
            overflow: 'hidden',
            ...(mode === 'mobile' ? { borderRadius: 'var(--radius-xl)' } : {}),
          }}
        >
          <Body mode={mode} item={item} />
        </div>
      </NextIntlClientProvider>
    </div>
  );
}

// preview.html Board3 items: [label, item, desktopH, tabletH, mobileH]
type Row = [string, Item, number, number, number];
const ROWS: Row[] = [
  ['1 · Automatizările predefinite: pornite și oprite', { kind: 'list' }, 900, 890, 1390],
  [
    '2 · Setările unei automatizări: rotația leadurilor',
    { kind: 'list', drawer: 'lead_round_robin' },
    900,
    890,
    1390,
  ],
  [
    '3 · Setările unei automatizări care trimite e-mail',
    { kind: 'list', drawer: 'site_form' },
    900,
    890,
    1390,
  ],
  [
    '4 · Istoricul rulărilor: făcut, sărit fără consimțământ, eșuat',
    { kind: 'history' },
    850,
    900,
    1070,
  ],
  ['5 · Pornită', { kind: 'list', toast: true }, 900, 890, 1390],
  ['6 · Nicio automatizare pornită', { kind: 'list', autos: OFF }, 1000, 1010, 1480],
];
const DEVIATION: Row[] = [
  [
    'Abatere · Formularul de pe site nu se poate porni până la CR.17',
    { kind: 'list', autos: SOON, drawer: 'site_form' },
    900,
    890,
    1390,
  ],
];

function Board({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <>
      <p className="heading">{title}</p>
      {rows.map(([label, item, dH, tH, mH]) => (
        <div key={label} className={s.group}>
          <p className={`subheading ${s.groupLab}`}>{label}</p>
          {(['light', 'dark'] as const).map((th) => (
            <div className={f.scrRow} key={th}>
              {(
                [
                  ['desktop', dH],
                  ['tablet', tH],
                  ['mobile', mH],
                ] as const
              ).map(([m, h]) => (
                <Frame
                  key={m}
                  mode={m}
                  theme={th}
                  item={item}
                  height={h}
                  label={`${LABEL[m]} · ${th === 'light' ? 'Light' : 'Dark'}`}
                />
              ))}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

export function ClientDeskAutomationsGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <Board title="ClientDesk — automatizările (S133, CR.13)" rows={ROWS} />
        <Board title="Abaterea de la design (CR.13b)" rows={DEVIATION} />
      </div>
    </div>
  );
}
