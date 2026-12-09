'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  BookingLocationsView,
  BookingSettingsHeader,
  LocationDrawer,
  SETTINGS_TABS_S150,
  SettingsToast,
  WEEKDAYS,
  minToTime,
  timeToMin,
  useTeamTexts,
  weekText,
  type BusinessDayData,
  type LocationDayForm,
  type LocationErrors,
  type LocationForm,
} from '@ventora/booking/ui';
import {
  saveLocation,
  type LocationRowData,
  type LocationsPageData,
} from '@/server/booking-locations-actions';
import { checkLocation, hasErrors } from './locations-format';
import { useMode } from './useMode';

/* Screen 7, lot C — EasyBook · Setări › „Locații” (BookingLocations S150): the state and the
   actions of the page. The list and the Drawer are in modules/booking/src/ui (the same components
   as the gallery). The form is checked here as the server checks it (a name, an address, the
   phone with its country prefix, a closing after the opening on every open day); the server
   checks again (core/organizations, the booking contract B.10b). */

type DrawerState = {
  id: string | null;
  name: string;
  form: LocationForm;
  errors: LocationErrors;
  busy: boolean;
};

const toDays = (week: readonly BusinessDayData[]): Record<number, LocationDayForm> =>
  Object.fromEntries(
    WEEKDAYS.map((w) => {
      const d = week.find((x) => x.weekday === w);
      const open = !!d?.isOpen && d.opensAtMin !== null && d.closesAtMin !== null;
      return [
        w,
        {
          on: open,
          from: open ? minToTime(d!.opensAtMin!) : '09:00',
          to: open ? minToTime(d!.closesAtMin!) : '18:00',
        },
      ];
    }),
  );

const fromDays = (days: Record<number, LocationDayForm>): BusinessDayData[] =>
  WEEKDAYS.map((w) => {
    const d = days[w]!;
    return d.on
      ? { weekday: w, isOpen: true, opensAtMin: timeToMin(d.from), closesAtMin: timeToMin(d.to) }
      : { weekday: w, isOpen: false, opensAtMin: null, closesAtMin: null };
  });

export function LocationsScreen({ initial }: { initial: LocationsPageData }) {
  const mode = useMode();
  const router = useRouter();
  const t = useTranslations('booking.locations');
  const settings = useTranslations('booking.settings');
  const ui = useTranslations('ui');
  const x = useTeamTexts();
  const [data, setData] = useState(initial);
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const [toast, setToast] = useState(false);

  const hoursText = (l: LocationRowData) =>
    weekText(
      (l.ownHours ? l.days : data.business).map((d) => ({
        weekday: d.weekday,
        intervals:
          d.isOpen && d.opensAtMin !== null && d.closesAtMin !== null
            ? [{ startMin: d.opensAtMin, endMin: d.closesAtMin }]
            : [],
      })),
      x.dayShort,
    );

  const open = (id: string | null) => {
    const l = id ? data.locations.find((r) => r.id === id) : null;
    setDrawer({
      id: l?.id ?? null,
      name: l?.name ?? '',
      form: {
        name: l?.name ?? '',
        address: l?.address ?? '',
        phone: l?.phone ?? '',
        ownHours: l?.ownHours ?? false,
        days: toDays(l?.days ?? data.business),
      },
      errors: {},
      busy: false,
    });
  };

  const save = async () => {
    if (!drawer) return;
    const errors = checkLocation(drawer.form);
    if (hasErrors(errors)) return setDrawer({ ...drawer, errors });
    setDrawer({ ...drawer, busy: true, errors: {} });
    const res = await saveLocation({
      id: drawer.id ?? undefined,
      name: drawer.form.name.trim(),
      address: drawer.form.address,
      phone: drawer.form.phone,
      ownHours: drawer.form.ownHours,
      days: fromDays(drawer.form.days),
    });
    if (!res.ok) {
      const e: LocationErrors =
        res.error === 'phone'
          ? { phone: true }
          : res.error === 'name'
            ? { name: true }
            : res.error === 'hours'
              ? { hours: [...WEEKDAYS] }
              : { save: res.error };
      return setDrawer({ ...drawer, busy: false, errors: e });
    }
    setData(res.data);
    setDrawer(null);
    setToast(true);
  };

  return (
    <>
      <BookingSettingsHeader
        mode={mode}
        tab="locations"
        tabs={SETTINGS_TABS_S150}
        title={settings('tabs.locations')}
        description={null}
        onTabChange={(tab) => {
          if (tab !== 'locations') router.push(`/booking/settings/${tab}`);
        }}
      />
      <BookingLocationsView
        mode={mode}
        rows={data.locations.map((l) => ({
          id: l.id,
          name: l.name,
          address: l.address,
          hours: hoursText(l),
          ownHours: l.ownHours,
          team: l.team,
        }))}
        onAdd={() => open(null)}
        onEdit={open}
      />
      {drawer && (
        <LocationDrawer
          mode={mode}
          isOpen
          isNew={!drawer.id}
          subtitle={drawer.id ? `${data.businessName} · ${drawer.name}` : data.businessName}
          form={drawer.form}
          business={toDays(data.business)}
          errors={drawer.errors}
          onChange={(form) => {
            // an error goes away when its field changes
            const e = checkLocation(form);
            const kept: LocationErrors = {
              name: drawer.errors.name && e.name,
              address: drawer.errors.address && e.address,
              phone: drawer.errors.phone && e.phone,
              hours: e.hours,
            };
            setDrawer({ ...drawer, form, errors: kept });
          }}
          busy={drawer.busy}
          onSave={() => void save()}
          onCancel={() => setDrawer(null)}
        />
      )}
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
