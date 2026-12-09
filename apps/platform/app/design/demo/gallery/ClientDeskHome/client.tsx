/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html */
'use client';

import { NextIntlClientProvider, useTranslations } from 'next-intl';
import { RecommendationCard } from '@ventora/ui';
import ro from '@ventora/i18n/messages/ro.json';
import crmRo from '@ventora/crm/messages/ro.json';
import { CrmHomeView, type HomeData, type ScreenMode } from '@ventora/crm/ui';
import { noop } from '../_shared/shell';
import { CrmApp } from '../_shared/crm-app';
import f from '../_shared/frames.module.css';
import s from '../BookingClientCard/card.module.css';

/* ClientDeskHome (S130; CR-UI.1b) in the gallery: the frames of preview.html, in its order —
   1 · the home page (KPI, „Au nevoie de tine”, the Growth slot), 2 · everything up to date (the
   empty slot draws nothing), 3 · first day, 4 · a member; each at 1280, 820 and 390, light and
   dark. The data of preview.html (LATE, LEADS, STUCK, TODAY, the KPI). */

const MESSAGES = { ...ro, crm: crmRo };
// preview.html: „Marți, 10 noiembrie”, in the morning, Bucharest time
const NOW = new Date('2026-11-10T08:00:00Z');

const FULL: HomeData = {
  member: false,
  first: false,
  firstName: 'Bianca',
  today: '2026-11-10',
  time: '10:00',
  kpi: {
    newThisMonth: 48,
    newLastMonth: 36,
    mine: null,
    leadsOpen: 17,
    dealsOpen: 12,
    dealsValue: [{ currency: 'RON', minor: 7_790_000 }],
    late: 5,
  },
  late: {
    total: 3,
    items: [
      {
        id: 't1',
        kind: 'task',
        title: 'Sună-l pe Mihai Stanciu pentru oferta Nord Studio',
        dueOn: '2026-11-09',
        ownerName: 'Bianca Petrașcu',
        subject: null,
      },
      {
        id: 't2',
        kind: 'call',
        title: 'Confirmă proba de coafură cu Andreea Vasile',
        dueOn: '2026-11-06',
        ownerName: 'Ioana Pavel',
        subject: null,
      },
      {
        id: 't3',
        kind: 'email',
        title: 'Trimite contractul către Hotel Cibin',
        dueOn: '2026-11-05',
        ownerName: 'Bianca Petrașcu',
        subject: null,
      },
    ],
  },
  leads: {
    total: 2,
    items: [
      {
        id: 'l1',
        name: 'Raluca Toma',
        request: 'ofertă pentru botez',
        sourceKey: 'form',
        sourceLabel: null,
        createdAt: '2026-11-08T08:00:00Z',
        ownerName: null,
        unassigned: true,
      },
      {
        id: 'l2',
        name: 'Atelier Verde',
        request: 'o colaborare',
        sourceKey: 'email',
        sourceLabel: null,
        createdAt: '2026-11-09T02:00:00Z',
        ownerName: 'Radu Matei',
        unassigned: false,
      },
    ],
  },
  stuck: {
    total: 2,
    items: [
      {
        id: 'd1',
        title: 'Petrecere de Crăciun · Hotel Cibin',
        value: { currency: 'RON', minor: 620_000 },
        stageName: null,
        stageKey: 'proposal_sent',
        days: 16,
        ownerName: 'Bianca Petrașcu',
      },
      {
        id: 'd2',
        title: 'Abonament anual coafat · Maria Ionescu',
        value: { currency: 'RON', minor: 620_000 },
        stageName: null,
        stageKey: 'negotiation',
        days: 21,
        ownerName: 'Ioana Pavel',
      },
    ],
  },
  agenda: [
    {
      id: 'a1',
      time: '10:00',
      kind: 'call',
      title: 'Andreea Vasile, proba de coafură',
      ownerName: 'Ioana Pavel',
    },
    {
      id: 'a2',
      time: '12:30',
      kind: 'meeting',
      title: 'Elena Marin, Hotel Cibin',
      ownerName: 'Bianca Petrașcu',
    },
    {
      id: 'a3',
      time: '16:00',
      kind: 'email',
      title: 'oferta pentru Clinica Dentis Sibiu',
      ownerName: 'Radu Matei',
    },
  ],
};

const CALM: HomeData = {
  ...FULL,
  kpi: { ...FULL.kpi, late: 0 },
  late: { total: 0, items: [] },
  leads: { total: 0, items: [] },
  stuck: { total: 0, items: [] },
};

const FIRST: HomeData = { ...CALM, first: true };

const MEMBER: HomeData = {
  ...FULL,
  member: true,
  firstName: 'Ioana',
  kpi: {
    newThisMonth: null,
    newLastMonth: null,
    mine: 214,
    leadsOpen: 4,
    dealsOpen: 3,
    dealsValue: [{ currency: 'RON', minor: 880_000 }],
    late: 1,
  },
  late: { total: 1, items: FULL.late.items.slice(0, 1) },
  stuck: null,
  agenda: FULL.agenda.slice(0, 1),
};

type Item = { data: HomeData; growth: boolean; used?: number };

function Reco() {
  const pay = useTranslations('pay');
  const growth = useTranslations('hub.growth');
  return (
    <RecommendationCard
      app="marketing"
      title="Adu înapoi clienții inactivi cu CampaignKit"
      benefit="Ai 286 de clienți care n-au mai venit de 60 de zile. CampaignKit le trimite un mesaj doar celor care au acceptat e-mailuri de marketing."
      cost="49 lei pe lună · fără cost de implementare"
      actionLabel="Vezi opțiunile"
      onAction={noop}
      onDismiss={noop}
      onRemindLater={noop}
      labels={{
        recommendation: pay('recommendation'),
        recommendSend: growth('actions.recommendApp'),
        decides: (who) => pay('decides', { who }),
        recommendSent: (who) => pay('recommendSent', { who }),
        recoActivated: growth('status.activated'),
        recoDeclined: growth('status.declined'),
        recoPending: growth('status.pending'),
        remind: {
          moreOptions: pay('moreOptions'),
          remindLater: pay('remindLater'),
          remindWeek: pay('remindWeek'),
          remindMonth: pay('remindMonth'),
          notInterested: pay('notInterested'),
        },
      }}
    />
  );
}

function Body({ mode, item }: { mode: ScreenMode; item: Item }) {
  const t = useTranslations('crm.home');
  return (
    <div className={s.frame}>
      <CrmApp active="acasa" title={t('title')} used={item.used}>
        <CrmHomeView
          mode={mode}
          data={item.data}
          now={NOW}
          growth={item.growth ? <Reco /> : null}
          onNewContact={noop}
          onImport={noop}
          onTaskDone={noop}
          onOpenTask={noop}
          onReply={noop}
          onOpenDeal={noop}
          framed
        />
      </CrmApp>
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
  [
    '1 · Pagina principală: KPI-urile, „Au nevoie de tine”, slotul Growth',
    { data: FULL, growth: true },
    1400,
    1920,
    2340,
  ],
  [
    '2 · Totul e la zi; slotul Growth gol nu lasă loc liber',
    { data: CALM, growth: false },
    640,
    910,
    1130,
  ],
  ['3 · Prima zi: niciun contact încă', { data: FIRST, growth: false, used: 0 }, 620, 630, 760],
  [
    '4 · Ce vede un membru: contactele lui și cele neatribuite',
    { data: MEMBER, growth: false },
    950,
    1100,
    1360,
  ],
];

export function ClientDeskHomeGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <p className="heading">ClientDesk — shell-ul și pagina principală (S130, CR-UI.1)</p>
        {ROWS.map(([label, item, dH, tH, mH]) => (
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
      </div>
    </div>
  );
}
