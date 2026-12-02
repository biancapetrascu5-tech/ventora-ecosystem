'use client';

import { useTranslations } from 'next-intl';
import {
  Badge,
  Button,
  DataTable,
  Icon,
  Notice,
  Sheet,
  SheetSection,
  type DataTableAction,
  type DataTableColumn,
} from '@ventora/ui';
import type { ScreenMode } from '../services/BookingServicesView';
import { useTableLabels } from '../services/texts';
import sv from '../services/services.module.css';
import s from './forms.module.css';
import type { FormKind } from './forms-format';

export { FORM_KINDS, toServerKind, fromServerKind, type FormKind } from './forms-format';

/* BookingCustomForms (S127, S146; Lot B.12) · Setări › Rezervări online › „Întrebări la
   rezervare”: the questions in the order the client sees them, the answer type, where they appear,
   required or not, „Cu poză”; the row menu (edit, move up / down, delete). S146: the peach Notice
   about health questions, always visible, with „Deschide câmpurile medicale” when the business has
   them on. Without `health` the S127 frames (the two information lines). Every action is drawn only
   when the page passes its handler. */

export type QuestionRow = {
  id: string;
  label: string;
  kind: FormKind;
  /** „Toate serviciile” or the names of the chosen services. */
  services: string;
  required: boolean;
  photo?: boolean;
};

export type BookingFormsViewProps = {
  mode: ScreenMode;
  rows: QuestionRow[];
  /** S146: the medical fields on / off (the Notice); null: the S127 frames. */
  health: 'on' | 'off' | null;
  onHealthLink?: () => void;
  onAdd?: () => void;
  onEdit?: (id: string) => void;
  onMove?: (id: string, by: -1 | 1) => void;
  onRemove?: (id: string) => void;
  loading?: boolean;
};

export function BookingFormsView(p: BookingFormsViewProps) {
  const t = useTranslations('booking');
  const labels = useTableLabels();
  const mob = p.mode === 'mobile';
  const columns: DataTableColumn<QuestionRow>[] = [
    {
      key: 'label',
      header: t('forms.col.label'),
      primary: true,
      render: (r) => (
        <span className={s.label}>
          {mob ? null : <Icon icon="grip-vertical" size={16} />}
          {r.label}
          {r.photo ? (
            <Badge tone="neutral">
              <Icon icon="image" size={12} /> {t('forms.photo.badge')}
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      key: 'kind',
      header: t('forms.col.type'),
      secondary: true,
      width: '160px',
      render: (r) => t(`forms.type.${r.kind}`),
    },
    { key: 'services', header: t('forms.col.services'), secondary: true },
    {
      key: 'required',
      header: t('forms.col.required'),
      optional: true,
      width: '110px',
      render: (r) =>
        r.required ? (
          <Badge>{t('forms.yes')}</Badge>
        ) : (
          <span className="muted">{t('forms.no')}</span>
        ),
    },
  ];
  const last = p.rows.length - 1;
  const actions = (r: QuestionRow): DataTableAction[] => {
    const i = p.rows.findIndex((x) => x.id === r.id);
    const out: DataTableAction[] = [];
    if (p.onEdit)
      out.push({
        label: t('services.action.edit'),
        icon: 'pencil',
        onClick: () => p.onEdit?.(r.id),
      });
    if (p.onMove) {
      if (i > 0)
        out.push({
          label: t('services.order.up'),
          icon: 'arrow-up',
          onClick: () => p.onMove?.(r.id, -1),
        });
      if (i < last)
        out.push({
          label: t('services.order.down'),
          icon: 'arrow-down',
          onClick: () => p.onMove?.(r.id, 1),
        });
    }
    if (p.onRemove) {
      out.push({ separator: true });
      out.push({
        label: t('forms.remove'),
        icon: 'trash-2',
        destructive: true,
        onClick: () => p.onRemove?.(r.id),
      });
    }
    return out;
  };
  const info = (icon: 'grip-vertical' | 'shield', text: string) => (
    <p className={`${sv.xline} ${s.info} body-small`}>
      <Icon icon={icon} size={16} />
      <span>{text}</span>
    </p>
  );
  return (
    <div className={sv.body}>
      <Sheet>
        <SheetSection
          title={t('forms.title')}
          description={t('forms.lead')}
          actions={
            mob || !p.onAdd ? undefined : (
              <Button size="sm" variant="primary" icon="plus" onPress={p.onAdd}>
                {t('forms.add')}
              </Button>
            )
          }
        >
          <div className={sv.stack}>
            {p.health ? (
              <Notice
                tone="attention"
                icon="shield"
                actions={
                  p.health === 'on' && p.onHealthLink ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      iconEnd="arrow-right"
                      onPress={p.onHealthLink}
                    >
                      {t('forms.health.link')}
                    </Button>
                  ) : undefined
                }
              >
                {t('forms.health.notice') + (p.health === 'off' ? ` ${t('forms.health.off')}` : '')}
              </Notice>
            ) : null}
            <DataTable
              caption={t('forms.title')}
              columns={columns}
              rows={p.rows}
              rowKey={(r) => r.id}
              rowActions={p.onEdit || p.onMove || p.onRemove ? actions : undefined}
              onRowClick={p.onEdit ? (r) => p.onEdit?.(r.id) : undefined}
              loading={p.loading}
              labels={labels}
            />
            {mob && p.onAdd ? (
              <Button variant="primary" icon="plus" block onPress={p.onAdd}>
                {t('forms.add')}
              </Button>
            ) : null}
            {info('grip-vertical', t('forms.order'))}
            {p.health ? null : info('shield', t('forms.healthNote'))}
          </div>
        </SheetSection>
      </Sheet>
    </div>
  );
}
