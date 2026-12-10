import { notFound } from 'next/navigation';
import { BookingResourcesGallery } from './client';

// preview.html (S124) → the 8 frames, each Desktop · 1280, Tabletă portret · 820, Telefon · 390,
// light and dark. visual-check compares the first frame.
export default function BookingResourcesGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BookingResourcesGallery />;
}
