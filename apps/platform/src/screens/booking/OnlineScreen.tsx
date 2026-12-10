'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  BookingOnlineSettingsView,
  BookingSettingsHeader,
  SETTINGS_TABS_APP,
  SettingsToast,
  useNewTexts,
} from '@ventora/booking/ui';
import {
  saveOnlineSettings,
  type OnlinePageData,
  type OnlineSaveError,
} from '@/server/booking-online-actions';
import { phoneText } from './public/public-format';
import {
  changedServices,
  checkOnline,
  hasOnlineErrors,
  isDirty,
  type OnlineErrors,
  type OnlineForm,
} from './online-format';
import { depositRows, riskOf } from './online-deposit';
import { downloadQr } from './online-qr';
import { useMode } from './useMode';

/* Decision 7, screen 8 — EasyBook · Setări › „Rezervări online” (BookingOnlineSettings, S146): the
   state and the actions of the page. The view is in modules/booking/src/ui (the same component as
   the gallery). A member without booking:settings sees it read only (frame 4).
   „Descarcă codul QR” saves the link as an SVG, with the repo's encoder (online-qr.ts).
   „Avansul și garanția” and „Avans obligatoriu pentru «Risc ridicat»” come from „Plăți și avans”
   (B.22b, online-deposit.ts). Not drawn here, for lack of data (the gallery draws them; the report
   lists them): the setup state (the S140 guide is not built), the card saved as a guarantee and
   the late-cancellation fee (B.22c). */

const formOf = (d: OnlinePageData): OnlineForm => ({
  enabled: d.enabled,
  cutoff: String(d.manageCutoffHours),
  message: d.afterBookingMessage,
  services: Object.fromEntries(d.services.map((x) => [x.id, x.on])),
  highRisk: d.deposit?.highRisk ?? false,
});

export function OnlineScreen({ initial }: { initial: OnlinePageData }) {
  const mode = useMode();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('booking.online');
  const ui = useTranslations('ui');
  const nx = useNewTexts();
  const [data, setData] = useState(initial);
  const [form, setForm] = useState(() => formOf(initial));
  const [errors, setErrors] = useState<OnlineErrors>({});
  const [saveError, setSaveError] = useState<OnlineSaveError | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const saved = formOf(data);
  const dirty = isDirty(form, saved);
  const url = `https://${data.host}/r/${data.slug}`;
  const offSince = data.offSince
    ? new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'long',
        timeZone: data.timeZone,
      }).format(new Date(data.offSince))
    : null;

  const change = (patch: Partial<OnlineForm>) => {
    const next = { ...form, ...patch };
    setForm(next);
    setSaveError(null);
    // an error goes away when its field is right again
    const e = checkOnline(next);
    setErrors({ cutoff: errors.cutoff && e.cutoff, message: errors.message && e.message });
  };

  const save = async () => {
    const e = checkOnline(form);
    if (hasOnlineErrors(e)) return setErrors(e);
    setBusy(true);
    const res = await saveOnlineSettings({
      enabled: form.enabled,
      manageCutoffHours: Number(form.cutoff.trim()),
      afterBookingMessage: form.message,
      services: changedServices(form, saved),
      highRisk: form.highRisk !== saved.highRisk ? form.highRisk : undefined,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.error === 'cutoff') return setErrors({ ...errors, cutoff: true });
      if (res.error === 'message') return setErrors({ ...errors, message: true });
      return setSaveError(res.error);
    }
    setData(res.data);
    setForm(formOf(res.data));
    setErrors({});
    setToast(t('saved'));
  };

  const go = (href: string) => router.push(href);
  const ro = !data.canSettings;

  return (
    <>
      <BookingSettingsHeader
        mode={mode}
        tab="online"
        tabs={SETTINGS_TABS_APP}
        description={t('lead')}
        onTabChange={(tab) => {
          if (tab !== 'online') router.push(`/booking/settings/${tab}`);
        }}
      />
      <BookingOnlineSettingsView
        mode={mode}
        enabled={form.enabled}
        readOnly={ro}
        phone={data.phone ? phoneText(data.phone) : '—'}
        offSince={form.enabled ? null : (offSince ?? null)}
        link={url.replace(/^https:\/\//, '')}
        onToggle={(enabled) => change({ enabled })}
        onCopy={() => {
          void navigator.clipboard?.writeText(url).then(
            () => setToast(t('page.copied')),
            () => undefined,
          );
        }}
        onPreview={() => window.open(url, '_blank', 'noopener')}
        onQr={() => downloadQr(url, data.slug)}
        services={data.services.map((x) => ({
          id: x.id,
          name: x.name,
          who: x.who,
          on: form.services[x.id] ?? x.on,
        }))}
        onServiceToggle={(id, on) => change({ services: { ...form.services, [id]: on } })}
        onFixService={() => go('/booking/settings/services')}
        deposit={depositRows(data.deposit, data.stripeReady, {
          servicesV: (n, list) => t('dep.servicesV', { n, list }),
          servicesAll: t('dep.servicesAll'),
          amountV: (percent) => t('dep.amountV', { percent }),
          percent: (n) => new Intl.NumberFormat(locale, { style: 'percent' }).format(n / 100),
          money: nx.money,
        })}
        onDeposit={() => go('/booking/settings/payments')}
        cutoff={form.cutoff}
        cutoffError={errors.cutoff ? t('chg.err') : null}
        onCutoff={(cutoff) => change({ cutoff })}
        freeCancelHours={data.freeCancelHours}
        questions={data.questions}
        onQuestions={() => go('/booking/settings/online/questions')}
        blocked={data.blocked}
        onBlocked={() => go('/booking/clients?filter=blocked')}
        risk={riskOf(data.behaviorNote, data.deposit, form.highRisk)}
        onRisk={(highRisk) => change({ highRisk })}
        message={form.message}
        messageError={errors.message ? t('msg.err') : null}
        onMessage={(message) => change({ message })}
        dirty={dirty}
        busy={busy}
        onSave={() => void save()}
        error={saveError === 'forbidden' ? t('forbidden') : saveError ? t('saveErr') : null}
      />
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
