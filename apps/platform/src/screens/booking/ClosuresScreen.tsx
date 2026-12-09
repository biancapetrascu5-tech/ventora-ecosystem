'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { DialogTrigger } from '@ventora/ui';
import {
  BookingClosuresView,
  BookingSettingsHeader,
  ClosureDialog,
  RemoveClosureDialog,
  SETTINGS_TABS_S150,
  SettingsToast,
  type ClosureForm,
  type ClosureFormError,
  type ClosureRow,
} from '@ventora/booking/ui';
import {
  countClosureConflicts,
  removeClosure,
  saveClosure,
  type ClosuresPageData,
} from '@/server/booking-closures-actions';
import { useMode } from './useMode';

/* Screen 7, lot C — EasyBook · Setări › General › „Zile libere” (BookingClosures S150): the state
   and the actions of the page. The list and the dialogs are in modules/booking/src/ui (the same
   components as the gallery). The end before the start is shown before saving; the overlap comes
   from the server (B.10b) and names the day off it touches. The appointments already in those days
   are only counted („Ai 3 programări în aceste zile”), never cancelled. The rest of Setări › General
   (the business's hours) is another screen (NEFĂCUT in this lot). */

type FormState = {
  id: string | null;
  form: ClosureForm;
  error: ClosureFormError;
  appointments: number;
  busy: boolean;
};

type Overlay =
  ({ kind: 'form' } & FormState) | { kind: 'remove'; row: ClosureRow; busy: boolean } | null;

const overlaps = (a: ClosureRow, f: ClosureForm, id: string | null) =>
  a.id !== id &&
  a.startsOn <= f.endsOn &&
  f.startsOn <= a.endsOn &&
  (a.locationId === null || f.locationId === null || a.locationId === f.locationId);

export function ClosuresScreen({ initial }: { initial: ClosuresPageData }) {
  const mode = useMode();
  const router = useRouter();
  const t = useTranslations('booking.closures');
  const settings = useTranslations('booking.settings');
  const ui = useTranslations('ui');
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [toast, setToast] = useState(false);

  const places = Object.fromEntries(
    data.locations.map((l) => [l.id, `${data.businessName} · ${l.name}`]),
  );
  const all = [...data.upcoming, ...data.past];

  // „Ai 3 programări în aceste zile”: counted again when the dates or the place change
  const form = overlay?.kind === 'form' ? overlay.form : null;
  useEffect(() => {
    if (!form || form.endsOn < form.startsOn) return;
    let live = true;
    void countClosureConflicts(form).then((n) => {
      if (live) setOverlay((o) => (o?.kind === 'form' ? { ...o, appointments: n } : o));
    });
    return () => {
      live = false;
    };
  }, [form?.startsOn, form?.endsOn, form?.locationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const openForm = (id: string | null) => {
    const row = id ? all.find((r) => r.id === id) : null;
    setOverlay({
      kind: 'form',
      id: row?.id ?? null,
      form: {
        startsOn: row?.startsOn ?? data.today,
        endsOn: row?.endsOn ?? data.today,
        locationId: row?.locationId ?? null,
        reason: row?.reason ?? '',
      },
      error: null,
      appointments: 0,
      busy: false,
    });
  };

  const submit = async (o: { kind: 'form' } & FormState) => {
    if (o.form.endsOn < o.form.startsOn) return setOverlay({ ...o, error: 'order' });
    setOverlay({ ...o, busy: true, error: null });
    const res = await saveClosure({ id: o.id ?? undefined, ...o.form });
    if (!res.ok) {
      return setOverlay({
        ...o,
        busy: false,
        error: res.error === 'order' || res.error === 'overlap' ? res.error : 'failed',
      });
    }
    setData(res.data);
    setOverlay(null);
    setToast(true);
  };

  const confirmRemove = async (row: ClosureRow) => {
    setOverlay({ kind: 'remove', row, busy: true });
    const res = await removeClosure(row.id);
    if (res.ok) setData(res.data);
    setOverlay(null);
  };

  return (
    <>
      <BookingSettingsHeader
        mode={mode}
        tab="general"
        tabs={SETTINGS_TABS_S150}
        title={settings('tabs.general')}
        description={null}
        onTabChange={(next) => {
          if (next !== 'general') router.push(`/booking/settings/${next}`);
        }}
      />
      <BookingClosuresView
        mode={mode}
        tab={tab}
        onTabChange={setTab}
        rows={tab === 'upcoming' ? data.upcoming : data.past}
        counts={{ upcoming: data.upcoming.length, past: data.past.length }}
        places={places}
        onAdd={() => openForm(null)}
        onEdit={openForm}
        onRemove={(id) => {
          const row = all.find((r) => r.id === id);
          if (row) setOverlay({ kind: 'remove', row, busy: false });
        }}
      />
      <DialogTrigger isOpen={!!overlay} onOpenChange={(o) => !o && setOverlay(null)}>
        {overlay?.kind === 'form' ? (
          <ClosureDialog
            mode={mode}
            isEdit={!!overlay.id}
            form={overlay.form}
            onChange={(f) => setOverlay({ ...overlay, form: f, error: null })}
            today={data.today}
            locations={data.locations.map((l) => ({ id: l.id, label: places[l.id]! }))}
            error={overlay.error}
            overlapWith={
              overlay.error === 'overlap'
                ? (all.find((r) => overlaps(r, overlay.form, overlay.id)) ?? null)
                : null
            }
            appointments={overlay.appointments}
            onAppointments={() => router.push('/booking/appointments')}
            busy={overlay.busy}
            onSubmit={() => void submit(overlay)}
            onCancel={() => setOverlay(null)}
          />
        ) : overlay?.kind === 'remove' ? (
          <RemoveClosureDialog
            mode={mode}
            row={overlay.row}
            busy={overlay.busy}
            onConfirm={() => void confirmRemove(overlay.row)}
            onCancel={() => setOverlay(null)}
          />
        ) : (
          <span />
        )}
      </DialogTrigger>
      {toast && (
        <SettingsToast
          mode={mode}
          title={t('saved')}
          onDismiss={() => setToast(false)}
          dismissLabel={ui('close')}
        />
      )}
    </>
  );
}
