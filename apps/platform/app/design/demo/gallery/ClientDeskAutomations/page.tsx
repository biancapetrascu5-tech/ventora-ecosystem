import { notFound } from 'next/navigation';
import { ClientDeskAutomationsGallery } from './client';

// preview.html (ClientDeskAutomations, S133) → its frames: 6 states (1280 / 820 / 390, light and
// dark), then the deviation (the site form before CR.17). visual-check compares the first frame.
export default function ClientDeskAutomationsGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <ClientDeskAutomationsGallery />;
}
