import { notFound } from 'next/navigation';
import { ClientDeskHomeGallery } from './client';

// preview.html (ClientDeskHome, S130) → its frames: 4 states (1280 / 820 / 390, light and dark).
// visual-check compares the first frame.
export default function ClientDeskHomeGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <ClientDeskHomeGallery />;
}
