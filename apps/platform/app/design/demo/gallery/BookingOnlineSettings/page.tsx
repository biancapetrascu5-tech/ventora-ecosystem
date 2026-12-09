import { notFound } from 'next/navigation';
import { BookingOnlineSettingsGallery } from './client';

// preview.html (S146) → the 4 frames, each Desktop · 1280, Tabletă portret · 820, Telefon · 390,
// light and dark, then the label test (DE 1280 light, IT 390 dark).
export default function BookingOnlineSettingsGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BookingOnlineSettingsGallery />;
}
