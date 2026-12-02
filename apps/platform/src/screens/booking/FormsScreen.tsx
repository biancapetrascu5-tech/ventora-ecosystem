'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ComboboxOption, ComboboxOptionGroup } from '@ventora/ui';
import {
  BookingFormsView,
  BookingSettingsHeader,
  FormQuestionDrawer,
  SETTINGS_TABS_S127,
  SettingsToast,
  emptyQuestion,
  fromServerKind,
  isChoice,
  toServerKind,
  validateQuestion,
  type QuestionErrors,
  type QuestionForm,
  type QuestionRow,
} from '@ventora/booking/ui';
import {
  removeFormQuestion,
  reorderFormQuestionsAction,
  saveFormQuestion,
  type FormQuestionData,
  type FormsPageData,
} from '@/server/booking-forms-actions';
import { useMode } from './useMode';

/* BookingCustomForms (S127, S146; server B.12) — EasyBook · Setări › Rezervări online ›
   „Întrebări la rezervare”. The list, the editor in a Drawer, moving up / down from the row menu and
   deleting (archived: the answers already given stay on their bookings). The drag handle is drawn as
   in the design; the order changes from the menu (the DataTable has no drag and drop). The medical
   fields screen (BookingHealthFields) does not exist yet: the Notice has no link (NECESITĂ ECRAN). */

const formOf = (q: FormQuestionData): QuestionForm => ({
  label: q.label,
  kind: fromServerKind(q.kind),
  options: q.options ?? [],
  help: q.helpText ?? '',
  serviceIds: q.serviceIds ?? [],
  required: q.required,
  inHub: q.inHub,
  photo: q.allowsPhoto,
});

export function FormsScreen({ initial }: { initial: FormsPageData }) {
  const router = useRouter();
  const mode = useMode();
  const t = useTranslations('booking');
  const ui = useTranslations('ui');
  const [questions, setQuestions] = useState(initial.questions);
  const [editing, setEditing] = useState<{ id: string | null; form: QuestionForm } | null>(null);
  const [errors, setErrors] = useState<QuestionErrors>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const names = new Map(initial.services.map((s) => [s.id, s.name]));
  const rows: QuestionRow[] = questions.map((q) => ({
    id: q.id,
    label: q.label,
    kind: fromServerKind(q.kind),
    services: q.serviceIds?.length
      ? q.serviceIds
          .map((id) => names.get(id) ?? '')
          .filter(Boolean)
          .join(', ')
      : t('forms.servicesAll'),
    required: q.required,
    photo: q.allowsPhoto,
  }));

  // the services grouped by category (BookingNew); without a category, at the end
  const groups = new Map<string, { value: string; label: string }[]>();
  for (const sv of initial.services) {
    const key = sv.category ?? '';
    groups.set(key, [...(groups.get(key) ?? []), { value: sv.id, label: sv.name }]);
  }
  const serviceOptions: (ComboboxOption | ComboboxOptionGroup)[] = [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : 0))
    .flatMap(([label, options]): (ComboboxOption | ComboboxOptionGroup)[] =>
      label ? [{ label, options }] : options,
    );

  const failed = () => setToast(t('client.failed'));

  const save = async () => {
    if (!editing) return;
    const f = editing.form;
    const e = validateQuestion(f);
    setErrors(e);
    if (e.summary) return;
    setBusy(true);
    const r = await saveFormQuestion(editing.id, {
      label: f.label.trim(),
      kind: toServerKind(f.kind),
      options: isChoice(f.kind) ? f.options.map((o) => o.trim()).filter(Boolean) : null,
      helpText: f.help.trim() || null,
      serviceIds: f.serviceIds.length ? f.serviceIds : null,
      required: f.required,
      inHub: f.inHub,
      allowsPhoto: f.photo,
    });
    setBusy(false);
    if (r.ok) {
      setQuestions(r.value);
      setEditing(null);
    } else if (r.error.startsWith('invalid:label')) {
      setErrors({ summary: true, label: true });
    } else if (r.error.startsWith('invalid:options')) {
      setErrors({ summary: true, options: true });
    } else failed();
  };

  const move = async (id: string, by: -1 | 1) => {
    const ids = questions.map((q) => q.id);
    const i = ids.indexOf(id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    const r = await reorderFormQuestionsAction(ids);
    if (r.ok) setQuestions(r.value);
    else failed();
  };

  const remove = async (id: string) => {
    const r = await removeFormQuestion(id);
    if (r.ok) setQuestions(r.value);
    else failed();
  };

  return (
    <>
      <BookingSettingsHeader
        mode={mode}
        tab="online"
        tabs={SETTINGS_TABS_S127}
        description={null}
        onTabChange={(tab) => {
          if (tab !== 'online') router.push(`/booking/settings/${tab}`);
        }}
      />
      <BookingFormsView
        mode={mode}
        rows={rows}
        health={initial.health}
        onAdd={() => {
          setErrors({});
          setEditing({ id: null, form: emptyQuestion() });
        }}
        onEdit={(id) => {
          const q = questions.find((x) => x.id === id);
          if (!q) return;
          setErrors({});
          setEditing({ id, form: formOf(q) });
        }}
        onMove={(id, by) => void move(id, by)}
        onRemove={(id) => void remove(id)}
      />
      {editing && (
        <FormQuestionDrawer
          mode={mode}
          isOpen
          isNew={editing.id === null}
          form={editing.form}
          s146
          onChange={(patch) =>
            setEditing((x) => {
              if (!x) return x;
              const form = { ...x.form, ...patch };
              // a choice starts with two empty options
              if (patch.kind && isChoice(patch.kind) && form.options.length === 0) {
                form.options = ['', ''];
              }
              return { ...x, form };
            })
          }
          errors={errors}
          services={serviceOptions}
          busy={busy}
          onSave={() => void save()}
          onCancel={() => setEditing(null)}
        />
      )}
      {toast && (
        <SettingsToast
          mode={mode}
          tone="danger"
          title={toast}
          onDismiss={() => setToast(null)}
          dismissLabel={ui('close')}
        />
      )}
    </>
  );
}
