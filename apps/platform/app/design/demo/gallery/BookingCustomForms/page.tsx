import { notFound } from 'next/navigation';
import { BookingCustomFormsGallery } from './client';

// preview.html (BookingCustomForms, S127 / S146) → its frames: 15 states (1280 / 820 / 390, light
// and dark), then the DE / IT label test. visual-check compares the first frame.
export default function BookingCustomFormsGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BookingCustomFormsGallery />;
}
