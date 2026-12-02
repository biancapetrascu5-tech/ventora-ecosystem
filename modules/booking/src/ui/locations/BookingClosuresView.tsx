'use client';

import { useLocale, useTranslations } from 'next-intl';
import {
  Button,
  DataTable,
  DatePicker,
  Dialog,
  EmptyState,
  FormField,
  Input,
  Notice,
  Select,
  Sheet,
  SheetSection,
  Tabs,
  type DataTableAction,
  type DataTableColumn,
} from '@ventora/ui';
import type { ScreenMode } from '../services/BookingServicesView';
import { useTableLabels } from '../services/texts';
import { dateOf, localDate, pickerDate, pluralOf } from '../team/team-format';
import sv from '../services/services.module.css';
import s from './locations.module.css';

/* BookingClosures (S150; screen 7, lot C) — EasyBook · Setări › General › „Zile libere”: the list
   („Următoarele” / „Trecute”) with the period and its days, where („Toată afacerea” or a location)
   and the reason; the form „Zile libere noi” / „Editează zilele libere” (De la, Până la (inclusiv),
   Unde — only with several locations —, the reason ≤ 60 with its counter, the Notice „Ai 3
   programări în aceste zile”); the removal with confirmation. Plain Dialogs: in the application
   the page puts them in a DialogTrigger; in the gallery `framed` draws them inline. */

export const CLOSURE_REASON_MAX = 60;

export type ClosureRow = {
  id: string;
  /** null = „Toată afacerea” */
  locationId: string | null;
  startsOn: string;
  endsOn: string;
  reason: string | null;
};

export type ClosureForm = {
  startsOn: string;
  endsOn: string;
  /** null = „Toată afacerea” */
  locationId: string | null;
  reason: string;
};

export type ClosureFormError = 'order' | 'overlap' | 'failed' | null;

/** „1 dec. 2026” or „24 dec. – 26 dec. 2026”, in the page's language. */
export function useClosureTexts() {
  const t = useTranslations('booking.closures');
  const locale = useLocale();
  const fmt = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...o, timeZone: 'UTC' });
  const day = (d: string, year: boolean) =>
    fmt(
      year
        ? { day: 'numeric', month: 'short', year: 'numeric' }
        : { day: 'numeric', month: 'short' },
    ).format(dateOf(d));
  const range = (a: string, b: string) =>
    a === b ? day(a, true) : `${day(a, false)} – ${day(b, true)}`;
  const days = (a: string, b: string) => {
    const n = Math.round((dateOf(b).getTime() - dateOf(a).getTime()) / 86_400_000) + 1;
    const form = pluralOf(n);
    return t(form === 'one' ? 'daysOne' : form === 'few' ? 'daysFew' : 'daysMany', { n });
  };
  return { t, range, days };
}

export type BookingClosuresViewProps = {
  mode: ScreenMode;
  tab: 'upcoming' | 'past';
  onTabChange?: (tab: 'upcoming' | 'past') => void;
  rows: ClosureRow[];
  counts: { upcoming: number; past: number };
  /** id → „Salon Aurora · Turnișor” */
  places: Record<string, string>;
  onAdd?: () => void;
  onEdit?: (id: string) => void;
  onRemove?: (id: string) => void;
};

export function BookingClosuresView(p: BookingClosuresViewProps) {
  const { t, range, days } = useClosureTexts();
  const labels = useTableLabels();
  const mob = p.mode === 'mobile';
  const empty = p.counts.upcoming === 0 && p.counts.past === 0;
  const where = (r: ClosureRow) => (r.locationId ? (p.places[r.locationId] ?? '') : t('whereAll'));
  const columns: DataTableColumn<ClosureRow>[] = [
    {
      key: 'when',
      header: t('col.when'),
      primary: true,
      render: (r) => (
        <span className={s.col}>
          <span className="body-strong">{range(r.startsOn, r.endsOn)}</span>
          <span className="caption muted">{days(r.startsOn, r.endsOn)}</span>
        </span>
      ),
    },
    {
      key: 'where',
      header: t('col.where'),
      secondary: true,
      render: (r) => where(r) + (mob && r.reason ? ` · ${r.reason}` : ''),
    },
    {
      key: 'reason',
      header: t('col.reason'),
      optional: true,
      render: (r) => r.reason ?? <span className="muted">—</span>,
    },
  ];
  const actions = (r: ClosureRow): DataTableAction[] => [
    { label: t('editTitle'), icon: 'pencil', onClick: () => p.onEdit?.(r.id) },
    { separator: true },
    { label: t('remove'), icon: 'trash-2', destructive: true, onClick: () => p.onRemove?.(r.id) },
  ];
  const add = (
    <Button size="sm" variant="primary" icon="plus" onPress={p.onAdd}>
      {t('add')}
    </Button>
  );
  return (
    <div className={`${sv.body} ${mob ? sv.m : ''}`}>
      <Sheet>
        <SheetSection title={t('title')} description={t('lead')} actions={empty ? undefined : add}>
          <DataTable
            caption={t('title')}
            columns={columns}
            rows={p.rows}
            rowActions={actions}
            onRowClick={(r) => p.onEdit?.(r.id)}
            labels={labels}
            toolbar={
              empty ? undefined : (
                <Tabs
                  size="sm"
                  label={t('title')}
                  selectedKey={p.tab}
                  onSelectionChange={(k) => p.onTabChange?.(k as 'upcoming' | 'past')}
                  items={[
                    { id: 'upcoming', label: t('upcoming'), count: p.counts.upcoming },
                    { id: 'past', label: t('past'), count: p.counts.past },
                  ]}
                />
              )
            }
            empty={
              <EmptyState
                size="sm"
                icon="calendar-off"
                title={t('emptyTitle')}
                description={t('emptyBody')}
                actions={empty ? add : undefined}
              />
            }
          />
        </SheetSection>
      </Sheet>
    </div>
  );
}

type Common = { mode: ScreenMode; framed?: boolean; onCancel?: () => void };
const common = (p: Common) => ({
  inline: p.framed,
  sheet: p.mode === 'mobile',
  onClose: p.onCancel,
});

export type ClosureDialogProps = Common & {
  isEdit?: boolean;
  form: ClosureForm;
  onChange?: (form: ClosureForm) => void;
  /** The business's today („YYYY-MM-DD”): the DatePickers' ring and minimum. */
  today: string;
  /** The locations; with one or none the field „Unde” is not shown. */
  locations: Array<{ id: string; label: string }>;
  error?: ClosureFormError;
  /** „Se suprapune cu „Crăciun” (24 dec. – 26 dec. 2026)”. */
  overlapWith?: { reason: string | null; startsOn: string; endsOn: string } | null;
  /** „Ai 3 programări în aceste zile”. */
  appointments?: number;
  onAppointments?: () => void;
  busy?: boolean;
  onSubmit?: () => void;
};

export function ClosureDialog(p: ClosureDialogProps) {
  const { t, range } = useClosureTexts();
  const ui = useTranslations('ui');
  const cx = useTranslations('booking.new');
  const mob = p.mode === 'mobile';
  const set = (patch: Partial<ClosureForm>) => p.onChange?.({ ...p.form, ...patch });
  const today = pickerDate(p.today) ?? undefined;
  const blocked = p.error === 'order' || p.error === 'overlap';
  const toError =
    p.error === 'order'
      ? t('errOrder')
      : p.error === 'overlap' && p.overlapWith
        ? t('errOverlap', {
            reason: p.overlapWith.reason ?? t('whereAll'),
            range: range(p.overlapWith.startsOn, p.overlapWith.endsOn),
          })
        : undefined;
  return (
    <Dialog
      {...common(p)}
      closeLabel={ui('close')}
      title={p.isEdit ? t('editTitle') : t('newTitle')}
      footer={
        <>
          <Button variant="quiet" onPress={p.onCancel}>
            {cx('cancel')}
          </Button>
          <Button
            variant="primary"
            icon="check"
            onPress={p.onSubmit}
            isPending={p.busy}
            isDisabled={blocked}
          >
            {t('save')}
          </Button>
        </>
      }
    >
      <div className={sv.stack}>
        {p.error === 'failed' ? (
          <Notice tone="danger" icon="circle-alert" title={t('errorTitle')}>
            {t('errorBody')}
          </Notice>
        ) : null}
        <div className={`${sv.g2f} ${mob ? sv.m : ''}`}>
          <FormField label={t('from')} required>
            <DatePicker
              mode="date"
              value={pickerDate(p.form.startsOn)}
              today={today}
              min={today}
              onChange={(d) => d instanceof Date && set({ startsOn: localDate(d) })}
            />
          </FormField>
          <FormField
            label={t('to')}
            required
            hint={toError ? undefined : t('toHelp')}
            error={toError}
          >
            <DatePicker
              mode="date"
              value={pickerDate(p.form.endsOn)}
              today={today}
              invalid={!!toError}
              onChange={(d) => d instanceof Date && set({ endsOn: localDate(d) })}
            />
          </FormField>
        </div>
        {p.locations.length > 1 ? (
          <FormField label={t('where')} required>
            <Select
              aria-label={t('where')}
              value={p.form.locationId ?? 'all'}
              onChange={(v) => set({ locationId: v === 'all' ? null : String(v) })}
              options={[
                { value: 'all', label: t('whereAll') },
                ...p.locations.map((l) => ({ value: l.id, label: l.label })),
              ]}
            />
          </FormField>
        ) : null}
        <FormField
          label={t('reason')}
          isOptional
          optionalLabel={ui('optional')}
          hint={t('reasonHelp')}
          counter={`${p.form.reason.length} / ${CLOSURE_REASON_MAX}`}
        >
          <Input
            maxLength={CLOSURE_REASON_MAX}
            placeholder={t('reasonPh')}
            value={p.form.reason}
            onChange={(ev) => set({ reason: ev.target.value })}
          />
        </FormField>
        {p.appointments ? (
          <Notice
            tone="attention"
            icon="triangle-alert"
            title={t('conflictTitle', { n: p.appointments })}
            actions={
              <Button size="sm" iconEnd="arrow-right" onPress={p.onAppointments}>
                {t('conflictOpen')}
              </Button>
            }
          >
            {t('conflictBody')}
          </Notice>
        ) : null}
      </div>
    </Dialog>
  );
}

export function RemoveClosureDialog(
  p: Common & {
    row: ClosureRow;
    busy?: boolean;
    onConfirm?: () => void;
  },
) {
  const { t, range } = useClosureTexts();
  const ui = useTranslations('ui');
  const cx = useTranslations('booking.new');
  return (
    <Dialog
      {...common(p)}
      tone="danger"
      closeLabel={ui('close')}
      title={t('removeTitle', { reason: p.row.reason ?? range(p.row.startsOn, p.row.endsOn) })}
      description={t('removeBody', { range: range(p.row.startsOn, p.row.endsOn) })}
      footer={
        <>
          <Button variant="quiet" onPress={p.onCancel}>
            {cx('cancel')}
          </Button>
          <Button variant="danger" icon="trash-2" onPress={p.onConfirm} isPending={p.busy}>
            {t('remove')}
          </Button>
        </>
      }
    />
  );
}
