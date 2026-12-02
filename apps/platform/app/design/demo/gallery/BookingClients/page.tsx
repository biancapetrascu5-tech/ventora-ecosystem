import { notFound } from 'next/navigation';
import { BookingClientsGallery } from './client';

// preview.html (BookingClients, S149) → its frames: the 9 states (1280 / 390, light and dark), then
// the DE / IT label test. visual-check compares the first frame.
export default function BookingClientsGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BookingClientsGallery />;
}
