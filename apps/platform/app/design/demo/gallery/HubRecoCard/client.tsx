/* eslint-disable i18next/no-literal-string -- datele de exemplu din preview.html (HubMyRecommendations, S147) */
'use client';

import { useTranslations } from 'next-intl';
import { Button, PageHeader } from '@ventora/ui';
import { TeamRecommendationCard } from '@/screens/growth/TeamRecommendationCard';
import { HubSettings } from '../_shared/hubSettings';
import { noop } from '../_shared/shell';
import s from './card.module.css';

/* OwnerPage147: Ioana Pavel recomandă CampaignKit, cu nota; proprietarul activează sau respinge. */
const NOTE =
  'Ne-ar ajuta la reamintirile pentru clienți: acum le trimitem manual, din telefonul salonului.';

export function HubRecoCardFrame({ phone }: { phone: boolean }) {
  const pay = useTranslations('pay');
  return (
    <HubSettings active="abonament" title="Hub">
      <PageHeader
        title={pay('recommendsApp', { name: 'Ioana Pavel', app: 'CampaignKit' })}
        breadcrumbs={
          phone ? undefined : [{ label: 'Toate aplicațiile', href: '#' }, { label: 'CampaignKit' }]
        }
      />
      <div className={s.body}>
        <TeamRecommendationCard
          app="marketing"
          by="Ioana Pavel"
          note={NOTE}
          primary={
            <Button variant="primary" size="sm">
              Activează · 49 lei pe lună
            </Button>
          }
          onReject={noop}
        />
      </div>
    </HubSettings>
  );
}
