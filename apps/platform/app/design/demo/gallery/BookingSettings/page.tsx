import { notFound } from 'next/navigation';
import { BookingSettingsGallery } from './client';

// preview.html (BookingSettings) → its frame at 1280 / 820 / 390, light and dark, then the DE / IT
// label test. visual-check compares the first frame.
export default function BookingSettingsGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BookingSettingsGallery />;
}
