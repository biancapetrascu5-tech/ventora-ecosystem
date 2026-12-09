'use client';

import { useTranslations } from 'next-intl';
import {
  Button,
  DataTable,
  DatePicker,
  Drawer,
  FormField,
  Icon,
  Input,
  Notice,
  Sheet,
  SheetSection,
  Toggle,
  type DataTableAction,
  type DataTableColumn,
} from '@ventora/ui';
import type { ScreenMode } from '../services/BookingServicesView';
import { useTableLabels } from '../services/texts';
import { pluralOf, WEEKDAYS } from '../team/team-format';
import { useTeamTexts } from '../team/team-texts';
import sv from '../services/services.module.css';
import s from './locations.module.css';

/* BookingLocations (S150; screen 7, lot C) — EasyBook · Setări › „Locații”: the list (name and
   address, the hours with „Programul afacerii” / „Program propriu”, the team) and the editor in a
   Drawer (full screen on a phone): name, phone (optional, with the country prefix), address and
   the location's hours — „La fel ca programul afacerii” on shows the business's week read only,
   off gives the location its own week, day by day (closing before opening → an error under the
   day). Controlled: the page keeps the form and its errors; `framed` draws it in a gallery frame.
   „Cine lucrează aici” and the days per location (frame 5) are the separate lot (NEFĂCUT). */

export type LocationsRow = {
  id: string;
  name: string;
  address: string | null;
  /** „Lun–Vin 09:00–19:00 · Sâm 09:00–14:00” */
  hours: string;
  ownHours: boolean;
  team: number;
};

/** One day of the location's own week: closed, or one interval („HH:MM”). */
export type LocationDayForm = { on: boolean; from: string; to: string };
export type LocationForm = {
  name: string;
  address: string;
  phone: string;
  ownHours: boolean;
  /** weekday (1 = Monday … 7 = Sunday) → its day. */
  days: Record<number, LocationDayForm>;
};
export type LocationErrors = {
  name?: boolean;
  address?: boolean;
  phone?: boolean;
  /** The weekdays whose closing is not after the opening. */
  hours?: number[];
  /** „Nu am putut salva…”: nothing was changed. */
  save?: 'failed' | 'limit' | 'forbidden';
};

export type BookingLocationsViewProps = {
  mode: ScreenMode;
  rows: LocationsRow[];
  onAdd?: () => void;
  onEdit?: (id: string) => void;
};

export function BookingLocationsView(p: BookingLocationsViewProps) {
  const t = useTranslations('booking.locations');
  const labels = useTableLabels();
  const mob = p.mode === 'mobile';
  const columns: DataTableColumn<LocationsRow>[] = [
    {
      key: 'name',
      header: t('col.name'),
      primary: true,
      render: (r) => (
        <span className={s.col}>
          <span className="body-strong">{r.name}</span>
          {r.address ? <span className="body-small muted">{r.address}</span> : null}
        </span>
      ),
    },
    {
      key: 'hours',
      header: t('col.hours'),
      secondary: true,
      render: (r) => (
        <span className={s.col}>
          <span>{r.hours}</span>
          <span className="caption muted">{r.ownHours ? t('ownHours') : t('bizHours')}</span>
        </span>
      ),
    },
    {
      key: 'team',
      header: t('col.team'),
      optional: true,
      width: '120px',
      render: (r) => t(`team.${pluralOf(r.team)}`, { n: r.team }),
    },
  ];
  const actions = (r: LocationsRow): DataTableAction[] => [
    { label: t('editTitle'), icon: 'pencil', onClick: () => p.onEdit?.(r.id) },
  ];
  return (
    <div className={`${sv.body} ${mob ? sv.m : ''}`}>
      <Sheet>
        <SheetSection
          title={t('title')}
          description={t('lead')}
          actions={
            <Button size="sm" variant="primary" icon="plus" onPress={p.onAdd}>
              {t('add')}
            </Button>
          }
        >
          <DataTable
            caption={t('title')}
            columns={columns}
            rows={p.rows}
            rowActions={actions}
            onRowClick={(r) => p.onEdit?.(r.id)}
            labels={labels}
          />
        </SheetSection>
      </Sheet>
    </div>
  );
}

function HoursRows({
  week,
  readOnly,
  errors,
  onChange,
}: {
  week: Record<number, LocationDayForm>;
  readOnly: boolean;
  errors: number[];
  onChange?: (weekday: number, day: LocationDayForm) => void;
}) {
  const t = useTranslations('booking.locations');
  const x = useTeamTexts();
  return (
    <ul className={`${s.rows} ${readOnly ? s.ro : ''}`}>
      {WEEKDAYS.map((w) => {
        const d = week[w] ?? { on: false, from: '09:00', to: '18:00' };
        const bad = errors.includes(w);
        return (
          <li key={w}>
            {readOnly ? (
              <span className={`body-small ${s.day}`}>{x.dayLabel(w)}</span>
            ) : (
              <div className={s.day}>
                <Toggle isSelected={d.on} onChange={(on) => onChange?.(w, { ...d, on })}>
                  {x.dayLabel(w)}
                </Toggle>
              </div>
            )}
            {!d.on ? (
              <span className="body-small muted">{t('closed')}</span>
            ) : readOnly ? (
              <span className="body-small v-num">{`${d.from} – ${d.to}`}</span>
            ) : (
              <div className={s.time}>
                <span className={s.pair}>
                  <span className={s.picker}>
                    <DatePicker
                      mode="time"
                      size="sm"
                      step={5}
                      value={d.from}
                      onChange={(v) => typeof v === 'string' && onChange?.(w, { ...d, from: v })}
                    />
                  </span>
                  –
                  <span className={s.picker}>
                    <DatePicker
                      mode="time"
                      size="sm"
                      step={5}
                      value={d.to}
                      invalid={bad}
                      onChange={(v) => typeof v === 'string' && onChange?.(w, { ...d, to: v })}
                    />
                  </span>
                </span>
                {bad ? (
                  <p className={`caption ${s.err}`} role="alert">
                    <Icon icon="circle-alert" size={14} />
                    {t('hoursErr')}
                  </p>
                ) : null}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export type LocationDrawerProps = {
  mode: ScreenMode;
  /** The location's name in the subtitle („Salon Aurora · Turnișor”); absent for a new one. */
  subtitle?: string;
  isNew?: boolean;
  form: LocationForm;
  /** The business's week, shown read only while „La fel ca programul afacerii” is on. */
  business: Record<number, LocationDayForm>;
  errors?: LocationErrors;
  onChange?: (form: LocationForm) => void;
  busy?: boolean;
  onSave?: () => void;
  onCancel?: () => void;
  framed?: boolean;
  isOpen?: boolean;
};

export function LocationDrawer(p: LocationDrawerProps) {
  const t = useTranslations('booking.locations');
  const ui = useTranslations('ui');
  const cx = useTranslations('booking.new');
  const mob = p.mode === 'mobile';
  const e = p.errors ?? {};
  const hoursBad = (e.hours?.length ?? 0) > 0;
  const set = (patch: Partial<LocationForm>) => p.onChange?.({ ...p.form, ...patch });
  const footer = (
    <div className={`${sv.foot} ${mob ? sv.m : ''}`}>
      <span className={sv.grow} />
      <Button variant="quiet" onPress={p.onCancel}>
        {cx('cancel')}
      </Button>
      <Button
        variant="primary"
        icon="check"
        onPress={p.onSave}
        isPending={p.busy}
        isDisabled={hoursBad || !!e.phone}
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
      width={600}
      title={p.isNew ? t('add') : t('editTitle')}
      subtitle={p.subtitle}
      closeLabel={ui('close')}
      backLabel={ui('back')}
      footer={footer}
    >
      <div className={sv.stack}>
        {e.save ? (
          <Notice tone="danger" icon="circle-alert" title={t(`saveErr.${e.save}`)} />
        ) : null}
        <div className={sv.g2f}>
          <FormField
            label={t('name')}
            required
            hint={t('nameHelp')}
            error={e.name ? t('nameErr') : undefined}
          >
            <Input
              value={p.form.name}
              isInvalid={e.name}
              onChange={(ev) => set({ name: ev.target.value })}
            />
          </FormField>
          <FormField
            label={t('phone')}
            isOptional
            optionalLabel={ui('optional')}
            hint={e.phone ? undefined : t('phoneHelp')}
            error={e.phone ? t('phoneErr') : undefined}
          >
            <Input
              type="tel"
              inputMode="tel"
              placeholder={t('phonePh')}
              value={p.form.phone}
              isInvalid={e.phone}
              onChange={(ev) => set({ phone: ev.target.value })}
            />
          </FormField>
        </div>
        <FormField label={t('address')} required error={e.address ? t('addressErr') : undefined}>
          <Input
            value={p.form.address}
            isInvalid={e.address}
            onChange={(ev) => set({ address: ev.target.value })}
          />
        </FormField>
        <p className="subheading">{t('hours')}</p>
        <Toggle
          isSelected={!p.form.ownHours}
          description={t('sameHoursHelp')}
          onChange={(same) => set({ ownHours: !same })}
        >
          {t('sameHours')}
        </Toggle>
        <HoursRows
          week={p.form.ownHours ? p.form.days : p.business}
          readOnly={!p.form.ownHours}
          errors={e.hours ?? []}
          onChange={(w, day) => set({ days: { ...p.form.days, [w]: day } })}
        />
      </div>
    </Drawer>
  );
}
