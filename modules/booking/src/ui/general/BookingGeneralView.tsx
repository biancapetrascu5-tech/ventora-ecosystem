'use client';

import { useTranslations } from 'next-intl';
import {
  Button,
  DatePicker,
  Dialog,
  FormField,
  Icon,
  Input,
  Notice,
  SegmentedControl,
  Select,
  Sheet,
  SheetSection,
  StatusPill,
  Toggle,
} from '@ventora/ui';
import type { ScreenMode } from '../services/BookingServicesView';
import { WEEKDAYS } from '../team/team-format';
import { useTeamTexts } from '../team/team-texts';
import type { LocationDayForm } from '../locations/BookingLocationsView';
import sv from '../services/services.module.css';
import s from './general.module.css';

/* Decision 7, screen 9 — EasyBook · Setări › „General” (BookingSettings + BookingBehaviorNote S139;
   „Zile libere”, BookingClosures S150, is drawn under it by the page). The sections of
   BookingSettings/preview.html that S127 moved to their own tabs are not here: „Resurse” (tab
   Resurse) and „Reamintiri” (tab Mesaje). The late-cancellation fee toggle comes with B.22c.
   Controlled: the page keeps the form, the errors and the save. */

export type GeneralRules = {
  /** noticeMin: how long before, at least, a client books online (minutes). */
  notice: number;
  /** freeCancelHours: until how many hours before the client cancels online. */
  cancel: number;
  /** bufferMin, as typed („10”). */
  buffer: string;
  confirm: 'auto' | 'manual';
};

export type BehaviorRule = { enabled: boolean; noShows: 2 | 3; months: 3 | 6 | 12 };

export type BookingGeneralViewProps = {
  mode: ScreenMode;
  /** weekday (1 = Monday … 7 = Sunday) → the day. */
  hours: Record<number, LocationDayForm>;
  /** The weekdays whose closing is not after the opening. */
  hoursErrors?: number[];
  onHours?: (weekday: number, day: LocationDayForm) => void;
  rules: GeneralRules;
  bufferError?: string | null;
  onRules?: (patch: Partial<GeneralRules>) => void;
  behavior: BehaviorRule;
  /** On asks first (BehaviorOnDialog); off is saved at once. */
  onBehaviorToggle?: (on: boolean) => void;
  onBehaviorRule?: (patch: Partial<Omit<BehaviorRule, 'enabled'>>) => void;
  /** „Nu am putut salva…” above the sections. */
  error?: string | null;
  dirty?: boolean;
  busy?: boolean;
  onSave?: () => void;
  onDiscard?: () => void;
};

/** The choices of the design, and the saved value when it is another one. */
const NOTICE = [60, 120, 1440];
const CANCEL = [12, 24, 48];
const withSaved = (list: number[], saved: number) =>
  list.includes(saved) ? list : [...list, saved].sort((a, b) => a - b);

export function BookingGeneralView(p: BookingGeneralViewProps) {
  const t = useTranslations('booking.general');
  const loc = useTranslations('booking.locations');
  const x = useTeamTexts();
  const mob = p.mode === 'mobile';
  const noticeLabel = (m: number) =>
    m === 60
      ? t('rules.n1h')
      : m === 120
        ? t('rules.n2h')
        : m === 1440
          ? t('rules.n1d')
          : m === 0
            ? t('rules.nAny')
            : m % 60 === 0
              ? t('rules.nHours', { n: m / 60 })
              : t('rules.nMin', { n: m });
  const cancelLabel = (h: number) =>
    h === 12
      ? t('rules.c12')
      : h === 24
        ? t('rules.c24')
        : h === 48
          ? t('rules.c48')
          : h === 0
            ? t('rules.cAny')
            : t('rules.cHours', { n: h });

  return (
    <div className={`${sv.body} ${s.page}`}>
      {p.error ? (
        <Notice tone="danger" icon="circle-alert">
          {p.error}
        </Notice>
      ) : null}
      <Sheet>
        <SheetSection title={t('hours.title')} description={t('hours.lead')}>
          <div className={s.hours}>
            {WEEKDAYS.map((w) => {
              const d = p.hours[w] ?? { on: false, from: '09:00', to: '18:00' };
              const bad = p.hoursErrors?.includes(w) ?? false;
              return (
                <div key={w} className={s.hrow}>
                  <span className={s.day}>
                    <Toggle isSelected={d.on} onChange={(on) => p.onHours?.(w, { ...d, on })}>
                      {x.dayLabel(w)}
                    </Toggle>
                  </span>
                  {d.on ? (
                    <span className={s.time}>
                      <span className={s.hrange}>
                        <span className={s.picker}>
                          <DatePicker
                            mode="time"
                            size="sm"
                            step={5}
                            value={d.from}
                            aria-label={t('hours.from', { day: x.dayLabel(w) })}
                            onChange={(v) =>
                              typeof v === 'string' && p.onHours?.(w, { ...d, from: v })
                            }
                          />
                        </span>
                        <span className="muted">–</span>
                        <span className={s.picker}>
                          <DatePicker
                            mode="time"
                            size="sm"
                            step={5}
                            value={d.to}
                            invalid={bad}
                            aria-label={t('hours.to', { day: x.dayLabel(w) })}
                            onChange={(v) =>
                              typeof v === 'string' && p.onHours?.(w, { ...d, to: v })
                            }
                          />
                        </span>
                      </span>
                      {bad ? (
                        <span className={`caption ${s.err}`} role="alert">
                          <Icon icon="circle-alert" size={14} />
                          {loc('hoursErr')}
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="body-small muted">{loc('closed')}</span>
                  )}
                </div>
              );
            })}
          </div>
        </SheetSection>

        <SheetSection title={t('rules.title')}>
          <div className={s.g2f}>
            <FormField label={t('rules.notice')} hint={t('rules.noticeHelp')}>
              <Select
                value={String(p.rules.notice)}
                onChange={(v) => p.onRules?.({ notice: Number(v) })}
                options={withSaved(NOTICE, p.rules.notice).map((m) => ({
                  value: String(m),
                  label: noticeLabel(m),
                }))}
              />
            </FormField>
            <FormField label={t('rules.cancel')}>
              <Select
                value={String(p.rules.cancel)}
                onChange={(v) => p.onRules?.({ cancel: Number(v) })}
                options={withSaved(CANCEL, p.rules.cancel).map((h) => ({
                  value: String(h),
                  label: cancelLabel(h),
                }))}
              />
            </FormField>
            <FormField label={t('rules.buffer')} error={p.bufferError ?? undefined}>
              {(f) => (
                <Input
                  {...f}
                  value={p.rules.buffer}
                  onChange={(e) => p.onRules?.({ buffer: e.target.value })}
                  suffix={t('rules.min')}
                  inputMode="numeric"
                  isInvalid={!!p.bufferError}
                />
              )}
            </FormField>
            <FormField label={t('rules.confirm')}>
              <div>
                <SegmentedControl
                  aria-label={t('rules.confirmLabel')}
                  value={p.rules.confirm}
                  onChange={(v) => p.onRules?.({ confirm: v === 'manual' ? 'manual' : 'auto' })}
                  block={p.mode !== 'desktop'}
                  options={[
                    { value: 'auto', label: t('rules.auto') },
                    { value: 'manual', label: t('rules.manual') },
                  ]}
                />
              </div>
            </FormField>
          </div>
        </SheetSection>
      </Sheet>

      <BehaviorNoteSection
        mode={p.mode}
        behavior={p.behavior}
        onBehaviorToggle={p.onBehaviorToggle}
        onBehaviorRule={p.onBehaviorRule}
      />

      {p.dirty ? (
        <div className={`${s.unsaved} ${mob ? s.m : ''}`}>
          <span className="body-strong">{t('unsaved')}</span>
          <span className={s.actions}>
            <Button variant="quiet" onPress={p.onDiscard} isDisabled={p.busy}>
              {t('discard')}
            </Button>
            <Button variant="primary" onPress={p.onSave} isPending={p.busy}>
              {t('save')}
            </Button>
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** „Nota de comportament” (S139): the switch, what the labels mean, the rule when on, who sees it. */
export function BehaviorNoteSection(
  p: Pick<BookingGeneralViewProps, 'mode' | 'behavior' | 'onBehaviorToggle' | 'onBehaviorRule'>,
) {
  const b = useTranslations('booking.behavior');
  const mob = p.mode === 'mobile';
  return (
    <Sheet>
      <SheetSection title={b('title')} description={b('lead')}>
        <div className={s.stack}>
          <Toggle
            isSelected={p.behavior.enabled}
            onChange={(on) => p.onBehaviorToggle?.(on)}
            description={p.behavior.enabled ? b('onHelp') : b('offHelp')}
          >
            {b('toggle')}
          </Toggle>
          <Sheet>
            <SheetSection title={b('labels')}>
              <ul className={s.fnList}>
                <li className={s.fnRow}>
                  <span className={s.fic} aria-hidden>
                    <Icon icon="triangle-alert" size={16} />
                  </span>
                  <span className={s.fbody}>
                    <span>
                      <StatusPill tone="attention" icon="triangle-alert" size="sm">
                        {b('risk.title')}
                      </StatusPill>
                    </span>
                    <span className="body-small">{b('risk.when')}</span>
                    <span className="caption muted">{b('risk.does')}</span>
                  </span>
                </li>
                <li className={s.fnRow}>
                  <span className={s.fic} aria-hidden>
                    <Icon icon="check" size={16} />
                  </span>
                  <span className={s.fbody}>
                    <span className="body-strong">{b('none.title')}</span>
                    <span className="body-small muted">{b('none.body')}</span>
                  </span>
                </li>
              </ul>
            </SheetSection>
          </Sheet>
          {p.behavior.enabled ? (
            <div className={`${s.g2} ${mob ? s.m : ''}`}>
              <FormField label={b('rule.n')} hint={b('rule.nHelp')}>
                <Select
                  value={String(p.behavior.noShows)}
                  onChange={(v) => p.onBehaviorRule?.({ noShows: v === '3' ? 3 : 2 })}
                  options={[
                    { value: '2', label: b('rule.v2') },
                    { value: '3', label: b('rule.v3') },
                  ]}
                />
              </FormField>
              <FormField label={b('rule.period')}>
                <Select
                  value={String(p.behavior.months)}
                  onChange={(v) =>
                    p.onBehaviorRule?.({ months: v === '3' ? 3 : v === '12' ? 12 : 6 })
                  }
                  options={[
                    { value: '3', label: b('rule.m3') },
                    { value: '6', label: b('rule.m6') },
                    { value: '12', label: b('rule.m12') },
                  ]}
                />
              </FormField>
            </div>
          ) : null}
          <dl className={s.kv}>
            <dt className="body-small">{b('who')}</dt>
            <dd className="body-small">{b('whoV')}</dd>
            <dt className="body-small">{b('clear')}</dt>
            <dd className="body-small">{b('clearV')}</dd>
          </dl>
          <Notice tone="neutral" icon="eye-off" title={b('never.title')}>
            {b('never.body')}
          </Notice>
        </div>
      </SheetSection>
    </Sheet>
  );
}

/** „Pornești nota de comportament?” (S139 frame 2). */
export function BehaviorOnDialog(p: {
  mode: ScreenMode;
  framed?: boolean;
  busy?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
}) {
  const b = useTranslations('booking.behavior');
  const ui = useTranslations('ui');
  return (
    <Dialog
      inline={p.framed}
      sheet={p.mode === 'mobile'}
      onClose={p.onCancel}
      closeLabel={ui('close')}
      title={b('dlg.title')}
      description={b('dlg.lead')}
      footer={
        <>
          <Button variant="quiet" onPress={p.onCancel}>
            {b('dlg.cancel')}
          </Button>
          <Button variant="primary" onPress={p.onConfirm} isPending={p.busy}>
            {b('dlg.submit')}
          </Button>
        </>
      }
    >
      <ul className={s.checks}>
        {(['dlg.c1', 'dlg.c2', 'dlg.c3'] as const).map((k) => (
          <li key={k} className="body-small">
            <Icon icon="check" size={16} />
            {b(k)}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
