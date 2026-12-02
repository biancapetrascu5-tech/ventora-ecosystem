/* eslint-disable i18next/no-literal-string -- datele de exemplu din preview.html (HubBrand, S148) */
'use client';

import { useTranslations } from 'next-intl';
import { Button, Dialog, type UploadFile } from '@ventora/ui';
import { BrandScreen } from '@/screens/brand/BrandScreen';
import type { BrandData } from '@/server/brand-actions';
import { BrandKitShell, DEMO_LOGO_DARK, DEMO_LOGO_LIGHT, DEMO_ORG_LOGO } from '../_shared/brandKit';

export type HubBrandBoard = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/* BRANDS148 din preview: „full” (prună + auriu, clasic, prietenos, semnătură), „low” (galben cu
   contrast slab, rotunjit, formal), „none” (aspectul Ventora Systems). Serviciile = primele 3 din
   PV_SVC (doar numele: abatere aprobată la cerere, previzualizarea nu are durata și prețul). */
const SIG = 'Cu drag,\nEchipa Salon Aurora\n0722 123 456 · Str. Nicolae Bălcescu 12, Sibiu';
const SERVICES = ['Tuns și coafat', 'Vopsit rădăcină', 'Manichiură semipermanentă'];

function data(kind: 'full' | 'low' | 'none', canEdit = true): BrandData {
  const base = { updatedAt: kind === 'none' ? null : '2026-11-13T10:00:00.000Z' };
  const brand =
    kind === 'none'
      ? {
          ...base,
          logoLightFileId: null,
          logoDarkFileId: null,
          primaryColor: null,
          accentColor: null,
          font: null,
          tone: 'formal' as const,
          emailSignature: null,
        }
      : {
          ...base,
          logoLightFileId: 'light',
          logoDarkFileId: 'dark',
          primaryColor: kind === 'full' ? '#7a2e4d' : '#f4c542',
          accentColor: kind === 'full' ? '#e9b872' : '#7a2e4d',
          font: kind === 'full' ? ('classic' as const) : ('rounded' as const),
          tone: kind === 'full' ? ('friendly' as const) : ('formal' as const),
          emailSignature: SIG,
        };
  return {
    brand,
    canEdit,
    name: 'Salon Aurora',
    // S150: BrandForm's `phone = "set"` (frames 1–10); 11 empty, 12 the error (set by the demo)
    phone: '+40722123456',
    services: SERVICES,
    logoLight: kind === 'none' ? null : DEMO_LOGO_LIGHT,
    logoDark: kind === 'none' ? null : DEMO_LOGO_DARK,
  };
}

const UPLOADING: UploadFile[] = [
  { id: '1', name: 'logo-salon-aurora.png', size: 0.04e6, status: 'uploading', progress: 58 },
];

function RemoveDialog({ phone }: { phone: boolean }) {
  const t = useTranslations('hub.brand');
  const biz = useTranslations('hub.business');
  return (
    <Dialog
      inline
      sheet={phone}
      title={biz('logo.removeTitle')}
      description={t('logo.removeBody')}
      footer={
        <>
          <Button variant="quiet">{biz('cancel')}</Button>
          <Button variant="danger" icon="trash-2">
            {biz('logo.remove')}
          </Button>
        </>
      }
    />
  );
}

function rejected(t: (k: string, v?: Record<string, string | number>) => string): UploadFile[] {
  return [
    {
      id: '1',
      name: 'logo-aurora.pdf',
      size: 0.4e6,
      status: 'error',
      error: t('hub.business.logo.errType', { name: 'logo-aurora.pdf' }),
    },
    {
      id: '2',
      name: 'logo-print.png',
      size: 3.6e6,
      status: 'error',
      error: t('hub.business.logo.errSize', { name: 'logo-print.png', size: '3,6 MB' }),
    },
    {
      id: '3',
      name: 'logo-mic.png',
      size: 0.02e6,
      status: 'error',
      error: t('hub.brand.logo.errSmall', { w: 180, h: 60 }),
    },
  ];
}

export function HubBrandFrame({ board, phone }: { board: HubBrandBoard; phone: boolean }) {
  const t = useTranslations();
  const kind = board === 3 ? 'none' : board === 4 ? 'low' : 'full';
  return (
    <BrandKitShell
      active="brand"
      logo={kind === 'none' ? undefined : DEMO_ORG_LOGO}
      member={board === 9}
      phone={phone}
      overlay={board === 7 ? <RemoveDialog phone={phone} /> : undefined}
    >
      <BrandScreen
        data={data(kind, board !== 9)}
        demo={{
          phone,
          tab: board === 2 ? 'email' : 'page',
          files: board === 5 ? UPLOADING : board === 6 ? rejected(t) : undefined,
          toast: board === 8,
          tel: board === 11 ? '' : board === 12 ? '0722 123 456' : undefined,
          telError: board === 12,
        }}
      />
    </BrandKitShell>
  );
}
