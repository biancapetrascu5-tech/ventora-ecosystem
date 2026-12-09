import { notFound } from 'next/navigation';
import { BookingClosuresGallery } from './client';

// preview.html (BookingClosures, S150 · 2) → its frames: 1–11 (1280 / 390, light and dark), then the
// DE / IT label test. visual-check compares the first frame.
export default function BookingClosuresGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BookingClosuresGallery />;
}
