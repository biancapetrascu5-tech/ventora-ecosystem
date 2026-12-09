'use client';

import { useTranslations } from 'next-intl';
import {
  Button,
  Combobox,
  DataTable,
  Dialog,
  Drawer,
  EmptyState,
  FormField,
  Icon,
  Input,
  Notice,
  SegmentedControl,
  Select,
  Sheet,
  SheetSection,
  type DataTableAction,
  type DataTableColumn,
  type IconName,
} from '@ventora/ui';
import type { ScreenMode } from '../services/BookingServicesView';
import { useTableLabels } from '../services/texts';
import { pluralOf } from '../team/team-format';
import sv from '../services/services.module.css';
import s from './resources.module.css';

/* BookingResources (S124; Decision 7, screen 10) — EasyBook · Setări › „Resurse”: rooms, spaces
   and equipment the services need (server B.3a). The list with the search, „Active · n” /
   „Arhivate · n” and „Resursă nouă”; the form in a Drawer (full screen on a phone): name, type,
   „Servicii care o cer” (a multiple Combobox grouped by category), „Câte programări simultan”;
   the archive Dialog; „Arhivate” with „Restaurează”; the empty states. Controlled: the page keeps
   the form and its errors; `framed` draws it in a gallery frame. */

export type ResourceKindUi = 'room' | 'space' | 'equipment';

export const RESOURCE_KINDS: readonly ResourceKindUi[] = ['room', 'space', 'equipment'];
export const RESOURCE_ICON: Record<ResourceKindUi, IconName> = {
  room: 'building-2',
  space: 'layout-grid',
  equipment: 'wrench',
};
/** „Câte programări simultan”: 1–50 (B.3a). */
export const RESOURCE_UNITS_MAX = 50;
/** The name: at most 80 characters (B.3a). */
export const RESOURCE_NAME_MAX = 80;

export type ResourceRow = {
  id: string;
  name: string;
  kind: ResourceKindUi;
  units: number;
  /** The names of the services that need it, in the catalog's order. */
  services: string[];
  /** „2 oct.” for an archived one. */
  archivedAt?: string;
};

export type ResourceServiceOptionGroup = {
  /** null = „Fără categorie”. */
  label: string | null;
  options: Array<{ id: string; name: string }>;
};

export type ResourceForm = {
  name: string;
  kind: ResourceKindUi;
  serviceIds: string[];
  /** The text of the field („0”, „3”). */
  units: string;
};

export type ResourceErrors = {
  name?: 'required' | 'taken';
  units?: 'min' | 'max';
  save?: 'failed' | 'archived' | 'forbidden';
};

export type BookingResourcesViewProps = {
  mode: ScreenMode;
  view: 'active' | 'archived';
  onViewChange?: (view: 'active' | 'archived') => void;
  query?: string;
  onQueryChange?: (q: string) => void;
  active: ResourceRow[];
  archived: ResourceRow[];
  onAdd?: () => void;
  onEdit?: (id: string) => void;
  onArchive?: (id: string) => void;
  onRestore?: (id: string) => void;
};

/** „Tuns damă, Tuns bărbați și încă 3”. */
export function useServicesText() {
  const t = useTranslations('booking.resources');
  return (list: string[]) =>
    list.length <= 2
      ? list.join(', ')
      : t('services.more', { list: list.slice(0, 2).join(', '), n: list.length - 2 });
}

function KindCell({ kind }: { kind: ResourceKindUi }) {
  const t = useTranslations('booking.resources');
  return (
    <span className={s.kind}>
      <Icon icon={RESOURCE_ICON[kind]} size={16} />
      {t(`type.${kind}`)}
    </span>
  );
}

export function BookingResourcesView(p: BookingResourcesViewProps) {
  const t = useTranslations('booking.resources');
  const labels = useTableLabels();
  const svcText = useServicesText();
  const mob = p.mode === 'mobile';
  const body = `${sv.body} ${mob ? sv.m : ''}`;

  if (p.active.length === 0 && p.archived.length === 0) {
    return (
      <div className={body}>
        <Sheet>
          <SheetSection>
            <EmptyState
              icon="building-2"
              title={t('empty.title')}
              description={t('empty.body')}
              actions={
                <Button variant="primary" icon="plus" onPress={p.onAdd}>
                  {t('empty.action')}
                </Button>
              }
            />
          </SheetSection>
        </Sheet>
      </div>
    );
  }

  const q = (p.query ?? '').trim().toLocaleLowerCase();
  const match = (r: ResourceRow) => !q || r.name.toLocaleLowerCase().includes(q);
  const name: DataTableColumn<ResourceRow> = { key: 'name', header: t('col.name'), primary: true };
  const kind: DataTableColumn<ResourceRow> = {
    key: 'kind',
    header: t('col.type'),
    secondary: true,
    width: '160px',
    render: (r) => <KindCell kind={r.kind} />,
  };
  const columns: DataTableColumn<ResourceRow>[] = [
    name,
    kind,
    {
      key: 'services',
      header: t('col.services'),
      secondary: true,
      render: (r) =>
        r.services.length ? (
          svcText(r.services)
        ) : (
          <span className="muted">{t('services.none')}</span>
        ),
    },
    {
      key: 'units',
      header: t('col.capacity'),
      optional: true,
      width: '150px',
      render: (r) => t(`capacity.${pluralOf(r.units)}`, { n: r.units }),
    },
  ];
  const actions = (r: ResourceRow): DataTableAction[] => [
    { label: t('action.edit'), icon: 'pencil', onClick: () => p.onEdit?.(r.id) },
    { separator: true },
    { label: t('action.archive'), onClick: () => p.onArchive?.(r.id) },
  ];

  const search = (
    <div className={sv.search}>
      <Input
        icon="search"
        size="sm"
        placeholder={t('search')}
        aria-label={t('search')}
        value={p.query ?? ''}
        onChange={(e) => p.onQueryChange?.(e.target.value)}
      />
    </div>
  );
  const seg = (
    <SegmentedControl
      size="sm"
      aria-label={t('filter.label')}
      value={p.view === 'archived' ? 'arch' : 'act'}
      onChange={(v) => p.onViewChange?.(v === 'arch' ? 'archived' : 'active')}
      options={[
        { value: 'act', label: t('filter.active', { n: p.active.length }) },
        { value: 'arch', label: t('filter.archived', { n: p.archived.length }) },
      ]}
    />
  );
  const add = (
    <Button size="sm" variant="primary" icon="plus" onPress={p.onAdd}>
      {t('add')}
    </Button>
  );
  const tools = mob ? (
    <div className={`${sv.tools} ${sv.m}`}>
      <div className={sv.line}>{search}</div>
      <div className={sv.line}>
        {seg}
        <span className={sv.grow} />
        {add}
      </div>
    </div>
  ) : (
    <div className={sv.tools}>
      {search}
      {seg}
      <span className={sv.grow} />
      {add}
    </div>
  );

  let content: React.ReactNode;
  if (p.view === 'active') {
    content = (
      <Sheet>
        <SheetSection>
          <DataTable
            caption={t('title')}
            columns={columns}
            rows={p.active.filter(match)}
            rowActions={actions}
            onRowClick={(r) => p.onEdit?.(r.id)}
            labels={labels}
          />
        </SheetSection>
      </Sheet>
    );
  } else if (p.archived.length === 0) {
    content = (
      <Sheet>
        <SheetSection>
          <EmptyState
            size="sm"
            icon="folder"
            title={t('emptyArchived.title')}
            description={t('emptyArchived.body')}
          />
        </SheetSection>
      </Sheet>
    );
  } else {
    content = (
      <Sheet>
        <SheetSection title={t('archived.title')} description={t('archived.lead')}>
          <DataTable
            caption={t('archived.title')}
            columns={[
              name,
              kind,
              {
                key: 'archivedAt',
                header: t('col.archivedAt'),
                trailing: true,
                render: (r) => <span className="body-small muted">{r.archivedAt}</span>,
              },
            ]}
            rows={p.archived.filter(match)}
            rowActions={(r) => [
              {
                label: t('action.restore'),
                icon: 'rotate-ccw',
                onClick: () => p.onRestore?.(r.id),
              },
            ]}
            labels={labels}
          />
        </SheetSection>
      </Sheet>
    );
  }
  return (
    <div className={body}>
      {tools}
      {content}
    </div>
  );
}

export type ResourceDrawerProps = {
  mode: ScreenMode;
  isNew?: boolean;
  /** The resource's saved name in the subtitle; absent for a new one. */
  subtitle?: string;
  form: ResourceForm;
  groups: ResourceServiceOptionGroup[];
  errors?: ResourceErrors;
  onChange?: (form: ResourceForm) => void;
  busy?: boolean;
  onSave?: () => void;
  onCancel?: () => void;
  /** „Arhivează resursa” (editing only). */
  onArchive?: () => void;
  framed?: boolean;
  isOpen?: boolean;
};

export function ResourceDrawer(p: ResourceDrawerProps) {
  const t = useTranslations('booking.resources');
  const ui = useTranslations('ui');
  const svc = useTranslations('booking.services');
  const mob = p.mode === 'mobile';
  const e = p.errors ?? {};
  const set = (patch: Partial<ResourceForm>) => p.onChange?.({ ...p.form, ...patch });
  const summary = !!(e.name || e.units);
  const footer = (
    <div className={`${sv.foot} ${mob ? sv.m : ''}`}>
      {p.isNew ? null : (
        <Button variant="quiet" onPress={p.onArchive}>
          {t('form.archive')}
        </Button>
      )}
      <span className={sv.grow} />
      <Button variant="quiet" onPress={p.onCancel}>
        {t('form.cancel')}
      </Button>
      <Button variant="primary" icon="check" onPress={p.onSave} isPending={p.busy}>
        {p.isNew ? t('form.create') : t('form.save')}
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
      title={p.isNew ? t('form.newTitle') : t('form.editTitle')}
      subtitle={p.isNew ? undefined : p.subtitle}
      closeLabel={ui('close')}
      backLabel={ui('back')}
      footer={footer}
    >
      <div className={sv.stack}>
        {summary ? (
          <div className={s.summary}>
            <Notice tone="danger" icon="circle-alert" title={t('err.summary')} />
          </div>
        ) : null}
        {e.save ? <Notice tone="danger" icon="circle-alert" title={t(`err.${e.save}`)} /> : null}
        <FormField
          label={t('form.name')}
          required
          hint={e.name ? undefined : t('form.nameHelp')}
          error={
            e.name === 'taken'
              ? t('err.nameDuplicate', { name: p.form.name.trim() })
              : e.name
                ? t('err.nameRequired')
                : undefined
          }
        >
          <Input
            value={p.form.name}
            maxLength={RESOURCE_NAME_MAX}
            isInvalid={!!e.name}
            onChange={(ev) => set({ name: ev.target.value })}
          />
        </FormField>
        <div className={sv.narrow}>
          <FormField label={t('form.type')} required>
            <Select
              value={p.form.kind}
              onChange={(v) => set({ kind: v as ResourceKindUi })}
              options={RESOURCE_KINDS.map((k) => ({
                value: k,
                label: t(`type.${k}`),
                icon: RESOURCE_ICON[k],
              }))}
            />
          </FormField>
        </div>
        <FormField
          label={t('form.services')}
          isOptional
          optionalLabel={ui('optional')}
          hint={t('form.servicesHelp')}
        >
          <Combobox
            multiple
            icon="search"
            options={p.groups.map((g) => ({
              label: g.label ?? svc('uncategorized'),
              options: g.options.map((o) => ({ value: o.id, label: o.name })),
            }))}
            value={p.form.serviceIds}
            placeholder={t('form.servicesPlaceholder')}
            onChange={(v) => set({ serviceIds: v.map(String) })}
            labels={{ noResultsFor: (q) => ui('noResultsFor', { q }) }}
          />
        </FormField>
        <div className={sv.narrow}>
          <FormField
            label={t('form.capacity')}
            required
            hint={e.units ? undefined : t('form.capacityHelp')}
            error={e.units === 'max' ? t('err.unitsMax') : e.units ? t('err.capacity') : undefined}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={RESOURCE_UNITS_MAX}
              value={p.form.units}
              isInvalid={!!e.units}
              onChange={(ev) => set({ units: ev.target.value })}
            />
          </FormField>
        </div>
      </div>
    </Drawer>
  );
}

export function ResourceArchiveDialog(p: {
  mode: ScreenMode;
  name: string;
  /** The names of the active services that need it. */
  services: string[];
  framed?: boolean;
  busy?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('booking.resources');
  const ui = useTranslations('ui');
  return (
    <Dialog
      inline={p.framed}
      sheet={p.mode === 'mobile'}
      onClose={p.onCancel}
      closeLabel={ui('close')}
      title={t('archive.title', { name: p.name })}
      description={t('archive.body')}
      footer={
        <>
          <Button variant="quiet" onPress={p.onCancel}>
            {t('form.cancel')}
          </Button>
          <Button variant="primary" onPress={p.onConfirm} isPending={p.busy}>
            {t('archive.submit')}
          </Button>
        </>
      }
    >
      <div className={sv.stack}>
        {p.services.length ? (
          <p className={`${sv.xline} body-small`}>
            <Icon icon="boxes" size={16} />
            {t('archive.services', { n: p.services.length, list: p.services.join(', ') })}
          </p>
        ) : null}
        <p className={`${sv.xline} body-small`}>
          <Icon icon="calendar" size={16} />
          {t('archive.future')}
        </p>
      </div>
    </Dialog>
  );
}
