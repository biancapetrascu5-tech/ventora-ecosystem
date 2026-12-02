/* eslint-disable i18next/no-literal-string -- datele de exemplu din preview.html (HubAccount, S147) */
'use client';

import { useTranslations } from 'next-intl';
import { Button, Dialog, type UploadFile } from '@ventora/ui';
import { ProfilePhotoScreen } from '@/screens/account/ProfilePhotoScreen';
import { BrandKitShell, DEMO_PHOTO } from '../_shared/brandKit';

export type PhotoBoard = 1 | 2 | 3 | 4 | 5;

/* PhotoPage din preview: Salon Aurora fără logo (selectorul arată poza), Bianca Petrașcu. */
function RemoveDialog({ phone }: { phone: boolean }) {
  const t = useTranslations('hub.account.photo');
  const biz = useTranslations('hub.business');
  return (
    <Dialog
      inline
      sheet={phone}
      title={t('removeTitle')}
      description={t('removeBody')}
      footer={
        <>
          <Button variant="quiet">{biz('cancel')}</Button>
          <Button variant="danger" icon="trash-2">
            {t('remove')}
          </Button>
        </>
      }
    />
  );
}

export function HubAccountPhotoFrame({ board, phone }: { board: PhotoBoard; phone: boolean }) {
  const t = useTranslations('hub.account.photo');
  const has = board === 3 || board === 5;
  const files: UploadFile[] | undefined =
    board === 2
      ? [{ id: '1', name: 'bianca-2026.jpg', size: 2.4e6, status: 'uploading', progress: 64 }]
      : board === 4
        ? [
            {
              id: '1',
              name: 'poza-vacanta.heic',
              size: 3.1e6,
              status: 'error',
              error: t('errType', { name: 'poza-vacanta.heic' }),
            },
            {
              id: '2',
              name: 'portret-mare.jpg',
              size: 7.8e6,
              status: 'error',
              error: t('errSize', { name: 'portret-mare.jpg', size: '7,8 MB' }),
            },
          ]
        : undefined;
  return (
    <BrandKitShell
      active="profil"
      avatar={has ? DEMO_PHOTO : undefined}
      phone={phone}
      overlay={board === 5 ? <RemoveDialog phone={phone} /> : undefined}
    >
      <ProfilePhotoScreen
        data={{
          name: 'Bianca Petrașcu',
          photo: has ? DEMO_PHOTO : null,
          org: { name: 'Salon Aurora', role: 'Proprietar' },
        }}
        demo={{ phone, files, toast: board === 3 }}
      />
    </BrandKitShell>
  );
}
