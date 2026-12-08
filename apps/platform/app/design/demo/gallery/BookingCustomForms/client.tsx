/* eslint-disable i18next/no-literal-string -- the example data and frame labels of preview.html */
'use client';

import type { ReactNode } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import { Notice, Toggle } from '@ventora/ui';
import {
  BookingDetailDrawer,
  BookingFormsView,
  BookingSettingsHeader,
  FormQuestionDrawer,
  PublicQuestions,
  SETTINGS_TABS_S127,
  type PublicPhoto,
  type PublicQuestion,
  type QuestionErrors,
  type QuestionForm,
  type QuestionRow,
  type ScreenMode,
} from '@ventora/booking/ui';
import { noop } from '../_shared/shell';
import { BookingApp } from '../_shared/booking-app';
import { PUBLIC_MESSAGES, type PL } from '../_shared/public-data';
import { Details } from '../BookingPublic/client';
import f from '../_shared/frames.module.css';
import s from '../BookingClientCard/card.module.css';
import g from './gallery.module.css';

/* BookingCustomForms (S127, S146; server B.12) in the gallery: the frames of preview.html, in its
   order — S127: 1 · the questions, 2 · a new question (one choice), 3 · the errors, 4–5 · the
   public page, 6 · the booking's detail; S146: 7–8 · the builder with the health Notice (medical
   fields on / off), 9 · the editor with the photo, 10–15 · the photo on the public page; each at
   1280, 820 and 390, light and dark; then the DE / IT label test. The public frames are the steps
   of BookingPublic (its 1.4.0 design) with the questions of this preview. */

type Lang = 'ro' | 'de' | 'it';
type Theme = 'light' | 'dark';

// preview.html QS / QS146
const QS: QuestionRow[] = [
  {
    id: '1',
    label: 'Cum ați aflat de noi?',
    kind: 'single',
    services: 'Toate serviciile',
    required: false,
  },
  {
    id: '2',
    label: 'Ce lungime are părul acum?',
    kind: 'single',
    services: 'Vopsit rădăcină, Coafat de ocazie',
    required: true,
  },
  {
    id: '3',
    label: 'Aveți o fotografie cu ce vă doriți?',
    kind: 'yesno',
    services: 'Coafat de ocazie',
    required: false,
  },
  {
    id: '4',
    label: 'La ce eveniment mergeți?',
    kind: 'short',
    services: 'Coafat de ocazie',
    required: false,
  },
  {
    id: '5',
    label: 'Câte persoane vin la ședința de grup?',
    kind: 'number',
    services: 'Curs de automachiaj',
    required: true,
  },
];
const QS146 = QS.map((q) =>
  q.id === '3' ? { ...q, label: 'Ce coafură vă doriți?', kind: 'short' as const, photo: true } : q,
);

// preview.html SVC_OPTS
const SVC_OPTS = [
  {
    label: 'Păr',
    options: [
      { value: 'tuns', label: 'Tuns damă', description: '45 min · 120 lei' },
      { value: 'vopsit', label: 'Vopsit rădăcină', description: '90 min · de la 220 lei' },
      { value: 'coafat', label: 'Coafat de ocazie', description: '60–90 min · 150–250 lei' },
    ],
  },
  {
    label: 'Unghii',
    options: [
      { value: 'mani', label: 'Manichiură semipermanentă', description: '60 min · 130 lei' },
    ],
  },
  {
    label: 'Masaj',
    options: [{ value: 'masaj', label: 'Masaj de relaxare', description: '60 min · 200 lei' }],
  },
  {
    label: 'Clase',
    options: [
      { value: 'pilates', label: 'Pilates de grup', description: '50 min · 60 lei · 10 locuri' },
    ],
  },
];

type Builder = { health: 'on' | 'off' | null; drawer?: 'new' | 'errors' | 'photo' };

function Settings({ mode, b }: { mode: ScreenMode; b: Builder }) {
  const t = useTranslations('booking');
  const s146 = b.health !== null;
  const errors: QuestionErrors | undefined =
    b.drawer === 'errors' ? { summary: true, label: true, options: true } : undefined;
  const form: QuestionForm =
    b.drawer === 'photo'
      ? {
          label: 'Ce coafură vă doriți?',
          kind: 'short',
          options: [],
          help: 'Descrieți pe scurt sau adăugați o poză cu ce vă place.',
          serviceIds: ['coafat'],
          required: false,
          inHub: true,
          photo: true,
        }
      : {
          label: errors ? '' : 'Ce lungime are părul acum?',
          kind: 'single',
          options: errors
            ? ['Scurt']
            : ['Scurt (până la umeri)', 'Mediu (până la omoplați)', 'Lung (sub omoplați)'],
          help: 'Ne ajută să estimăm durata și prețul.',
          serviceIds: ['vopsit', 'coafat'],
          required: true,
          inHub: true,
          photo: false,
        };
  return (
    <div className={s.frame}>
      <BookingApp lang="ro" active="setari" title={t('settings.title')}>
        <BookingSettingsHeader
          mode={mode}
          tab="online"
          tabs={SETTINGS_TABS_S127}
          description={null}
        />
        <BookingFormsView
          mode={mode}
          rows={s146 ? QS146 : QS}
          health={b.health}
          onHealthLink={noop}
          onAdd={noop}
          onEdit={noop}
          onMove={noop}
          onRemove={noop}
        />
      </BookingApp>
      {b.drawer && (
        <FormQuestionDrawer
          mode={mode}
          framed
          isNew={b.drawer !== 'photo'}
          form={form}
          errors={errors}
          services={SVC_OPTS}
          s146={b.drawer === 'photo'}
          onChange={noop}
          onSave={noop}
          onCancel={noop}
        />
      )}
    </div>
  );
}

function DetailFrame({ mode }: { mode: ScreenMode }) {
  const t = useTranslations('booking');
  return (
    <div className={s.frame}>
      <BookingApp lang="ro" active="calendar" title={t('calendar.title')}>
        <div />
      </BookingApp>
      <BookingDetailDrawer
        mode={mode}
        title="Cristina Dobre"
        subtitle="Vopsit rădăcină · Ioana Pavel"
        status="confirmed"
        badge={t('detail.online')}
        rows={[
          [t('detail.kv.when'), 'Joi, 19 noiembrie · 10:00–11:30'],
          [t('detail.kv.service'), 'Vopsit rădăcină · 90 min'],
          [t('detail.kv.staff'), 'Ioana Pavel'],
          [t('detail.kv.client'), 'Cristina Dobre · 0742 220 118'],
        ]}
        answers={[
          { id: '2', label: 'Ce lungime are părul acum?', value: 'Mediu (până la omoplați)' },
          { id: '1', label: 'Cum ați aflat de noi?', value: 'Instagram' },
          { id: '3', label: 'Aveți o fotografie cu ce vă doriți?', value: null },
        ]}
        footerStart={{ id: 'move', label: t('detail.move.save'), icon: 'calendar' }}
        footer={[{ id: 'confirm', label: t('action.confirm'), icon: 'check', primary: true }]}
        menu={[]}
      />
    </div>
  );
}

// preview.html PubForm / QTXT146
const Q127: PublicQuestion[] = [
  {
    id: 'len',
    label: 'Ce lungime are părul acum?',
    kind: 'choice',
    options: ['Scurt (până la umeri)', 'Mediu (până la omoplați)', 'Lung (sub omoplați)'],
    helpText: 'Ne ajută să estimăm durata și prețul.',
    required: true,
    allowsPhoto: false,
  },
  {
    id: 'src',
    label: 'Cum ați aflat de noi?',
    kind: 'choice',
    options: ['Instagram', 'De la o prietenă', 'Google', 'Altfel'],
    helpText: null,
    required: false,
    allowsPhoto: false,
  },
];
const QTXT146: Record<Lang, string[]> = {
  ro: [
    'Ce coafură vă doriți?',
    'Descrieți pe scurt sau adăugați o poză cu ce vă place.',
    'Coc lejer, cu bucle pe lateral',
    'coafura-nunta.jpg',
    'inspiratie.heic',
    'poza-coafura.jpg',
  ],
  de: [
    'Welche Frisur wünschen Sie sich?',
    'Beschreiben Sie sie kurz oder fügen Sie ein Foto hinzu.',
    'Lockerer Dutt mit seitlichen Locken',
    'hochzeitsfrisur.jpg',
    'inspiration.heic',
    'frisur-foto.jpg',
  ],
  it: [
    'Che acconciatura desidera?',
    'La descriva in breve o aggiunga una foto di ciò che Le piace.',
    'Chignon morbido con boccoli laterali',
    'acconciatura-sposa.jpg',
    'ispirazione.heic',
    'foto-acconciatura.jpg',
  ],
};
type PhotoState = 'empty' | 'uploading' | 'done' | 'type' | 'size' | 'count';

function Public({
  mode,
  lang,
  err,
  photo,
}: {
  mode: ScreenMode;
  lang: Lang;
  err?: boolean;
  photo?: PhotoState;
}) {
  const pm = mode === 'mobile' ? 'mobile' : 'desktop';
  let extra: ReactNode;
  if (photo) {
    const q = QTXT146[lang];
    const mb = (n: string) =>
      lang === 'ro' || lang === 'de' || lang === 'it' ? n : n.replace(',', '.');
    const files: Record<PhotoState, PublicPhoto | undefined> = {
      empty: undefined,
      uploading: { status: 'uploading', name: q[3]!, size: mb('3,2 MB'), progress: 62 },
      done: { status: 'done', name: q[3]!, size: mb('3,2 MB') },
      type: { status: 'error', name: q[4]!, size: mb('2,1 MB'), error: 'type' },
      size: { status: 'error', name: q[5]!, size: mb('14,2 MB'), error: 'size' },
      count: undefined,
    };
    extra = (
      <PublicQuestions
        mode={pm}
        questions={[
          {
            id: 'look',
            label: q[0]!,
            kind: 'short_text',
            options: null,
            helpText: q[1]!,
            required: false,
            allowsPhoto: true,
          },
        ]}
        answers={{ look: q[2]! }}
        photos={{ look: files[photo] }}
        photosFull={photo === 'count'}
        onAnswer={noop}
        onPhoto={noop}
      />
    );
  } else {
    extra = (
      <PublicQuestions
        mode={pm}
        questions={Q127}
        answers={{ len: err ? null : 'Mediu (până la omoplați)', src: 'Instagram' }}
        missing={err ? ['len'] : []}
        onAnswer={noop}
      />
    );
  }
  return <Details lang={lang as PL} mode={pm} extra={extra} />;
}

/** The label test: the health Notice and the photo toggle, alone on the sheet. */
function Snippet() {
  const t = useTranslations('booking.forms');
  return (
    <div className={g.snippet}>
      <Notice tone="attention" icon="shield">
        {t('health.notice')}
      </Notice>
      <Toggle isSelected description={t('photo.help')}>
        {t('photo.label')}
      </Toggle>
    </div>
  );
}

type Item =
  | { kind: 'builder'; b: Builder }
  | { kind: 'public'; err?: boolean; photo?: PhotoState }
  | { kind: 'detail' }
  | { kind: 'snippet' };

function Body({ mode, lang, item }: { mode: ScreenMode; lang: Lang; item: Item }) {
  if (item.kind === 'builder') return <Settings mode={mode} b={item.b} />;
  if (item.kind === 'detail') return <DetailFrame mode={mode} />;
  if (item.kind === 'snippet') return <Snippet />;
  return <Public mode={mode} lang={lang} err={item.err} photo={item.photo} />;
}

const WIDTH: Record<ScreenMode, number> = { desktop: 1280, tablet: 820, mobile: 390 };
const LABEL: Record<ScreenMode, string> = {
  desktop: 'Desktop · 1280',
  tablet: 'Tabletă portret · 820',
  mobile: 'Telefon · 390',
};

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
            width: WIDTH[mode],
            height,
            position: 'relative',
            overflow: 'hidden',
            ...(mode === 'mobile' ? { borderRadius: 'var(--radius-xl)' } : {}),
          }}
        >
          <Body mode={mode} lang={lang} item={item} />
        </div>
      </NextIntlClientProvider>
    </div>
  );
}

// preview.html Board3 items: [label, item, desktopH, tabletH, mobileH]
type Row = [string, Item, number, number, number];
const S127: Row[] = [
  ['1 · Întrebările salonului', { kind: 'builder', b: { health: null } }, 640, 700, 870],
  [
    '2 · Întrebare nouă: o singură alegere, cu variantele',
    { kind: 'builder', b: { health: null, drawer: 'new' } },
    800,
    800,
    880,
  ],
  [
    '3 · Erori: fără text, o singură variantă',
    { kind: 'builder', b: { health: null, drawer: 'errors' } },
    770,
    770,
    870,
  ],
  ['4 · Pe pagina publică', { kind: 'public' }, 900, 900, 1030],
  [
    '5 · Pe pagina publică: răspuns obligatoriu lipsă',
    { kind: 'public', err: true },
    900,
    900,
    1030,
  ],
  ['6 · În detaliul programării', { kind: 'detail' }, 840, 1020, 1040],
];
const S146: Row[] = [
  [
    '7 · Constructorul: Notice-ul permanent, câmpurile medicale pornite',
    { kind: 'builder', b: { health: 'on' } },
    760,
    820,
    1060,
  ],
  [
    '8 · Câmpurile medicale oprite: fără link',
    { kind: 'builder', b: { health: 'off' } },
    760,
    820,
    1060,
  ],
  [
    '9 · Editorul: „Clientul poate adăuga o poză”',
    { kind: 'builder', b: { health: 'on', drawer: 'photo' } },
    900,
    900,
    1000,
  ],
  ['10 · Pagina publică: alegeți poza', { kind: 'public', photo: 'empty' }, 900, 900, 1080],
  ['11 · Se încarcă', { kind: 'public', photo: 'uploading' }, 900, 900, 1120],
  ['12 · Gata: poza atașată, se poate șterge', { kind: 'public', photo: 'done' }, 900, 900, 1080],
  ['13 · Eroare: tip greșit (HEIC)', { kind: 'public', photo: 'type' }, 920, 920, 1140],
  ['14 · Eroare: prea mare', { kind: 'public', photo: 'size' }, 920, 920, 1140],
  ['15 · Eroare: peste 5 poze la programare', { kind: 'public', photo: 'count' }, 920, 920, 1140],
];

// preview.html Loc146
const LOC: [string, Lang, ScreenMode, Theme, number, Item][] = [
  [
    'Deutsch · 1280 · Light · Foto zu groß',
    'de',
    'desktop',
    'light',
    920,
    { kind: 'public', photo: 'size' },
  ],
  [
    'Italiano · 390 · Dark · più di 5 foto',
    'it',
    'mobile',
    'dark',
    1160,
    { kind: 'public', photo: 'count' },
  ],
  [
    'Deutsch · 390 · Light · Gesundheitshinweis und Foto',
    'de',
    'mobile',
    'light',
    420,
    { kind: 'snippet' },
  ],
  ['Italiano · 390 · Dark · avviso e foto', 'it', 'mobile', 'dark', 420, { kind: 'snippet' }],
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
                  lang="ro"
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

export function BookingCustomFormsGallery() {
  return (
    <div className={f.base}>
      <div className={f.scrWrap}>
        <Board
          title="EasyBook — Întrebări la rezervare (formulare personalizate, B.12, S127)"
          rows={S127}
        />
        <Board title="S146 · Avertismentul despre sănătate și pozele la întrebări" rows={S146} />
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
