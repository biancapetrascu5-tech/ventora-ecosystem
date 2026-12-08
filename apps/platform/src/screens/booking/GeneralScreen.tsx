'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { DialogTrigger } from '@ventora/ui';
import {
  BehaviorOnDialog,
  BookingGeneralView,
  BookingSettingsHeader,
  SETTINGS_TABS_APP,
  SettingsToast,
} from '@ventora/booking/ui';
import type { ClosuresPageData } from '@/server/booking-closures-actions';
import {
  saveGeneral,
  setBehaviorNote,
  type GeneralPageData,
  type GeneralSaveError,
} from '@/server/booking-general-actions';
import { ClosuresSection } from './ClosuresSection';
import {
  bufferOf,
  checkGeneral,
  formToWeek,
  hasGeneralErrors,
  hoursChanged,
  isGeneralDirty,
  weekToForm,
  type GeneralErrors,
  type GeneralForm,
} from './general-format';
import { useMode } from './useMode';

/* Decision 7, screen 9 — EasyBook · Setări › „General”: the business's hours, the booking rules, the
   behaviour note (S139) and, under them, „Zile libere” (lot C, ClosuresSection). The view is in
   modules/booking/src/ui (the same component as the gallery). The hours and the rules are saved
   together with „Salvează schimbările”; the switch of the note is saved at once (on after the
   dialog of S139, off without one). */

const formOf = (d: GeneralPageData): GeneralForm => ({
  hours: weekToForm(d.week),
  rules: {
    notice: d.noticeMin,
    cancel: d.freeCancelHours,
    buffer: String(d.bufferMin),
    confirm: d.confirmationMode,
  },
  noShows: d.behavior.noShows,
  months: d.behavior.months,
});

export function GeneralScreen({
  initial,
  closures,
}: {
  initial: GeneralPageData;
  closures: ClosuresPageData;
}) {
  const mode = useMode();
  const router = useRouter();
  const t = useTranslations('booking.general');
  const b = useTranslations('booking.behavior');
  const settings = useTranslations('booking.settings');
  const ui = useTranslations('ui');
  const [data, setData] = useState(initial);
  const [form, setForm] = useState(() => formOf(initial));
  const [errors, setErrors] = useState<GeneralErrors>({});
  const [saveError, setSaveError] = useState<GeneralSaveError | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<false | 'ask' | 'busy'>(false);
  const [toast, setToast] = useState<string | null>(null);

  const saved = formOf(data);
  const dirty = isGeneralDirty(form, saved);

  const change = (next: GeneralForm) => {
    setForm(next);
    setSaveError(null);
    // an error goes away when its field is right again
    const e = checkGeneral(next);
    setErrors({
      hours: errors.hours?.filter((w) => e.hours?.includes(w)),
      buffer: errors.buffer && e.buffer,
    });
  };

  const save = async () => {
    const e = checkGeneral(form);
    if (hasGeneralErrors(e)) return setErrors(e);
    setBusy(true);
    const res = await saveGeneral({
      week: hoursChanged(form.hours, saved.hours) ? formToWeek(form.hours) : undefined,
      noticeMin: form.rules.notice,
      freeCancelHours: form.rules.cancel,
      bufferMin: bufferOf(form.rules.buffer)!,
      confirmationMode: form.rules.confirm,
      noShows: form.noShows,
      months: form.months,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.error === 'buffer') return setErrors({ ...errors, buffer: true });
      return setSaveError(res.error);
    }
    setData(res.data);
    setForm(formOf(res.data));
    setErrors({});
    setToast(res.cut.length ? t('cut', { names: res.cut.join(', ') }) : t('saved'));
  };

  // the note's switch keeps the unsaved hours and rules of the form
  const applyNote = (next: GeneralPageData) => {
    setData((d) => ({ ...d, behavior: next.behavior }));
    setForm((f) => ({ ...f, noShows: next.behavior.noShows, months: next.behavior.months }));
  };

  const turnNote = async (on: boolean) => {
    if (on) setAsking('busy');
    const res = await setBehaviorNote(on);
    setAsking(false);
    if (!res.ok) return setSaveError(res.error);
    applyNote(res.data);
    setToast(on ? b('onDone') : t('saved'));
  };

  return (
    <>
      <BookingSettingsHeader
        mode={mode}
        tab="general"
        tabs={SETTINGS_TABS_APP}
        title={settings('tabs.general')}
        description={b('pageLead')}
        onTabChange={(next) => {
          if (next !== 'general') router.push(`/booking/settings/${next}`);
        }}
      />
      <BookingGeneralView
        mode={mode}
        hours={form.hours}
        hoursErrors={errors.hours}
        onHours={(w, d) => change({ ...form, hours: { ...form.hours, [w]: d } })}
        rules={form.rules}
        bufferError={errors.buffer ? t('rules.bufferErr') : null}
        onRules={(patch) => change({ ...form, rules: { ...form.rules, ...patch } })}
        behavior={{ enabled: data.behavior.enabled, noShows: form.noShows, months: form.months }}
        onBehaviorToggle={(on) => (on ? setAsking('ask') : void turnNote(false))}
        onBehaviorRule={(patch) => change({ ...form, ...patch })}
        error={
          saveError === 'forbidden'
            ? t('forbidden')
            : saveError === 'hours' || saveError === 'failed'
              ? t('saveErr')
              : null
        }
        dirty={dirty}
        busy={busy}
        onSave={() => void save()}
        onDiscard={() => {
          setForm(saved);
          setErrors({});
          setSaveError(null);
        }}
      />
      <ClosuresSection initial={closures} />
      <DialogTrigger isOpen={!!asking} onOpenChange={(o) => !o && setAsking(false)}>
        {asking ? (
          <BehaviorOnDialog
            mode={mode}
            busy={asking === 'busy'}
            onConfirm={() => void turnNote(true)}
            onCancel={() => setAsking(false)}
          />
        ) : (
          <span />
        )}
      </DialogTrigger>
      {toast && (
        <SettingsToast
          mode={mode}
          title={toast}
          onDismiss={() => setToast(null)}
          dismissLabel={ui('close')}
        />
      )}
    </>
  );
}
