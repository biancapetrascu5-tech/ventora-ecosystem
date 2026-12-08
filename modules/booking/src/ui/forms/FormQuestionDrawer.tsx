'use client';

import { useTranslations } from 'next-intl';
import {
  Button,
  Combobox,
  type ComboboxOption,
  type ComboboxOptionGroup,
  Drawer,
  FormField,
  Icon,
  IconButton,
  Input,
  Notice,
  Select,
  Toggle,
} from '@ventora/ui';
import type { ScreenMode } from '../services/BookingServicesView';
import {
  FORM_KINDS,
  isChoice,
  type FormKind,
  type QuestionErrors,
  type QuestionForm,
} from './forms-format';

export {
  emptyQuestion,
  isChoice,
  validateQuestion,
  type QuestionErrors,
  type QuestionForm,
} from './forms-format';
import sv from '../services/services.module.css';
import s from './forms.module.css';

/* BookingCustomForms (S127, S146) · the editor of a question (Drawer): the question, the answer
   type, the options of a choice (at least two, in order), „Clientul poate adăuga o poză” (S146),
   the help text, the services (empty = all), „Răspunsul e obligatoriu”, „Apare și când echipa face
   programarea din Hub”. The errors: no question, fewer than two options, with the summary Notice.
   Controlled: the page keeps the form and the errors. */

export type FormQuestionDrawerProps = {
  mode: ScreenMode;
  isNew: boolean;
  form: QuestionForm;
  onChange?: (patch: Partial<QuestionForm>) => void;
  errors?: QuestionErrors;
  /** The services, grouped by category as in BookingNew. */
  services: (ComboboxOption | ComboboxOptionGroup)[];
  /** S146: the health Notice and the photo toggle; false: the S127 editor. */
  s146?: boolean;
  busy?: boolean;
  onSave?: () => void;
  onCancel?: () => void;
  isOpen?: boolean;
  /** Drawn in a gallery frame. */
  framed?: boolean;
};

export function FormQuestionDrawer(p: FormQuestionDrawerProps) {
  const t = useTranslations('booking');
  const ui = useTranslations('ui');
  const mob = p.mode === 'mobile';
  const e = p.errors ?? {};
  const f = p.form;
  const set = (patch: Partial<QuestionForm>) => p.onChange?.(patch);
  const footer = (
    <div className={`${sv.foot} ${mob ? sv.m : ''}`}>
      <span className={sv.grow} />
      <Button variant="quiet" onPress={p.onCancel}>
        {ui('cancel')}
      </Button>
      <Button variant="primary" icon="check" onPress={p.onSave} isPending={p.busy}>
        {p.isNew ? t('forms.create') : t('forms.save')}
      </Button>
    </div>
  );
  return (
    <Drawer
      contained={p.framed}
      isOpen={p.framed ? undefined : p.isOpen}
      onOpenChange={(o) => !o && p.onCancel?.()}
      onClose={p.onCancel}
      layout={mob ? 'full' : 'auto'}
      width={520}
      title={p.isNew ? t('forms.editTitle') : t('forms.editTitleEdit')}
      footer={footer}
    >
      <div className={sv.stack}>
        {p.s146 ? (
          <Notice tone="attention" icon="shield">
            {t('forms.health.notice')}
          </Notice>
        ) : null}
        {e.summary ? (
          <Notice tone="danger" icon="circle-alert" title={t('forms.err.summary')} />
        ) : null}
        <FormField
          label={t('forms.label')}
          isRequired
          hint={e.label ? undefined : t('forms.labelHelp')}
          error={e.label ? t('forms.err.label') : undefined}
        >
          <Input
            value={f.label}
            isInvalid={!!e.label}
            maxLength={160}
            onChange={(ev) => set({ label: ev.target.value })}
          />
        </FormField>
        <FormField label={t('forms.typeLabel')} isRequired>
          <Select
            value={f.kind}
            aria-label={t('forms.typeLabel')}
            options={FORM_KINDS.map((k) => ({ value: k, label: t(`forms.type.${k}`) }))}
            onChange={(v) => set({ kind: v as FormKind })}
          />
        </FormField>
        {isChoice(f.kind) ? (
          <FormField
            label={t('forms.options')}
            isRequired
            hint={e.options ? undefined : t('forms.optionsHelp')}
            error={e.options ? t('forms.err.options') : undefined}
          >
            <div className={sv.stack}>
              {f.options.map((o, i) => (
                <div key={i} className={s.option}>
                  <Icon icon="grip-vertical" size={16} />
                  <div className={s.grow}>
                    <Input
                      value={o}
                      isInvalid={!!e.options}
                      maxLength={80}
                      aria-label={`${t('forms.options')} ${i + 1}`}
                      onChange={(ev) =>
                        set({
                          options: f.options.map((x, j) => (j === i ? ev.target.value : x)),
                        })
                      }
                    />
                  </div>
                  <IconButton
                    icon="x"
                    size="sm"
                    label={t('forms.optionRemove')}
                    onPress={() => set({ options: f.options.filter((_, j) => j !== i) })}
                  />
                </div>
              ))}
              <div>
                <Button
                  size="sm"
                  variant="quiet"
                  icon="plus"
                  onPress={() => set({ options: [...f.options, ''] })}
                >
                  {t('forms.optionAdd')}
                </Button>
              </div>
            </div>
          </FormField>
        ) : null}
        {p.s146 ? (
          <Toggle
            isSelected={f.photo}
            description={t('forms.photo.help')}
            onChange={(v) => set({ photo: v })}
          >
            {t('forms.photo.label')}
          </Toggle>
        ) : null}
        <FormField
          label={t('forms.help')}
          isOptional
          optionalLabel={ui('optional')}
          hint={t('forms.helpHelp')}
        >
          <Input value={f.help} maxLength={240} onChange={(ev) => set({ help: ev.target.value })} />
        </FormField>
        <FormField
          label={t('forms.services')}
          isOptional
          optionalLabel={ui('optional')}
          hint={t('forms.servicesHelp')}
        >
          <Combobox
            multiple
            options={p.services}
            value={f.serviceIds}
            placeholder={t('forms.servicesAll')}
            onChange={(v) => set({ serviceIds: v.map(String) })}
          />
        </FormField>
        <Toggle isSelected={f.required} onChange={(v) => set({ required: v })}>
          {t('forms.required')}
        </Toggle>
        <Toggle isSelected={f.inHub} onChange={(v) => set({ inHub: v })}>
          {t('forms.where')}
        </Toggle>
      </div>
    </Drawer>
  );
}
