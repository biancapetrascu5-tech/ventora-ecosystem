'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  BookingResourcesView,
  BookingSettingsHeader,
  ResourceArchiveDialog,
  ResourceDrawer,
  SETTINGS_TABS_APP,
  SettingsToast,
  type ResourceErrors,
  type ResourceForm,
  type ResourceRow,
} from '@ventora/booking/ui';
import { DialogTrigger } from '@ventora/ui';
import {
  saveResource,
  setResourceArchived,
  type ResourceRowData,
  type ResourcesPageData,
} from '@/server/booking-resources-actions';
import { checkResource, emptyResource, hasResourceErrors, unitsOf } from './resources-format';
import { useMode } from './useMode';

/* Screen 10 (Decision 7) — EasyBook · Setări › „Resurse” (BookingResources S124): the state and the
   actions of the page. The list, the Drawer and the Dialog are in modules/booking/src/ui (the same
   components as the gallery). The form is checked here as the server checks it; the server checks
   again (B.3a). Archiving asks first (the Dialog), restoring does not (Toast). */

type DrawerState = {
  id: string | null;
  name: string;
  form: ResourceForm;
  errors: ResourceErrors;
  busy: boolean;
};

type ToastState = { title: string; tone?: 'done' | 'danger' };

export function ResourcesScreen({ initial }: { initial: ResourcesPageData }) {
  const mode = useMode();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('booking.resources');
  const ui = useTranslations('ui');
  const [data, setData] = useState(initial);
  const [view, setView] = useState<'active' | 'archived'>('active');
  const [query, setQuery] = useState('');
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const [archiving, setArchiving] = useState<{ id: string; busy: boolean } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const day = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: data.timeZone,
  });
  const row = (r: ResourceRowData): ResourceRow => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    units: r.units,
    services: r.services.map((x) => x.name),
    archivedAt: r.archivedAt ? day.format(new Date(r.archivedAt)) : undefined,
  });
  const active = data.resources.filter((r) => !r.archivedAt);
  const archived = data.resources.filter((r) => r.archivedAt);
  const others = (id: string | null) => active.filter((r) => r.id !== id).map((r) => r.name);

  const open = (id: string | null) => {
    const r = id ? data.resources.find((x) => x.id === id) : null;
    setDrawer({
      id: r?.id ?? null,
      name: r?.name ?? '',
      form: r
        ? {
            name: r.name,
            kind: r.kind,
            serviceIds: r.services.map((x) => x.id),
            units: String(r.units),
          }
        : emptyResource(),
      errors: {},
      busy: false,
    });
  };

  const save = async () => {
    if (!drawer) return;
    const errors = checkResource(drawer.form, others(drawer.id));
    if (hasResourceErrors(errors)) return setDrawer({ ...drawer, errors });
    setDrawer({ ...drawer, busy: true, errors: {} });
    const res = await saveResource({
      id: drawer.id ?? undefined,
      name: drawer.form.name.trim(),
      kind: drawer.form.kind,
      units: unitsOf(drawer.form.units)!,
      serviceIds: drawer.form.serviceIds,
    });
    if (!res.ok) {
      const e: ResourceErrors =
        res.error === 'name_taken'
          ? { name: 'taken' }
          : res.error === 'name'
            ? { name: 'required' }
            : res.error === 'units'
              ? { units: 'min' }
              : { save: res.error };
      return setDrawer({ ...drawer, busy: false, errors: e });
    }
    setData(res.data);
    setDrawer(null);
    setToast({ title: t('saved', { name: res.name }) });
  };

  const archive = async () => {
    if (!archiving) return;
    setArchiving({ ...archiving, busy: true });
    const res = await setResourceArchived(archiving.id, true);
    setArchiving(null);
    if (!res.ok) return setToast({ title: t(`err.${errOf(res.error)}`), tone: 'danger' });
    setData(res.data);
    setDrawer(null);
    setToast({ title: t('archive.done', { name: res.name }) });
  };

  const restore = async (id: string) => {
    const name = data.resources.find((r) => r.id === id)?.name ?? '';
    const res = await setResourceArchived(id, false);
    if (!res.ok)
      return setToast({
        title:
          res.error === 'name_taken' ? t('restore.taken', { name }) : t(`err.${errOf(res.error)}`),
        tone: 'danger',
      });
    setData(res.data);
    setToast({ title: t('restore.done', { name: res.name }) });
  };

  const target = archiving ? data.resources.find((r) => r.id === archiving.id) : null;

  return (
    <>
      <BookingSettingsHeader
        mode={mode}
        tab="resources"
        tabs={SETTINGS_TABS_APP}
        description={t('lead')}
        onTabChange={(tab) => {
          if (tab !== 'resources') router.push(`/booking/settings/${tab}`);
        }}
      />
      <BookingResourcesView
        mode={mode}
        view={view}
        onViewChange={setView}
        query={query}
        onQueryChange={setQuery}
        active={active.map(row)}
        archived={archived.map(row)}
        onAdd={() => open(null)}
        onEdit={open}
        onArchive={(id) => setArchiving({ id, busy: false })}
        onRestore={(id) => void restore(id)}
      />
      {drawer && (
        <ResourceDrawer
          mode={mode}
          isOpen
          isNew={!drawer.id}
          subtitle={drawer.name}
          form={drawer.form}
          groups={data.groups}
          errors={drawer.errors}
          onChange={(form) => {
            // an error goes away when its field is right again
            const e = checkResource(form, others(drawer.id));
            setDrawer({
              ...drawer,
              form,
              errors: {
                name: drawer.errors.name && e.name,
                units: drawer.errors.units && e.units,
              },
            });
          }}
          busy={drawer.busy}
          onSave={() => void save()}
          onCancel={() => setDrawer(null)}
          onArchive={() => drawer.id && setArchiving({ id: drawer.id, busy: false })}
        />
      )}
      <DialogTrigger isOpen={!!target} onOpenChange={(o) => !o && setArchiving(null)}>
        {target ? (
          <ResourceArchiveDialog
            mode={mode}
            name={target.name}
            services={target.services.map((x) => x.name)}
            busy={archiving?.busy}
            onConfirm={() => void archive()}
            onCancel={() => setArchiving(null)}
          />
        ) : (
          <span />
        )}
      </DialogTrigger>
      {toast && (
        <SettingsToast
          mode={mode}
          tone={toast.tone ?? 'done'}
          title={toast.title}
          onDismiss={() => setToast(null)}
          dismissLabel={ui('close')}
        />
      )}
    </>
  );
}

/** The key under `booking.resources.err` of an error of the archive / restore actions. */
function errOf(error: string): 'archived' | 'forbidden' | 'failed' {
  return error === 'forbidden' ? 'forbidden' : error === 'archived' ? 'archived' : 'failed';
}
