/* eslint-disable i18next/no-literal-string -- titlul planșei din preview.html */
import { notFound } from 'next/navigation';
import { DesktopFrames } from '../_shared/ScreenFrames';
import { HubRecoCardFrame } from './client';

// preview.html (HubMyRecommendations, S147) → „5 · Proprietar · cardul cu nota”: Desktop · 1280
// (H 560) sau (`?w=390`) Telefon · 390 (H 700). Cardul e TeamRecommendationCard din pagina aplicației.
export default async function HubRecoCardGallery({
  searchParams,
}: {
  searchParams: Promise<{ w?: string }>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const phone = (await searchParams).w === '390';
  return (
    <DesktopFrames
      title="5 · Proprietar · cardul cu nota"
      height={phone ? 700 : 560}
      width={phone ? 390 : undefined}
      render={() => <HubRecoCardFrame phone={phone} />}
    />
  );
}
