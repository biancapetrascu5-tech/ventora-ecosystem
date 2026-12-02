import { notFound } from 'next/navigation';
import { BookingLocationsGallery } from './client';

// preview.html (BookingLocations, B.10 S126 + S150) → its frames: 1–12 (1280 / 390, light and dark),
// then the DE / IT label test. visual-check compares the first frame.
export default function BookingLocationsGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BookingLocationsGallery />;
}
