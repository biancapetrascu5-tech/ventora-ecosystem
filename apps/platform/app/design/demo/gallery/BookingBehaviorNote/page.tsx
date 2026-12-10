import { notFound } from 'next/navigation';
import { BookingBehaviorNoteGallery } from './client';

// preview.html (BookingBehaviorNote, S139) → its 3 frames at 1280 / 820 / 390, light and dark.
// visual-check compares the first frame.
export default function BookingBehaviorNoteGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <BookingBehaviorNoteGallery />;
}
