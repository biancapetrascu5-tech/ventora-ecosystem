'use client';

import { useTranslations } from 'next-intl';
import { Button, Combobox, Drawer, FormField, Input, Notice, Select, Toggle } from '@ventora/ui';
import { Info, useAutomationTexts } from './CrmAutomationsView';
import {
  AMOUNT_FIELD,
  automationParams,
  type AutomationItem,
  type Member,
  type ScreenMode,
} from './automations-format';
import s from './automations.module.css';

/* ClientDeskAutomations (S133) · the settings of one automation (Drawer): on / off (from now on,
   not backwards), when, what it does, the last run, the runs in 30 days; the members of the
   rotation („Între cine se rotește”, in this order); for the form automation, the transactional
   template and the owner of the lead, with the note that the confirmation is transactional.
   Without leave in v1 (decision 08.12.2026): no „Sari peste cine e în concediu”. The hours / days
   each automation waits for: a number field (decision 09.12.2026, not drawn: texts PROPUS, for
   design). Controlled: the page keeps the form. */

export type AutomationForm = {
  enabled: boolean;
  memberIds: string[];
  /** The hours / days as typed (AMOUNT_FIELD); '' for the automations without a number. */
  amount: string;
};
export type AutomationErrors = { members?: boolean; amount?: boolean; failed?: boolean };

export type AutomationDrawerProps = {
  mode: ScreenMode;
  automation: AutomationItem;
  members: Member[];
  form: AutomationForm;
  onChange?: (patch: Partial<AutomationForm>) => void;
  errors?: AutomationErrors;
  now: Date;
  timeZone?: string;
  busy?: boolean;
  onSave?: () => void;
  onCancel?: () => void;
  /** „Istoricul rulărilor”. */
  onHistory?: () => void;
  isOpen?: boolean;
  /** Drawn in a gallery frame. */
  framed?: boolean;
};

export function AutomationDrawer(p: AutomationDrawerProps) {
  const { t, title, when } = useAutomationTexts();
  const ui = useTranslations('ui');
  const mob = p.mode === 'mobile';
  const a = p.automation;
  const e = p.errors ?? {};
  const textOf = (k: 'trigger' | 'action') => t(`a.${a.code}.${k}`, automationParams(a));
  const amount = AMOUNT_FIELD[a.code];
  const footer = (
    <div className={`${s.foot} ${mob ? s.m : ''}`}>
      {p.onHistory ? (
        <Button variant="quiet" icon="history" onPress={p.onHistory}>
          {t('history')}
        </Button>
      ) : null}
      <span className={s.grow} />
      <Button variant="quiet" onPress={p.onCancel}>
        {t('cancel')}
      </Button>
      <Button
        variant="primary"
        icon="check"
        onPress={p.onSave}
        isPending={p.busy}
        isDisabled={!a.available}
      >
        {t('save')}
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
      title={title(a)}
      subtitle={t(`a.${a.code}.does`)}
      footer={footer}
      closeLabel={ui('close')}
    >
      <div className={s.stack}>
        {e.failed ? <Notice tone="danger" icon="circle-alert" title={t('err.failed')} /> : null}
        <Toggle
          isSelected={p.form.enabled}
          isDisabled={!a.available}
          description={t('onHelp')}
          onChange={(v) => p.onChange?.({ enabled: v })}
        >
          {t('onLabel')}
        </Toggle>
        <dl className={s.kv}>
          <dt className="caption">{t('k.trigger')}</dt>
          <dd className="body-small">{textOf('trigger')}</dd>
          <dt className="caption">{t('k.action')}</dt>
          <dd className="body-small">{textOf('action')}</dd>
          <dt className="caption">{t('k.last')}</dt>
          <dd className="body-small">
            {a.lastRunAt ? when(a.lastRunAt, p.now, p.timeZone) : t('never')}
          </dd>
          <dt className="caption">{t('k.runs')}</dt>
          <dd className="body-small">{String(a.runs30d)}</dd>
        </dl>
        {a.code === 'lead_round_robin' ? (
          <FormField
            label={t('f.members')}
            isRequired
            hint={e.members ? undefined : t('f.membersHelp')}
            error={e.members ? t('err.members') : undefined}
          >
            <Combobox
              multiple
              aria-label={t('f.members')}
              options={p.members.map((m) => ({ value: m.id, label: m.name }))}
              value={p.form.memberIds}
              onChange={(v) => p.onChange?.({ memberIds: v.map(String) })}
            />
          </FormField>
        ) : null}
        {amount ? (
          <FormField
            label={t(`f.amount.${a.code}`)}
            isRequired
            hint={e.amount ? undefined : t('f.amountHelp', { min: amount.min, max: amount.max })}
            error={e.amount ? t('err.amount', { min: amount.min, max: amount.max }) : undefined}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={amount.min}
              max={amount.max}
              value={p.form.amount}
              onChange={(ev) => p.onChange?.({ amount: ev.target.value })}
              isInvalid={!!e.amount}
              suffix={<span className="body-small muted">{t(`f.unit.${amount.unit}`)}</span>}
            />
          </FormField>
        ) : null}
        {a.code === 'site_form' ? (
          <>
            <FormField label={t('f.template')} hint={t('f.templateHelp')}>
              <Select
                aria-label={t('f.template')}
                value="conf"
                isDisabled={!a.available}
                options={[{ value: 'conf', label: t('f.templateConf') }]}
              />
            </FormField>
            <FormField label={t('f.owner')}>
              <Select
                aria-label={t('f.owner')}
                value="rot"
                isDisabled={!a.available}
                options={[
                  { value: 'rot', label: t('f.ownerRot') },
                  ...p.members.map((m) => ({ value: m.id, label: m.name })),
                ]}
              />
            </FormField>
            <Info icon="shield">{t('f.transactional')}</Info>
            {a.available ? null : <Info icon="clock">{t('a.site_form.soon')}</Info>}
          </>
        ) : null}
        <Info>{t('f.log')}</Info>
      </div>
    </Drawer>
  );
}
