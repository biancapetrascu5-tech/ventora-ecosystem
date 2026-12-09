'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AMOUNT_FIELD,
  AutomationDrawer,
  CrmAutomationsView,
  amountText,
  parseAmount,
  useAutomationTexts,
  type AutomationCode,
  type AutomationErrors,
  type AutomationForm,
  type AutomationItem,
} from '@ventora/crm/ui';
import { useMode } from '@/screens/booking/useMode';
import { saveCrmAutomation, type AutomationsPageData } from '@/server/crm-actions';

/* Lot CR-UI.1 — ClientDesk · Setări › Automatizări (ClientDeskAutomations, S133; CR.13b views).
   The switch in a row turns an automation on / off from now on; the rotation without members
   opens its Drawer with the error. The Drawer saves on / off with the members of the rotation or
   the hours / days (decision 09.12.2026). „Istoricul rulărilor” is its own page. */

type Toast = { title: string; description?: string; tone?: 'done' | 'danger' };

export function AutomationsScreen({ initial }: { initial: AutomationsPageData }) {
  const router = useRouter();
  const mode = useMode();
  const { t, title } = useAutomationTexts();
  const [autos, setAutos] = useState<AutomationItem[]>(initial.automations);
  const [busy, setBusy] = useState<AutomationCode | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [open, setOpen] = useState<AutomationItem | null>(null);
  const [form, setForm] = useState<AutomationForm>({ enabled: false, memberIds: [], amount: '' });
  const [errors, setErrors] = useState<AutomationErrors>({});
  const [saving, setSaving] = useState(false);
  const now = new Date();

  const replace = (a: AutomationItem) =>
    setAutos((list) => list.map((x) => (x.code === a.code ? a : x)));
  const switched = (a: AutomationItem) =>
    setToast(
      a.enabled
        ? { title: t('onToast', { name: title(a) }), description: t(`onToastDesc.${a.code}`) }
        : { title: t('offToast', { name: title(a) }) },
    );
  const openDrawer = (a: AutomationItem, enabled = a.enabled, err: AutomationErrors = {}) => {
    setOpen(a);
    setForm({ enabled, memberIds: a.settings.memberIds ?? [], amount: amountText(a) });
    setErrors(err);
  };

  const toggle = async (code: AutomationCode, on: boolean) => {
    const a = autos.find((x) => x.code === code);
    if (!a) return;
    // the rotation needs its members first (settings.memberIds required)
    if (on && code === 'lead_round_robin' && !(a.settings.memberIds ?? []).length) {
      openDrawer(a, true, { members: true });
      return;
    }
    setBusy(code);
    const r = await saveCrmAutomation(code, on);
    setBusy(null);
    if (r.ok) {
      replace(r.value);
      switched(r.value);
    } else if (r.error === 'members') {
      openDrawer(a, true, { members: true });
    } else {
      setToast({ title: t('err.failed'), tone: 'danger' });
    }
  };

  const save = async () => {
    if (!open) return;
    const field = AMOUNT_FIELD[open.code];
    const amount = field ? parseAmount(open.code, form.amount) : null;
    const next: AutomationErrors = {
      members: open.code === 'lead_round_robin' && form.enabled && form.memberIds.length === 0,
      amount: !!field && amount === null,
    };
    if (next.members || next.amount) return setErrors(next);
    const settings =
      open.code === 'lead_round_robin'
        ? { memberIds: form.memberIds }
        : field && amount !== null
          ? { [field.key]: amount }
          : undefined;
    setSaving(true);
    const r = await saveCrmAutomation(open.code, form.enabled, settings);
    setSaving(false);
    if (!r.ok) {
      return setErrors(
        r.error === 'members'
          ? { members: true }
          : r.error.startsWith('invalid:settings.') && field
            ? { amount: true }
            : { failed: true },
      );
    }
    const was = open.enabled;
    replace(r.value);
    setOpen(null);
    if (was !== r.value.enabled) switched(r.value);
    else setToast({ title: t('savedToast') });
  };

  return (
    <>
      <CrmAutomationsView
        mode={mode}
        automations={autos}
        members={initial.members}
        now={now}
        timeZone={initial.timeZone}
        onOpen={(code) => {
          const a = autos.find((x) => x.code === code);
          if (a) openDrawer(a);
        }}
        onToggle={(code, on) => void toggle(code, on)}
        busy={busy}
        toast={toast ? { ...toast, onDismiss: () => setToast(null) } : null}
      />
      {open ? (
        <AutomationDrawer
          mode={mode}
          isOpen
          automation={open}
          members={initial.members}
          form={form}
          onChange={(patch) => {
            setForm((f) => ({ ...f, ...patch }));
            setErrors({});
          }}
          errors={errors}
          now={now}
          timeZone={initial.timeZone}
          busy={saving}
          onSave={() => void save()}
          onCancel={() => setOpen(null)}
          onHistory={() => router.push(`/crm/settings/automations/history?code=${open.code}`)}
        />
      ) : null}
    </>
  );
}
